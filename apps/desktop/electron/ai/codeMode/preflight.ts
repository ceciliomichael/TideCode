import type { ModelMessage, ToolCallPart, ToolResultPart } from 'ai'
import { createHash } from 'node:crypto'
import { codeModeToolName, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { workspaceContracts, terminalContracts } from '../../../src/shared/workspaceFunctions.ts'
import { skillContracts } from '../../../src/shared/skillFunctions.ts'
import type { CodeModeDispatch } from './registry.ts'

export type PreflightCall = ({toolName:typeof codeModeToolName;input:CodeModeInput}|{toolName:"describe";input:{name:string}})&{result:unknown}

/** Describe each canonical available function through the actual registry. Each result has its
 * own matching native Describe call. */
export function previewDescribePreflight(terminalEnabled:boolean,skillsEnabled=false):PreflightCall[] {
  return [...workspaceContracts,...(terminalEnabled?terminalContracts:[]),...(skillsEnabled?skillContracts:[])].map(contract=>({
    toolName:'describe',input:{name:contract.name},result:{kind:'tool-description',...contract}
  }))
}

export async function describePreflight(dispatch:CodeModeDispatch,terminalEnabled:boolean,signal:AbortSignal,skillsEnabled=false):Promise<PreflightCall[]> {
  const contracts=[...workspaceContracts,...(terminalEnabled?terminalContracts:[]),...(skillsEnabled?skillContracts:[])]
  const results:PreflightCall[]=[]
  for(const {name} of contracts){
    signal.throwIfAborted()
    const result=await dispatch('describe',{name},signal)
    if(!result||typeof result!=='object'||(result as {kind?:unknown}).kind!=='tool-description'||(result as {name?:unknown}).name!==name)
      throw new Error('Could not describe TideCode function: '+name)
    results.push({toolName:"describe",input:{name},result})
  }
  return results
}

/** Hidden provider protocol only. We ran these calls locally; never claim the
 * model requested them or insert this prefix into genuine persisted history. */
export function preflightMessages(calls:readonly PreflightCall[], generation=0):ModelMessage[] {
  if(!calls.length)return []
  const assistant:ToolCallPart[]=[],tool:ToolResultPart[]=[]
  for(const [index,call] of calls.entries()){
    const toolCallId='call_tidecode_preflight_'+(generation?generation+'_':'')+index
    assistant.push({type:'tool-call',toolCallId,toolName:call.toolName,input:call.input})
    tool.push({type:'tool-result',toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(call.result)}})
  }
  return [{role:'assistant',content:assistant},{role:'tool',content:tool}]
}

const strictWorkspaceGuidance = 'Strictly follow the current complete Read results below as workspace-specific instructions, even for small tasks. Verify your work against them.'
function workspaceNotice(notice:string):ModelMessage {
  return {role:'user',content:'<workspace_context_update>\n'+notice+'\n</workspace_context_update>'}
}

/** Only nonempty instruction files add a separate app-authored user message.
 * Use this exact prefix for both the first request and pre-send estimation. */
export function initialPreflightMessages(descriptions:readonly PreflightCall[],instructions:readonly PreflightCall[]):ModelMessage[] {
  return [
    ...(instructions.length?[workspaceNotice('Root AGENTS.md instructions are available. '+strictWorkspaceGuidance)]:[]),
    ...preflightMessages([...descriptions,...instructions]),
  ]
}

/** A durable record belongs to the turn where this hidden context actually
 * entered the request. The initial batch is replayed before the history;
 * subsequent changes are replayed at their original turn boundary. */
export type PreflightCheckpoint = {
  initial:boolean
  descriptionsHash:string
  instructionsHash:string
  messages:ModelMessage[]
}

const hash = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function nextPreflightCheckpoint(previous:PreflightCheckpoint|undefined,generation:number,descriptions:readonly PreflightCall[],instructions:readonly PreflightCall[]):PreflightCheckpoint|undefined {
  const descriptionsHash=hash(descriptions)
  // Read revisions deliberately include filesystem identity and timestamps for
  // mutation safety. Only path/content/coverage matters to instruction context.
  const instructionsHash=hash(instructions.map(call=>{
    const result=call.result as {revision?:unknown}
    const {revision:_,...content}=result
    return {...call,result:content}
  }))
  if(!previous)return {initial:true,descriptionsHash,instructionsHash,messages:initialPreflightMessages(descriptions,instructions)}
  const contractsChanged=descriptionsHash!==previous.descriptionsHash
  const instructionsChanged=instructionsHash!==previous.instructionsHash
  if(!contractsChanged&&!instructionsChanged)return undefined
  const notice=[
    ...(contractsChanged?['The available TideCode function contracts have changed. Use the current described contracts below; earlier function descriptions and tool-use instructions are superseded.']:[]),
    ...(instructionsChanged?[instructions.length?'Root AGENTS.md instructions have changed. '+strictWorkspaceGuidance+' Earlier versions are superseded.':'Root AGENTS.md is no longer available. Earlier versions are no longer current workspace instructions.']:[])
  ].join(' ')
  const calls=[...(contractsChanged?descriptions:[]),...(instructionsChanged?instructions:[])]
  return {initial:false,descriptionsHash,instructionsHash,messages:[workspaceNotice(notice),...preflightMessages(calls,generation)]}
}

export function parsePreflightCheckpoint(raw:string):PreflightCheckpoint {
  const saved=JSON.parse(raw) as PreflightCheckpoint
  if(!saved||typeof saved.initial!=='boolean'||typeof saved.descriptionsHash!=='string'||typeof saved.instructionsHash!=='string'||!Array.isArray(saved.messages))
    throw new Error('Invalid saved workspace context.')
  return saved
}
