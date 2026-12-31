import { defaultReasoningDraft, type CustomModel, type CustomReasoningDraft } from '../../../../src/shared/customProviders.ts'

import { gitTaskContextLimit } from '../../../../src/shared/ai.ts'

export { deepSeekBaseURL } from '../../../../src/shared/customProviders.ts'
const known: Record<string,{name:string;vision:boolean}> = {
  'deepseek-flash': {name:'DeepSeek-V4.1-Flash',vision:true},
  'deepseek-v4-pro': {name:'DeepSeek-V4-Pro',vision:false},
}
const deprecated=new Set(['deepseek-chat','deepseek-reasoner','deepseek-v4-flash','deepseek-v4-flash-vision-exp'])
const effortOrder=['none','low','medium','max'] as const
const actualEffort: Record<string,string>={minimal:'low',low:'low',medium:'medium',high:'medium',xhigh:'medium',max:'max',ultra:'max'}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const positive=(input:unknown)=>typeof input==='number'&&Number.isSafeInteger(input)&&input>0&&input<=20_000_000?input:undefined

export type DeepSeekModelMetadata=Pick<CustomModel,'id'|'name'|'reasoning'|'contextWindowTokens'|'maxOutputTokens'|'supportsImage'>

export function parseDeepSeekModels(rows:unknown[]):DeepSeekModelMetadata[]{
  const available=new Map<string,DeepSeekModelMetadata>()
  for(const item of rows.slice(0,1000)){
    if(!record(item)||typeof item.id!=='string'||!item.id||item.id.length>200||/[\x00-\x20\x7f]/.test(item.id)||deprecated.has(item.id))continue
    const documented=Object.hasOwn(known,item.id)?known[item.id]:undefined
    const capability=record(item.effort)?item.effort:undefined
    // Known public models support both modes. Future models need actual
    // metadata before we advertise them as compatible agent models.
    const contextWindowTokens=positive(item.context_window)??(documented?1_048_576:undefined)
    const maxOutputTokens=positive(item.max_output_tokens)??(documented?393_216:undefined)
    if(!contextWindowTokens||!maxOutputTokens||maxOutputTokens>contextWindowTokens||(!documented&&(!capability||!Array.isArray(item.output_modalities)||!item.output_modalities.includes('text'))))continue
    const levels=Array.isArray(capability?.supported_levels)?capability.supported_levels.map(value=>typeof value==='string'&&Object.hasOwn(actualEffort,value)?actualEffort[value]:undefined).filter(Boolean):documented?['low','medium','max']:[]
    const efforts=effortOrder.filter(level=>level==='none'||levels.includes(level))
    const recommended=typeof capability?.default_level==='string'&&Object.hasOwn(actualEffort,capability.default_level)?actualEffort[capability.default_level]:'medium'
    const defaultValue=efforts.includes(recommended as typeof effortOrder[number])?recommended:efforts[1]??'none'
    const reasoning:CustomReasoningDraft={...defaultReasoningDraft,type:'effort',parameter:'reasoning_effort',efforts:efforts.join(', '),defaultValue}
    const label=typeof item.name==='string'?item.name.trim().slice(0,200):''
    const supportsImage=Array.isArray(item.input_modalities)?item.input_modalities.includes('image'):documented?.vision??false
    available.set(item.id,{id:item.id,name:label||documented?.name||item.id,contextWindowTokens,maxOutputTokens,supportsImage,reasoning})
  }
  if(!available.size)throw new Error('No supported DeepSeek chat models were returned.')
  return [...available.values()]
}

export function deepSeekBody(body:Record<string,unknown>,model:CustomModel,effort:string|undefined){
  const chosen=effort||model.reasoning.defaultValue
  if(!model.reasoning.efforts.split(',').map(value=>value.trim()).includes(chosen)||!effortOrder.includes(chosen as typeof effortOrder[number]))
    throw new Error('Choose None, Low, Medium or Max supported by this DeepSeek model.')
  const result:Record<string,unknown>={...body,thinking:{type:chosen==='none'?'disabled':'enabled'}}
  // DeepSeek does not accept "none" as reasoning_effort in Chat Completions.
  delete result.reasoning_effort
  if(chosen!=='none')result.reasoning_effort=chosen==='medium'?'high':chosen
  if(Array.isArray(result.messages)&&Array.isArray(result.tools)){
    // The provider requires reasoning_content on previous assistant turns
    // when tools are available. The SDK replays genuine reasoning text. For
    // app-generated preflight, non-thinking, or transferred messages there
    // is no provider reasoning to replay; represent that honestly as empty.
    result.messages=result.messages.map(message=>record(message)&&message.role==='assistant'&&typeof message.reasoning_content!=='string'
      ?{...message,reasoning_content:''}:message)
  }
  return result
}

/** Git evidence and generated reasoning share the task's fixed context. */
export function deepSeekTaskOutputTokens(model:CustomModel,effort:string|undefined){
  const chosen=effort||model.reasoning.defaultValue
  const preferred=chosen==='none'?1024:chosen==='max'?16_384:8192
  const context=Math.min(model.contextWindowTokens??gitTaskContextLimit,gitTaskContextLimit)
  return Math.min(model.maxOutputTokens??1024,Math.max(256,Math.floor(context/2)),preferred)
}
