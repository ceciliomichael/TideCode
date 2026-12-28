import { codeModeExample, codeModePrompt, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt'

export function createContextSystemText(example: CodeModeExample = codeModeExample) {
  return JSON.stringify({system: codeModePrompt, tools: codeModeToolDefinitions, example})
}
