/** TideCode's common context unit: one estimated token per four UTF-16 code
 * units. Provider usage/limits are authoritative; this is not a tokenizer. */
export const charactersPerToken = 4
export function tokensForCharacters(count: number) {
  return Math.ceil(count / charactersPerToken)
}
export function estimateTokens(text: string) {
  return tokensForCharacters(text.length)
}
