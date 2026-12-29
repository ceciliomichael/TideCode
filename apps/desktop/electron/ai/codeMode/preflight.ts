import type { ModelMessage, ToolCallPart, ToolResultPart } from 'ai'
import { codeModeToolName, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { workspaceContracts, terminalContracts } from '../../../src/shared/workspaceFunctions.ts'
import type { CodeModeDispatch } from './registry.ts'

export type PreflightCall = ({toolName:typeof codeModeToolName;input:CodeModeInput}|{toolName:"describe";input:{name:string}})&{result:unknown}

/** Describe each canonical available function through the actual registry. Each result has its
 * own matching native Describe call. */
export async function describePreflight(dispatch:CodeModeDispatch,terminalEnabled:boolean,signal:AbortSignal):Promise<PreflightCall[]> {
  const contracts=[...workspaceContracts,...(terminalEnabled?terminalContracts:[])]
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
export function preflightMessages(calls:readonly PreflightCall[]):ModelMessage[] {
  if(!calls.length)return []
  const assistant:ToolCallPart[]=[],tool:ToolResultPart[]=[]
  for(const [index,call] of calls.entries()){
    const toolCallId='call_tidecode_preflight_'+index
    assistant.push({type:'tool-call',toolCallId,toolName:call.toolName,input:call.input})
    tool.push({type:'tool-result',toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(call.result)}})
  }
  return [{role:'assistant',content:assistant},{role:'tool',content:tool}]
}
