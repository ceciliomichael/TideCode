export type CodeModeLanguage = 'python' | 'javascript'

// Change only this line to switch the entire model-facing Code Mode contract.
export const codeModeLanguage: CodeModeLanguage = 'python'
export function isJavaScriptCodeMode(): boolean {
  return codeModeLanguage === 'javascript'
}
