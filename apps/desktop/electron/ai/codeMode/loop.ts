import { randomUUID } from 'node:crypto'
import { maxDescribeFunctionNameLength } from '../../../src/shared/mcpNames.ts'
import { jsonSchema, tool, type ModelMessage, type ToolResultPart } from 'ai'
import type { AiContextEstimate, AiRunEvent, AiRunRequest } from '../../../src/shared/ai.ts'
import { codeModeExample, codeModePrompt, codeModeToolName, execDescription, execInputSchema, listDescription, listInputSchema, describeDescription, describeInputSchema, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { executeCodeMode } from './executor.ts'
import { DeferredOperation } from './approval.ts'
import { estimateTokens, tokensForCharacters } from '../../../src/shared/tokenEstimate.ts'
import { contextPrefixEstimate } from '../../../src/shared/contextSystem.ts'
import { ImageRead } from './imageRead.ts'
import { materializeReadImages, snapshotReadImage, withoutEncodedImages, type CodeModeImageStorage, type ReadImageReference } from './visionTransport.ts'
import type { CodeModeDispatch } from './registry.ts'
import { formatToolResultMarkdown } from './resultMarkdown.ts'
import type { ContextCompactionSettings, CompactionReceipt } from '../../../src/shared/contextCompaction.ts'
import { isSummary, compactionThreshold, planCompaction, summaryMessage, type CompactionPlan } from './compaction.ts'
import { cachedSummaryMessage, validateContextSummary } from '../tasks/contextSummary.ts'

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
    if(Object.keys(input).some(key=>key!=='name')||typeof input.name!=='string'||!input.name||input.name.length>maxDescribeFunctionNameLength)return 'Describe expects one exact function name.'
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

/** Admission deliberately aborts the SDK request before transport. Both adapters
 * already preserve ContextLimitError instances rather than hiding them as
 * generic provider failures. The outer loop runs the summary separately. */
class CompactionRequested extends ContextLimitError {
  readonly plan:CompactionPlan
  readonly beforeTokens:number
  constructor(limit:number, plan:CompactionPlan, beforeTokens:number) { super(limit);this.plan=plan;this.beforeTokens=beforeTokens }
}
/** The full prefix plus summary request leaves too little reply room. */
class CachedSummaryTooLarge extends ContextLimitError {}
class CompactionRejected extends ContextLimitError {
  constructor(limit:number, reason:string) {
    super(limit)
    this.message = 'Context compaction could not continue: ' + reason + ' Original conversation history is intact.'
  }
}
export interface CodeModeCompaction {
  settings: ContextCompactionSettings
  model: string
  reusePrefix?: { effort?: string }
  summarize: (olderHistory:ModelMessage[], signal:AbortSignal, maxSummaryTokens:number) => Promise<string>
  save: (projectedHistory:ModelMessage[], stepCount:number, marker:CompactionReceipt, estimate:AiContextEstimate) => Promise<void>
}

export async function runCodeMode(request: AiRunRequest, contextWindow: number, custom: boolean, signal: AbortSignal,
  emit: (event: AiRunEvent) => void, dispatch: CodeModeDispatch, stream: Stream,
  saveStep?: (messages: ModelMessage[]) => Promise<void>,
  yieldForSteering?: () => Promise<boolean>,
  imageStorage?: CodeModeImageStorage,
  options?:{maxOutputTokens?:number;multipartToolImages?:boolean;compaction?:CodeModeCompaction},
) {
  // The provider adapters check the actual serialized payload immediately
  // before transmission. All providers budget in the same units as the meter.
  const margin = 256
  const minimumOutput = 256
  const example = request.codeModeExample ?? codeModeExample
  const preflight=request.codeModePreflight??[]
  const formattedPreflight=(await materializeReadImages(preflight,custom&&!options?.multipartToolImages,undefined,signal)).messages
  const prefixEstimate=contextPrefixEstimate(example,request.terminalEnabled,formattedPreflight)
  const systemTokens=prefixEstimate.systemTokens+prefixEstimate.preflightTokens
  const prefix:ModelMessage[]=[...example,...preflight]
  const messages: ModelMessage[] = [...prefix, ...(request.codeModeHistory ?? request.messages)]
  const compaction=options?.compaction?.settings.enabled?options.compaction:undefined
  const currentUser=[...request.messages].reverse().find(message=>message.role==='user')?.content
  let attemptedBoundary=-1
  let pendingCompaction:{history:ModelMessage[];summary:string;beforeTokens:number;stepCount:number}|undefined
  const reserved=new Set(messages.flatMap(message=>message.role==='assistant'&&Array.isArray(message.content)?message.content.flatMap(part=>part.type==='tool-call'&&part.toolCallId.startsWith('call_tidecode_preflight_')?[part.toolCallId]:[]):[]))
  const seen = new Set<string>()
  const steps: ModelMessage[] = []
  let usage: Usage | undefined
  let imageTokens=0,imageCount=0
  // A display-only estimate. Exact admission always replaces this estimate;
  // only completed, saved exchanges contribute to retained context on Stop.
  let admitted:AiContextEstimate|undefined, retained:AiContextEstimate|undefined, published:AiContextEstimate|undefined
  let deltaCharacters=0,deltaImageTokens=0
  let contextTimer:ReturnType<typeof setTimeout>|undefined
  const clearContextTimer=()=>{if(contextTimer!==undefined){clearTimeout(contextTimer);contextTimer=undefined}}
  let publishedProvisional=false
  const publishContext=(estimate:AiContextEstimate,provisional=false)=>{
    if(publishedProvisional===provisional&&(published===estimate || (published?.usedTokens===estimate.usedTokens&&published.compacted===estimate.compacted&&published.systemTokens===estimate.systemTokens&&published.preflightTokens===estimate.preflightTokens)))return
    published=estimate
    publishedProvisional=provisional
    emit({id:request.id,type:'context',estimate,...(provisional?{provisional:true}:{})})
  }
  const liveEstimate=():AiContextEstimate|undefined=>{
    if(!admitted)return
    const extra= tokensForCharacters(deltaCharacters)+deltaImageTokens
    return {...admitted,usedTokens:admitted.usedTokens+extra,conversationTokens:admitted.conversationTokens+extra}
  }
  const flushContext=()=>{
    clearContextTimer()
    const estimate=liveEstimate()
    if(estimate)publishContext(estimate,true)
  }
  const countCharacters=(characters:number)=>{
    if(!admitted||!characters)return
    deltaCharacters+=characters
    if(contextTimer===undefined)contextTimer=setTimeout(flushContext,100)
  }
  const stepEmit=(event:AiRunEvent)=>{
    // Settle the last streamed text before a tool starts. Tool arguments
    // themselves never advance the meter; count the saved exchange together.
    if(event.type==='working'&&contextTimer!==undefined)flushContext()
    emit(event)
    if(event.type==='text'||event.type==='reasoning')countCharacters(event.delta.length)
  }
  // The actual response fragments replace provisional streamed characters.
  // Newly completed results are estimated from their model-facing Markdown,
  // with image tokens estimated separately rather than counting raw pixels.
  const countResult=(part:ToolResultPart,refs:ReadImageReference[]=[])=>{
    const {providerOptions:_,...wirePart}=part
    const output=part.output.type==='text'?{...part.output,value:formatToolResultMarkdown(part.output.value)}:part.output
    deltaCharacters+=JSON.stringify({...wirePart,output}).length
    for(const ref of refs)deltaImageTokens+=256+Math.ceil(ref.width/28)*Math.ceil(ref.height/28)
  }
  const retainCompleted=(publish=true)=>{
    retained=liveEstimate()
    if(publish&&retained)publishContext(retained)
    clearContextTimer()
  }
  const textForEstimate=(body:Record<string,unknown>)=>{
    if(!imageCount)return JSON.stringify(body)
    const sanitized=withoutEncodedImages(body)
    if(sanitized.count!==imageCount)throw new Error('The selected provider did not serialize the image tool results correctly.')
    return JSON.stringify(sanitized.value)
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
      const upperInput = Math.max(systemTokens, estimateTokens(textForEstimate(serialized)) + imageTokens)
      serialized.max_tokens = Math.min(options?.maxOutputTokens??contextWindow,Math.max(0, contextWindow - upperInput - margin))
      body = JSON.stringify(serialized)
    }
    const countableText = imageCount ? textForEstimate(serialized) : body
    const usedTokens = Math.max(systemTokens,estimateTokens(countableText)+imageTokens)
    const estimate:AiContextEstimate={ usedTokens, ...prefixEstimate, conversationTokens: usedTokens - systemTokens, contextWindowTokens: contextWindow, characterEstimate:true, canonicalSystemEstimate:true, ...(messages.some(isSummary)?{compacted:true}:{}) }
    const maxInput = contextWindow - margin - minimumOutput
    const exceedsBudget = usedTokens > maxInput || (custom && Number(serialized.max_tokens) < minimumOutput)
    if (custom && (options?.maxOutputTokens ?? contextWindow) < minimumOutput)
      throw new Error('The selected model allows fewer than '+minimumOutput+' output tokens. Choose a model with a larger reply allowance.')
    if (pendingCompaction && compaction) {
      const pending=pendingCompaction
      // Never publish an optimistic summary. Verify the actual reserialized
      // provider request before durable checkpoint/receipt publication.
      if(exceedsBudget || usedTokens>=pending.beforeTokens)
        throw new CompactionRejected(contextWindow,'The compacted context did not fit or shrink sufficiently.')
      signal.throwIfAborted()
      try {
        await compaction.save(pending.history,pending.stepCount,{
          kind:'compaction',id:randomUUID(),label:'Context compacted',summary:pending.summary,
          beforeTokens:pending.beforeTokens,afterTokens:usedTokens,model:compaction.model,at:Date.now(),
        },estimate)
      } catch(error) {
        signal.throwIfAborted()
        throw new CompactionRejected(contextWindow,'The checkpoint could not be saved.')
      }
      pendingCompaction=undefined
      signal.throwIfAborted()
    }
    clearContextTimer()
    admitted=retained=estimate
    deltaCharacters=deltaImageTokens=0
    publishContext(estimate)
    if(compaction && attemptedBoundary!==steps.length && usedTokens>=Math.min(compactionThreshold(compaction.settings,contextWindow),maxInput+1)) {
      const plan=planCompaction(messages.slice(prefix.length),currentUser,compaction.settings,{
        usedTokens, systemTokens, maxInput,
      })
      if(plan)throw new CompactionRequested(contextWindow,plan,usedTokens)
      // There is nothing eligible to summarize. A soft threshold must not
      // interrupt a valid request; the true admission guard still applies.
    }
    if(exceedsBudget) {
      if(compaction)throw new CompactionRejected(contextWindow,'There is not enough eligible older history to summarize within this model’s context window.')
      throw new ContextLimitError(contextWindow)
    }
    return body
  }
  // Same-account/model summarization keeps the actual provider prefix, including
  // schemas and replay items. The appended request and response are temporary;
  // the summary stream never enters the normal dispatcher or saved steps.
  const summarizeAtBoundary=async(plan:CompactionPlan,materialized:ModelMessage[])=>{
    if(compaction?.reusePrefix){
      let text='',outcome:StepOutcome|undefined
      try {
        await stream({...request,system:codeModePrompt,effort:compaction.reusePrefix.effort},signal,event=>{
          signal.throwIfAborted()
          if(event.type==='text'){
            text+=event.delta
            if(estimateTokens(text)>plan.maxSummaryTokens+256)throw new CompactionRejected(contextWindow,'The summary exceeded its output budget.')
          }
        },{
          messages:[...materialized,cachedSummaryMessage(plan.maxSummaryTokens)],imageCount,
          admit:async body=>{
            signal.throwIfAborted()
            const serialized=JSON.parse(body) as Record<string,unknown>
            // Retain tool schemas for the prefix, but disable calls on this request.
            serialized.tool_choice='none'
            if(custom)serialized.max_tokens=contextWindow
            const used=estimateTokens(textForEstimate(serialized))+imageTokens
            const available=Math.min(options?.maxOutputTokens??contextWindow,contextWindow-used-margin)
            if(available<plan.maxSummaryTokens)throw new CachedSummaryTooLarge(contextWindow)
            if(custom)serialized.max_tokens=available
            return JSON.stringify(serialized)
          },
          complete:result=>{outcome=result},
        })
        signal.throwIfAborted()
        if(outcome?.calls.length)throw new CompactionRejected(contextWindow,'The summary model requested a tool despite tool calling being disabled. No summary tool operation ran.')
        if(!outcome||outcome.finishReason!=='stop')throw new CompactionRejected(contextWindow,'The summary response did not complete.')
        return validateContextSummary(text,plan.maxSummaryTokens)
      }catch(error){
        if(!(error instanceof CachedSummaryTooLarge))throw error
      }
    }
    return compaction!.summarize(plan.older,signal,plan.maxSummaryTokens)
  }
  // Every continuation admits its actual growing history. Stop, context and
  // provider failures remain authoritative; no arbitrary turn-wide step cap.
  try { for (;;) {
    signal.throwIfAborted()
    let outcome: StepOutcome | undefined
    const materialized = await materializeReadImages(messages,custom&&!options?.multipartToolImages,imageStorage,signal)
    imageCount=materialized.imageCount;imageTokens=materialized.imageTokens
    try {
      usage = await stream({ ...request, system: codeModePrompt }, signal, stepEmit, {
        messages:materialized.messages, imageCount, admit, complete: result => { outcome = result },
      })
    } catch(error) {
      if(!(error instanceof CompactionRequested)||!compaction)throw error
      signal.throwIfAborted()
      attemptedBoundary=steps.length
      emit({id:request.id,type:'compacting'})
      const summary=(await summarizeAtBoundary(error.plan,materialized.messages)).trim()
      signal.throwIfAborted()
      if(!summary || estimateTokens(summary)>error.plan.maxSummaryTokens)
        throw new CompactionRejected(contextWindow,'The summary model returned an empty or over-budget handoff.')
      const history=[summaryMessage(summary),...error.plan.retained]
      pendingCompaction={history,summary,beforeTokens:error.beforeTokens,stepCount:steps.length}
      messages.splice(prefix.length,messages.length-prefix.length,...history)
      // Admission cancelled the old request before transmission. Retry exactly
      // the same safe boundary with the staged summary + verbatim tail.
      continue
    }
    signal.throwIfAborted()
    if (!outcome) throw new Error('The provider did not complete its response.')
    const { calls, messages: response, finishReason } = outcome
    // Do not let a pending text timer publish completed tool arguments or
    // partial results. Only publish the whole saved tool exchange.
    clearContextTimer()
    deltaCharacters=JSON.stringify(response).length
    deltaImageTokens=0
    if (!calls.length) {
      if (finishReason !== 'stop') throw new Error('The provider stopped before completing the response.')
      steps.push(...response)
      await saveStep?.(steps)
      retainCompleted()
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
        const part:ToolResultPart={type:'tool-result',toolCallId:call.toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(value)}}
        results.push(part)
        countResult(part)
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
      const part:ToolResultPart={
        type:'tool-result',toolCallId:call.toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(actual)},
        ...(refs.length?{providerOptions:{tidecode:{readImages:refs.map(ref=>({...ref}))}}}:{})
      }
      results.push(part)
      countResult(part,refs)
    }
    const toolMessage: ModelMessage = { role: 'tool', content: results }
    messages.push(...response, toolMessage)
    steps.push(...response, toolMessage)
    await saveStep?.(steps)
    // The next admission publishes the complete exchange in one exact jump.
    // Keep its settled estimate for Stop/Steer if no continuation is sent.
    retainCompleted(false)
    signal.throwIfAborted()
    if(await yieldForSteering?.())return usage
  } } finally {
    clearContextTimer()
    // Incomplete provider steps are not in the replayable history. Never
    // leave an inflated provisional estimate on Stop or an error.
    if(retained)publishContext(retained)
  }
}
