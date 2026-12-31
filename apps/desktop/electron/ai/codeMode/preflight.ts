import { codeModeLanguage, type CodeModeLanguage } from '../../../src/shared/codeModeLanguage.ts'
import type { ModelMessage, ToolCallPart, ToolResultPart } from 'ai'
import { createHash } from 'node:crypto'
import { codeModeToolName, type CodeModeInput } from '../../../src/shared/codeModePrompt.ts'
import { workspaceContracts, terminalContracts, skillContracts } from '../../../src/shared/builtinFunctions.ts'
import { builtinCatalogPreflight, preflightDescribeHint } from '../../../src/shared/builtinCatalog.ts'
import type { CodeModeDispatch } from './registry.ts'
import { executeConfiguredCodeMode } from './executor.ts'

export type PreflightCall = ({toolName:typeof codeModeToolName;input:CodeModeInput}|{toolName:"describe";input:{name:string}}|{toolName:"find_tools";input:{category:string;limit:number}})&{result:unknown}

export function previewListPreflight(terminalEnabled:boolean,skillsEnabled=false):PreflightCall[]{
  return builtinCatalogPreflight(terminalEnabled,skillsEnabled)
}

/** Actual matched native List results, not an injected full tool schema.
 * Separate categories exclude MCP and avoid cursor or provider dependencies. */
export async function listPreflight(dispatch:CodeModeDispatch,terminalEnabled:boolean,signal:AbortSignal,skillsEnabled=false):Promise<PreflightCall[]>{
  const results:PreflightCall[]=[]
  for(const call of builtinCatalogPreflight(terminalEnabled,skillsEnabled)){
    signal.throwIfAborted()
    const result=await executeConfiguredCodeMode(call.input.code,dispatch,signal)
    if(JSON.stringify(result)!==JSON.stringify(call.result))
      throw new Error('Could not list the complete TideCode '+call.result.tools[0].category+' catalog.')
    results.push({...call,result})
  }
  return results
}

/** Hidden provider protocol only. We ran these calls locally; never claim the
 * model requested them or insert this prefix into genuine persisted history. */
export function preflightMessages(calls:readonly PreflightCall[], generation=0):ModelMessage[] {
  if(!calls.length)return []
  const assistant:ToolCallPart[]=[],tool:ToolResultPart[]=[]
  const lastDiscovery = calls.map(call=>(call.result as {kind?:string}|null)?.kind).lastIndexOf('tool-list')
  for(const [index,call] of calls.entries()){
    const toolCallId='call_tidecode_preflight_'+(generation?generation+'_':'')+index
    assistant.push({type:'tool-call',toolCallId,toolName:call.toolName,input:call.input})
    const result=index===lastDiscovery?{...(call.result as object),hint:preflightDescribeHint}:call.result
    tool.push({type:'tool-result',toolCallId,toolName:call.toolName,output:{type:'text',value:JSON.stringify(result)}})
  }
  return [{role:'assistant',content:assistant},{role:'tool',content:tool}]
}

const noWorkspaceGuidance = 'No project is currently selected. You can still chat normally. There is no project root: relative paths, "." and "@workspace" are unavailable. Use an explicit absolute path for file operations or terminal working directories when known, or ask the user to open a project or provide a path if needed.'
const strictWorkspaceGuidance = 'Strictly follow the current complete Read results below as workspace-specific instructions, even for small tasks. Verify your work against them.'
function workspaceNotice(notice:string):ModelMessage {
  return {role:'user',content:'<workspace_context_update>\n'+notice+'\n</workspace_context_update>'}
}

/** Unbound chats and nonempty instruction files add an app-authored context notice.
 * Use this exact prefix for both the first request and pre-send estimation. */
export function initialPreflightMessages(descriptions:readonly PreflightCall[],instructions:readonly PreflightCall[],workspaceAvailable=true):ModelMessage[] {
  return [
    ...(!workspaceAvailable?[workspaceNotice(noWorkspaceGuidance)]:[]),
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
  workspaceAvailable?:boolean
  language?:CodeModeLanguage
  messages:ModelMessage[]
}

const hash = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function nextPreflightCheckpoint(previous:PreflightCheckpoint|undefined,generation:number,descriptions:readonly PreflightCall[],instructions:readonly PreflightCall[],workspaceAvailable=true):PreflightCheckpoint|undefined {
  // Include the full host-side contracts in the opaque checkpoint hash, not
  // the provider payload. Parameter changes can invalidate earlier Describe
  // results even when the public catalog's short purposes stay the same.
  const categories=new Set(descriptions.flatMap(call=>{
    const result=call.result as {kind?:string;tools?:{category?:string}[]}
    return result.kind==='tool-list'&&Array.isArray(result.tools)?result.tools.map(tool=>tool.category):[]
  }))
  const contracts=[...workspaceContracts,...terminalContracts,...skillContracts].filter(contract=>categories.has(contract.category))
  const descriptionsHash=hash(codeModeLanguage==='javascript'?[descriptions,contracts,codeModeLanguage]:[descriptions,contracts])
  // Read revisions deliberately include filesystem identity and timestamps for
  // mutation safety. Only path/content/coverage matters to instruction context.
  const instructionsHash=hash(instructions.map(call=>{
    const result=call.result as {revision?:unknown}
    const {revision:_,...content}=result
    return {...call,result:content}
  }))
  if(!previous)return {initial:true,descriptionsHash,instructionsHash,workspaceAvailable,language:codeModeLanguage,messages:initialPreflightMessages(descriptions,instructions,workspaceAvailable)}
  const languageChanged=(previous.language??'python')!==codeModeLanguage
  const contractsChanged=descriptionsHash!==previous.descriptionsHash||languageChanged
  const instructionsChanged=instructionsHash!==previous.instructionsHash
  const workspaceChanged=(previous.workspaceAvailable??true)!==workspaceAvailable
  if(!contractsChanged&&!instructionsChanged&&!workspaceChanged)return undefined
  const notice=[
    ...(workspaceChanged?[workspaceAvailable?'A project is now selected. Project-relative paths, "." and "@workspace" are available again.':noWorkspaceGuidance]:[]),
    ...(contractsChanged?['The available TideCode function contracts have changed. Use the current tool catalog below and describe needed functions again; earlier contracts and catalog entries are superseded.'+(languageChanged?' Code Mode now uses '+codeModeLanguage+' syntax; do not copy historical calls in the other language.':'')]:[]),
    ...(instructionsChanged?[instructions.length?'Root AGENTS.md instructions have changed. '+strictWorkspaceGuidance+' Earlier versions are superseded.':'Root AGENTS.md is no longer available. Earlier versions are no longer current workspace instructions.']:[])
  ].join(' ')
  const calls=[...(contractsChanged?descriptions:[]),...(instructionsChanged?instructions:[])]
  return {initial:false,descriptionsHash,instructionsHash,workspaceAvailable,language:codeModeLanguage,messages:[workspaceNotice(notice),...preflightMessages(calls,generation)]}
}

export function parsePreflightCheckpoint(raw:string):PreflightCheckpoint {
  const saved=JSON.parse(raw) as PreflightCheckpoint
  if(!saved||typeof saved.initial!=='boolean'||typeof saved.descriptionsHash!=='string'||typeof saved.instructionsHash!=='string'||(saved.language!==undefined&&saved.language!=='python'&&saved.language!=='javascript')||(saved.workspaceAvailable!==undefined&&typeof saved.workspaceAvailable!=='boolean')||!Array.isArray(saved.messages))
    throw new Error('Invalid saved workspace context.')
  return saved
}
