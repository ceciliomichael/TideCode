import { maxMcpFunctionNameLength } from '../../../src/shared/mcpNames.ts'
import { jsonSchema, tool, type ModelMessage, type ToolResultPart } from 'ai'
import type { AiRunEvent, AiRunRequest } from '../../../src/shared/ai.ts'
import { codeModeExample, codeModePrompt, codeModeToolName, execDescription, execInputSchema, listDescription, listInputSchema, describeDescription, describeInputSchema, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { executeCodeMode } from './executor.ts'
import { DeferredOperation } from './approval.ts'
import { estimateTokens } from '../tokenEstimate.ts'
import { estimateDisplayTokens } from '../../../src/shared/chatContext.ts'
import { ImageRead } from './imageRead.ts'
import { materializeReadImages, snapshotReadImage, withoutEncodedImages, type CodeModeImageStorage, type ReadImageReference } from './visionTransport.ts'
import type { CodeModeDispatch } from './registry.ts'

export const codeModeTools = {
  [codeModeToolName]: tool({ description: execDescription, inputSchema: jsonSchema<CodeModeInput>({ ...execInputSchema, required: [...execInputSchema.required] }) }),
  list: tool({description:listDescription,inputSchema:jsonSchema<Record<string,unknown>>({...listInputSchema,required:[...listInputSchema.required]})}),
  describe: tool({description:describeDescription,inputSchema:jsonSchema<Record<string,unknown>>({...describeInputSchema,required:[...describeInputSchema.required]})}),
}
export type Usage = { inputTokens: number; outputTokens: number }
type ToolCall = { toolCallId: string; toolName: string; input: unknown; invalid?: boolean; providerExecuted?: boolean }
function invalidCallReason(call: ToolCall): string | undefined {
  if (call.providerExecuted) return 'The provider tried to execute a tool itself.'
  if (!call.toolCallId) return 'The call has no ID.'
  if (!Object.hasOwn(codeModeTools,call.toolName)) return 'An undeclared tool was requested; use exec, list or describe.'
  if (call.invalid) return 'The provider did not supply valid, complete JSON arguments.'+(call.toolName===codeModeToolName?' Supply one code string.':'')
  if (!call.input || typeof call.input !== 'object' || Array.isArray(call.input)) return 'Tool arguments must be a JSON object.'
  const input = call.input as Record<string, unknown>
  if(call.toolName==='list'){
    if(Object.keys(input).some(key=>!['query','category','limit','cursor'].includes(key)))return 'List received unexpected argument fields.'
    for(const key of ['query','category','cursor'])if(input[key]!==undefined&&typeof input[key]!=='string')return 'List text arguments must be strings.'
    if(input.limit!==undefined&&(typeof input.limit!=='number'||!Number.isInteger(input.limit)||input.limit<1||input.limit>10))return 'List limit must be an integer from 1 to 10.'
    return
  }
  if(call.toolName==='describe'){
    if(Object.keys(input).some(key=>key!=='name')||typeof input.name!=='string'||!input.name||input.name.length>maxMcpFunctionNameLength)return 'Describe expects one exact function name.'
    return
  }
  if (Object.keys(input).some(key => key !== 'code')) return 'exec received unexpected argument fields.'
  if (typeof input.code !== 'string') return 'exec requires a code string.'
}
type StepOutcome = { messages: ModelMessage[]; calls: ToolCall[]; finishReason: string }
export interface CodeModeStep {
  messages: ModelMessage[]
  imageCount?:number
  admit: (serialized: string) => Promise<string>
  complete: (outcome: StepOutcome) => void
}
type Stream = (request: AiRunRequest, signal: AbortSignal, emit: (event: AiRunEvent) => void, step: CodeModeStep) => Promise<Usage | undefined>

export class ContextLimitError extends Error {
  constructor(limit: number) { super('The ' + limit.toLocaleString('en-US') + '-token context limit was reached. Start a shorter conversation. No history was truncated.') }
}

export async function estimateContext(serialized: string, custom: boolean) {
  return estimateTokens(serialized, custom)
}

export async function runCodeMode(request: AiRunRequest, contextWindow: number, custom: boolean, signal: AbortSignal,
  emit: (event: AiRunEvent) => void, dispatch: CodeModeDispatch, stream: Stream,
  saveStep?: (messages: ModelMessage[]) => Promise<void>,
  yieldForSteering?: () => Promise<boolean>,
  imageStorage?: CodeModeImageStorage,
  options?:{preserveEveryResponse?:boolean;maxOutputTokens?:number;multipartToolImages?:boolean},
) {
  // The provider adapters check the actual serialized payload immediately
  // before transmission. This estimate is deliberately conservative.
  const margin = custom ? 128 : 256
  const minimumOutput = 256
  const example = request.codeModeExample ?? codeModeExample
  const preflight=request.codeModePreflight??[]
  const formattedPreflight=(await materializeReadImages(preflight,custom&&!options?.multipartToolImages,undefined,signal)).messages
  const reserved=new Set(preflight.flatMap(message=>message.role==='assistant'&&Array.isArray(message.content)?message.content.flatMap(part=>part.type==='tool-call'?[part.toolCallId]:[]):[]))
  const messages: ModelMessage[] = [...example, ...preflight, ...(request.codeModeHistory ?? request.messages)]
  const seen = new Set<string>()
  const steps: ModelMessage[] = []
  let usage: Usage | undefined
  let imageTokens=0,imageCount=0
  const textForEstimate=(body:Record<string,unknown>)=>{
    if(!imageCount)return JSON.stringify(body)
    const sanitized=withoutEncodedImages(body)
    if(sanitized.count!==imageCount)throw new Error('The selected provider did not serialize the image tool results correctly.')
    return JSON.stringify(sanitized.value)
  }
  const estimateInput=async(body:Record<string,unknown>)=>await estimateContext(textForEstimate(body),custom)+imageTokens
  const admit = async (body: string) => {
    signal.throwIfAborted()
    const serialized = JSON.parse(body) as Record<string, unknown>
    // In compatible requests, calculate the generation allowance from the
    // actual serialized input, including tool schemas and the max_tokens field
    // itself. A context-sized placeholder bounds the final field's byte count.
    // ChatGPT plan requests retain their provider-controlled output allowance.
    if (custom) {
      serialized.max_tokens = contextWindow
      const upperInput = await estimateInput(serialized)
      serialized.max_tokens = Math.min(options?.maxOutputTokens??contextWindow,Math.max(0, contextWindow - upperInput - margin))
      body = JSON.stringify(serialized)
    }
    const countableText = imageCount ? textForEstimate(serialized) : body
    const admittedTokens = await estimateContext(countableText, custom)+imageTokens
    const usedTokens = estimateDisplayTokens(countableText)+imageTokens
    const system = { instructions: serialized.instructions,
      messages: Array.isArray(serialized.messages) ? serialized.messages.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined,
      input: Array.isArray(serialized.input) ? serialized.input.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined, tools: serialized.tools, example, ...(preflight.length?{preflight:formattedPreflight}:{}) }
    const systemTokens = Math.min(usedTokens, estimateDisplayTokens(JSON.stringify(system)))
    emit({ id: request.id, type: 'context', estimate: { usedTokens, systemTokens, conversationTokens: usedTokens - systemTokens, contextWindowTokens: contextWindow, characterEstimate:true } })
    if (contextWindow - admittedTokens - margin < minimumOutput || (custom && Number(serialized.max_tokens) < minimumOutput)) throw new ContextLimitError(contextWindow)
    return body
  }
  // Every continuation admits its actual growing history. Stop, context and
  // provider failures remain authoritative; no arbitrary turn-wide step cap.
  for (;;) {
    signal.throwIfAborted()
    let outcome: StepOutcome | undefined
    const materialized = await materializeReadImages(messages,custom&&!options?.multipartToolImages,imageStorage,signal)
    imageCount=materialized.imageCount;imageTokens=materialized.imageTokens
    usage = await stream({ ...request, system: codeModePrompt }, signal, emit, {
      messages:materialized.messages, imageCount, admit, complete: result => { outcome = result },
    })
    signal.throwIfAborted()
    if (!outcome) throw new Error('The provider did not complete its response.')
    const { calls, messages: response, finishReason } = outcome
    if (!calls.length) {
      if (finishReason !== 'stop') throw new Error('The provider stopped before completing the response.')
      steps.push(...response)
      if (seen.size||options?.preserveEveryResponse) await saveStep?.(steps)
      return usage
    }
    // Never execute a partial stream, unknown provider-owned function, or
    // duplicate call. Only completed calls to the declared tools are dispatched.
    const problem = finishReason !== 'tool-calls' ? (finishReason === 'length'
      ? 'The provider reached its output limit before finishing the tool call.'
      : finishReason === 'stop' ? 'The provider stopped without marking its tool call complete.'
      : 'The provider did not finish the tool-call response.')
      : calls.length > 16 ? 'The batch exceeded the 16-call limit.'
      : calls.map(invalidCallReason).find(Boolean)
        ?? (calls.some(call => seen.has(call.toolCallId)||reserved.has(call.toolCallId)) || new Set(calls.map(call => call.toolCallId)).size !== calls.length
          ? 'A duplicate tool call ID was returned.' : undefined)
    if (problem) throw new Error('The provider returned an incomplete or invalid Code Mode call. '+problem+' No operation from this batch ran.')
    // The provider finished the tool-call step, but the overall run is still working.
    emit({ id: request.id, type: 'working' })
    const results: ToolResultPart[] = []
    for (const call of calls) {
      signal.throwIfAborted()
      seen.add(call.toolCallId)
      if(call.toolName==='list'||call.toolName==='describe'){
        const value=await dispatch(call.toolName,call.input,signal)
        signal.throwIfAborted()
        results.push({type:'tool-result',toolCallId:call.toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(value)}})
        continue
      }
      const input = call.input as CodeModeInput
      const refs:ReadImageReference[]=[]
      let imagesStarted=0
      const collectImage=async(value:unknown,readSignal:AbortSignal):Promise<unknown>=>{
        if(value&&typeof value==='object'&&'kind' in value&&value.kind==='mcp'&&'images' in value&&Array.isArray(value.images)&&value.images.every(image=>image instanceof ImageRead)){
          return {...value,images:await Promise.all(value.images.map(image=>collectImage(image,readSignal)))}
        }
        if(!(value instanceof ImageRead))return value
        if(!imageStorage)return {status:'error',code:'IMAGE_STORAGE',message:'Image result storage is unavailable.'}
        if(++imagesStarted>12)return {status:'error',code:'IMAGE_LIMIT',message:'Read at most 12 images in one exec.'}
        try {
          refs.push(await snapshotReadImage(value,imageStorage,readSignal))
          return value.metadata
        } catch {
          readSignal.throwIfAborted()
          return {status:'error',code:'IMAGE_STORAGE',message:'The image snapshot could not be stored. No pixels were attached.'}
        }
      }
      const scopedDispatch:CodeModeDispatch=async(name,args,readSignal,options)=>
        collectImage(await dispatch(name,args,readSignal,options),readSignal)
      const outcome = await executeCodeMode(input.code, scopedDispatch, signal)
      let actual:unknown=outcome
      if(outcome instanceof DeferredOperation){
        const approved=await outcome.complete(signal)
        actual={...approved,result:await collectImage(approved.result,signal)}
      }
      results.push({
        type:'tool-result',toolCallId:call.toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(actual)},
        ...(refs.length?{providerOptions:{tidecode:{readImages:refs.map(ref=>({...ref}))}}}:{})
      })
    }
    const toolMessage: ModelMessage = { role: 'tool', content: results }
    messages.push(...response, toolMessage)
    steps.push(...response, toolMessage)
    await saveStep?.(steps)
    signal.throwIfAborted()
    if(await yieldForSteering?.())return usage
  }
}
