export interface Span {
  readonly line: number
  readonly column: number
}
export type TokenKind = 'name' | 'number' | 'string' | 'op' | 'newline' | 'indent' | 'dedent' | 'eof'
export interface Token extends Span {
  readonly kind: TokenKind
  readonly value: string
}

export class PythonSyntaxError extends Error {
  readonly span: Span
  constructor(span: Span, detail: string) {
    super('Python tool code, line ' + span.line + ', column ' + span.column + ': ' + detail)
    this.name = 'PythonSyntaxError'
    this.span = span
  }
}

export function syntaxError(span: Span, detail: string): never {
  throw new PythonSyntaxError(span, detail)
}

export const MAX_SOURCE_LENGTH = 1_048_576 // UTF-16 units; host has independent execution budgets.
export const MAX_TOKENS = 100_000
export const MAX_DEPTH = 96

export const RESERVED_NAMES = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
  'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally',
  'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
  'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
])
