import { codeModeExample, codeModeSystem, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt'

export function createContextSystemText(example: CodeModeExample = codeModeExample, terminalEnabled=false) {
  return JSON.stringify({system: codeModeSystem(terminalEnabled), tools: codeModeToolDefinitions, example})
}
