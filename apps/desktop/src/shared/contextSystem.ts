import { codeModeExample, codeModePrompt, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt'
import { workspaceContracts, terminalContracts } from './workspaceFunctions'

export function createContextSystemText(example: CodeModeExample = codeModeExample, terminalEnabled=false) {
  // Before a provider request, approximate the hidden Describe batch locally.
  // Actual matched preflight results and instruction text are counted by admission.
  return JSON.stringify({system: codeModePrompt, tools: codeModeToolDefinitions, example, preflight:[...workspaceContracts,...(terminalEnabled?terminalContracts:[])]})
}
