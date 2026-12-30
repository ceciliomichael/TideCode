import type { ModelMessage } from 'ai'
import { codeModeExample, codeModePrompt, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt.ts'
import { workspaceContracts, terminalContracts } from './workspaceFunctions.ts'

export function createContextSystemText(example: CodeModeExample = codeModeExample, terminalEnabled=false, formattedPreflight?:readonly ModelMessage[]) {
  // UI preview and admitted request count the same canonical system payload.
  // The raw static contracts are only for non-Electron development previews.
  return JSON.stringify({system: codeModePrompt, tools: codeModeToolDefinitions, example, preflight:formattedPreflight??[...workspaceContracts,...(terminalEnabled?terminalContracts:[])]})
}
