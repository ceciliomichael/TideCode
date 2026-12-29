import { jsonSchema, tool, type ModelMessage, type ToolResultPart } from 'ai'
import type { AiRunEvent, AiRunRequest } from '../../../src/shared/ai.ts'
import { codeModeExample, codeModeSystem, execDescription, execInputSchema, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { executeCodeMode, isCodeModeData } from './executor.ts'
import { DeferredOperation } from './approval.ts'
import { estimateTokens } from '../tokenEstimate.ts'
import { ImageRead } from './imageRead.ts'
import { materializeReadImages, snapshotReadImage, withoutEncodedImages, type CodeModeImageStorage, type ReadImageReference } from './visionTransport.ts'
import type { CodeModeDispatch } from './registry.ts'

export const codeModeTools = {
  exec: tool({ description: execDescription, inputSchema: jsonSchema<CodeModeInput>({ ...execInputSchema, required: [...execInputSchema.required] }) }),
}
export type Usage = { inputTokens: number; outputTokens: number }
type ToolCall = { toolCallId: string; toolName: string; input: unknown; invalid?: boolean; providerExecuted?: boolean }
function invalidCallReason(call: ToolCall): string | undefined {
  if (call.providerExecuted) return 'The provider tried to execute a tool itself.'
  if (!call.toolCallId) return 'The call has no ID.'
  if (call.toolName !== 'exec') return 'An undeclared tool was requested; only exec is available.'
  if (call.invalid) return 'The provider did not supply valid, complete JSON arguments.'
  if (!call.input || typeof call.input !== 'object' || Array.isArray(call.input)) return 'Exec arguments must be a JSON object.'
  const input = call.input as Record<string, unknown>
  if (Object.keys(input).some(key => key !== 'code' && key !== 'data')) return 'Exec received unexpected argument fields.'
  if (typeof input.code !== 'string') return 'Exec requires a code string.'
  if (!isCodeModeData(input.data)) return 'Exec data must be an object with string values.'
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
) {
  // The provider adapters check the actual serialized payload immediately
  // before transmission. This estimate is deliberately conservative.
  const margin = custom ? 128 : 256
  const minimumOutput = 256
  const example = request.codeModeExample ?? codeModeExample
  const messages: ModelMessage[] = [...example, ...(request.codeModeHistory ?? request.messages)]
  const seen = new Set<string>()
  const steps: ModelMessage[] = []
  let usage: Usage | undefined
  let imageTokens=0,imageCount=0
  const estimateInput=async(body:Record<string,unknown>)=>{
    if(!imageCount)return estimateContext(JSON.stringify(body),custom)
    const sanitized=withoutEncodedImages(body)
    if(sanitized.count!==imageCount)throw new Error('The selected provider did not serialize the image tool results correctly.')
    return await estimateContext(JSON.stringify(sanitized.value),custom)+imageTokens
  }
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
      serialized.max_tokens = Math.max(0, contextWindow - upperInput - margin)
      body = JSON.stringify(serialized)
    }
    const usedTokens = imageCount ? await estimateInput(serialized) : await estimateContext(body, custom)
    const system = { instructions: serialized.instructions,
      messages: Array.isArray(serialized.messages) ? serialized.messages.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined,
      input: Array.isArray(serialized.input) ? serialized.input.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined, tools: serialized.tools, example }
    const systemTokens = Math.min(usedTokens, await estimateContext(JSON.stringify(system), custom))
    emit({ id: request.id, type: 'context', estimate: { usedTokens, systemTokens, conversationTokens: usedTokens - systemTokens, contextWindowTokens: contextWindow } })
    if (contextWindow - usedTokens - margin < minimumOutput || (custom && Number(serialized.max_tokens) < minimumOutput)) throw new ContextLimitError(contextWindow)
    return body
  }
  // Every continuation admits its actual growing history. Stop, context and
  // provider failures remain authoritative; no arbitrary turn-wide step cap.
  for (;;) {
    signal.throwIfAborted()
    let outcome: StepOutcome | undefined
    const materialized = await materializeReadImages(messages,custom,imageStorage,signal)
    imageCount=materialized.imageCount;imageTokens=materialized.imageTokens
    usage = await stream({ ...request, system: codeModeSystem(request.terminalEnabled) }, signal, emit, {
      messages:materialized.messages, imageCount, admit, complete: result => { outcome = result },
    })
    signal.throwIfAborted()
    if (!outcome) throw new Error('The provider did not complete its response.')
    const { calls, messages: response, finishReason } = outcome
    if (!calls.length) {
      if (finishReason !== 'stop') throw new Error('The provider stopped before completing the response.')
      steps.push(...response)
      if (seen.size) await saveStep?.(steps)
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
        ?? (calls.some(call => seen.has(call.toolCallId)) || new Set(calls.map(call => call.toolCallId)).size !== calls.length
          ? 'A duplicate tool call ID was returned.' : undefined)
    if (problem) throw new Error('The provider returned an incomplete or invalid Code Mode call. '+problem+' No operation from this batch ran.')
    // The provider finished the tool-call step, but the overall run is still working.
    emit({ id: request.id, type: 'working' })
    const results: ToolResultPart[] = []
    for (const call of calls) {
      signal.throwIfAborted()
      seen.add(call.toolCallId)
      const input = call.input as CodeModeInput
      const refs:ReadImageReference[]=[]
      let imagesStarted=0
      const collectImage=async(value:unknown,readSignal:AbortSignal):Promise<unknown>=>{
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
      const outcome = await executeCodeMode(input.code, scopedDispatch, signal, input.data)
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
