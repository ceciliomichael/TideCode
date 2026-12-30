import type { ModelMessage } from 'ai'
import { codeModeExample, codeModePrompt, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt.ts'
import { workspaceContracts, terminalContracts } from './workspaceFunctions.ts'
import { estimateDisplayTokens } from './chatContext.ts'

export function createContextSystemText(example: CodeModeExample = codeModeExample, terminalEnabled=false, formattedPreflight?:readonly ModelMessage[]) {
  // UI preview and admitted request count the same canonical system payload.
  // The raw static contracts are only for non-Electron development previews.
  return JSON.stringify({system: codeModePrompt, tools: codeModeToolDefinitions, example, preflight:formattedPreflight??[...workspaceContracts,...(terminalEnabled?terminalContracts:[])]})
}

/** Keep the combined canonical estimate unchanged while separating the primer
 * and initial hidden tools from system instructions and tool schemas. */
export function contextPrefixEstimate(example?: CodeModeExample, terminalEnabled=false, formattedPreflight?:readonly ModelMessage[]) {
  const systemTokens=estimateDisplayTokens(JSON.stringify({system:codeModePrompt,tools:codeModeToolDefinitions}))
  const combined=estimateDisplayTokens(createContextSystemText(example,terminalEnabled,formattedPreflight))
  return {systemTokens,preflightTokens:combined-systemTokens}
}
