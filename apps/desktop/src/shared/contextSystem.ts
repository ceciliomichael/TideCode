import type { ModelMessage } from 'ai'
import { codeModeExample, codeModePrompt, codeModeToolDefinitions, type CodeModeExample } from './codeModePrompt.ts'
import { builtinCatalogPreflight, preflightDescribeHint } from './builtinCatalog.ts'
import { estimateTokens } from './tokenEstimate.ts'

export function createContextSystemText(example: CodeModeExample = codeModeExample, terminalEnabled=false, formattedPreflight?:readonly ModelMessage[]) {
  // UI preview and admitted request count the same canonical system payload.
  // The static compact listings are only for non-Electron development previews.
  return JSON.stringify({system: codeModePrompt, tools: codeModeToolDefinitions, example, preflight:formattedPreflight??builtinCatalogPreflight(terminalEnabled), ...(!formattedPreflight?{preflightHint:preflightDescribeHint}:{})})
}

/** Keep the combined canonical estimate unchanged while separating the primer
 * and initial hidden tools from system instructions and tool schemas. */
export function contextPrefixEstimate(example?: CodeModeExample, terminalEnabled=false, formattedPreflight?:readonly ModelMessage[]) {
  const systemTokens=estimateTokens(JSON.stringify({system:codeModePrompt,tools:codeModeToolDefinitions}))
  const combined=estimateTokens(createContextSystemText(example,terminalEnabled,formattedPreflight))
  return {systemTokens,preflightTokens:combined-systemTokens}
}
