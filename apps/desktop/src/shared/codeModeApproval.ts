import { codeModeLanguage, type CodeModeLanguage } from './codeModeLanguage.ts'

const prefix = '<tool_options>Proceed with routine, reversible actions within my request. Before an action that may delete or overwrite important data, access sensitive credentials or private files, affect paths outside the workspace, install software, send data externally, or change system settings, ask for my confirmation using '
const suffix = ' Judge the effect, not just the function name; if uncertain, ask. Do not request approval for harmless routine inspection or work already explicitly authorized.</tool_options>'
export const pythonApprovalOn = prefix+'_options={"requireApproval": True} on that tools.* function.'+suffix
export const legacyJavascriptApprovalOn = prefix+'{requireApproval:true} as the second argument to that tools.* function.'+suffix
export const javascriptApprovalOn = prefix+'{requireApproval:true} as the second argument to that tools.* function (example: return await tools.create_file({path:"notes.txt",content:"text"}, {requireApproval:true})).'+suffix
export const approvalOff = '<tool_options>Omit the optional second argument; TideCode handles confirmation.</tool_options>'
export const approvalNotices = [pythonApprovalOn,javascriptApprovalOn,legacyJavascriptApprovalOn,approvalOff] as const

export function approvalOn(language:CodeModeLanguage):string {
  return language==='javascript'?javascriptApprovalOn:pythonApprovalOn
}
/** The historic Python values remain byte-identical. JS turns record their
 * language with the mode so replay never reconstructs old approval instructions
 * using the imported developer switch. No schema or model-facing field added. */
export function storedApprovalOption(enabled:boolean):string {
  const value=enabled?'1':'0'
  return codeModeLanguage==='javascript'?'js:'+value:value
}
export function readApprovalOption(raw:string|null):{enabled:boolean;language:CodeModeLanguage} {
  return {enabled:raw==='1'||raw==='js:1',language:raw?.startsWith('js:')?'javascript':'python'}
}
