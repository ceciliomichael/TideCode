import { type Span, type Token, type TokenKind, MAX_SOURCE_LENGTH, MAX_TOKENS, MAX_DEPTH, syntaxError } from './tokens.ts'

function decodeString(body: string, raw: boolean, start: Span): string {
  if (raw) return body
  const simple: Record<string, string> = {
    '\\': '\\', '"': '"', "'": "'", a: '\x07', b: '\b', f: '\f',
    n: '\n', r: '\r', t: '\t', v: '\v',
  }
  let result = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c !== '\\') { result += c; continue }
    const next = body[++i]
    if (next === undefined) syntaxError(start, 'Incomplete string escape.')
    if (Object.hasOwn(simple, next)) { result += simple[next]; continue }
    if (next === '\n') continue
    const width = next === 'x' ? 2 : next === 'u' ? 4 : next === 'U' ? 8 : 0
    if (width) {
      const digits = body.slice(i + 1, i + 1 + width)
      if (digits.length !== width || !/^[\da-fA-F]+$/.test(digits)) {
        syntaxError(start, 'Invalid hexadecimal escape; use a raw string for literal backslashes.')
      }
      const point = parseInt(digits, 16)
      if (point > 0x10ffff) syntaxError(start, 'Invalid Unicode escape.')
      result += String.fromCodePoint(point)
      i += width
      continue
    }
    if (/[0-7]/.test(next)) {
      const digits = body.slice(i, i + 3).match(/^[0-7]{1,3}/)![0]
      result += String.fromCodePoint(parseInt(digits, 8))
      i += digits.length - 1
      continue
    }
    if (next === 'N') syntaxError(start, 'Named Unicode escapes are not supported; use literal characters.')
    result += '\\' + next
  }
  return result
}

/** Tokenizes a small, deliberately restricted Python-like language. Newlines in
 * bracketed expressions and continuation lines are not statement separators. */
export function tokenizePython(source: string): Token[] {
  if (typeof source !== 'string' || source.length > MAX_SOURCE_LENGTH) {
    syntaxError({ line: 1, column: 1 }, 'Source exceeds the supported size limit.')
  }
  source = source.replace(/\r\n?/g, '\n')
  const tokens: Token[] = []
  const indentStack = [{ visual: 0, raw: '' }]
  const brackets: { close: string; span: Span }[] = []
  const opening: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
  let offset = 0, line = 1, column = 1
  let atLineStart = true, continued = false, hasStatement = false

  const span = (): Span => ({ line, column })
  const current = () => source[offset] ?? ''
  const char = (n: number) => source[offset + n] ?? ''
  function advance() {
    const c = source[offset++]!
    if (c === '\n') { line++; column = 1 } else column++
    return c
  }
  function push(kind: TokenKind, value = '', start = span()) {
    if (tokens.length >= MAX_TOKENS) syntaxError(start, 'Too many tokens.')
    tokens.push({ kind, value, ...start })
  }

  function readString(prefix: string, start: Span) {
    if (prefix) advance()
    const quote = current()
    const triple = source.startsWith(quote.repeat(3), offset)
    const delimiter = quote.repeat(triple ? 3 : 1)
    for (let n = 0; n < delimiter.length; n++) advance()
    const bodyStart = offset
    while (offset < source.length) {
      if (source.startsWith(delimiter, offset)) {
        const body = source.slice(bodyStart, offset)
        for (let n = 0; n < delimiter.length; n++) advance()
        push('string', decodeString(body, prefix.toLowerCase() === 'r', start), start)
        return
      }
      const c = current()
      if (c === '\n' && !triple) syntaxError(start, 'Unclosed string.')
      // Both raw and regular strings use escaping to locate the delimiter;
      // raw strings retain these bytes at decode time.
      if (advance() === '\\') {
        if (offset >= source.length) syntaxError(start, 'Incomplete string escape.')
        advance()
      }
    }
    syntaxError(start, 'Unclosed string.')
  }

  while (offset < source.length) {
    if (atLineStart) {
      const start = span()
      let raw = '', visual = 0
      while (current() === ' ' || current() === '\t') {
        const c = advance()
        raw += c
        visual = c === '\t' ? visual + 8 - visual % 8 : visual + 1
      }
      if (current() !== '\n' && current() !== '#' && offset < source.length && brackets.length === 0 && !continued) {
        const top = indentStack[indentStack.length - 1]
        if (visual > top.visual) {
          if (!raw.startsWith(top.raw)) syntaxError(start, 'Inconsistent indentation.')
          if (indentStack.length >= MAX_DEPTH) syntaxError(start, 'Too many indentation levels.')
          indentStack.push({ visual, raw })
          push('indent', '', start)
        } else {
          while (visual < indentStack[indentStack.length - 1].visual) {
            indentStack.pop()
            push('dedent', '', start)
          }
          const now = indentStack[indentStack.length - 1]
          if (visual !== now.visual || raw !== now.raw) syntaxError(start, 'Inconsistent indentation.')
        }
      }
      atLineStart = false
      continued = false
    }

    if (offset >= source.length) break
    const c = current(), start = span()
    if (c === ' ' || c === '\t') { advance(); continue }
    if (c === '#') {
      while (offset < source.length && current() !== '\n') advance()
      continue
    }
    if (c === '\n') {
      advance()
      atLineStart = true
      if (brackets.length === 0 && hasStatement) {
        push('newline', '', start)
        hasStatement = false
      }
      continue
    }
    if (c === '\\') {
      if (char(1) !== '\n') syntaxError(start, 'Unexpected backslash. Use a quoted string or explicit line continuation.')
      advance(); advance()
      atLineStart = true
      continued = true
      // A continuation with no following source is invalid.
      if (offset >= source.length) syntaxError(start, 'Incomplete line continuation.')
      continue
    }

    hasStatement = true
    if (c === "'" || c === '"') { readString('', start); continue }
    if (/[rRuU]/.test(c) && (char(1) === "'" || char(1) === '"')) {
      readString(c, start)
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      const from = offset
      advance()
      while (/[A-Za-z_0-9]/.test(current())) advance()
      push('name', source.slice(from, offset), start)
      continue
    }
    if (/[0-9]/.test(c)) {
      // Match a decimal literal maximally, then validate separators and range
      // in the parser. Leading-dot decimals are outside this subset.
      const from = offset
      while (/[0-9_]/.test(current())) advance()
      if (current() === '.') {
        advance()
        while (/[0-9_]/.test(current())) advance()
      }
      if (current() === 'e' || current() === 'E') {
        advance()
        if (current() === '+' || current() === '-') advance()
        while (/[0-9_]/.test(current())) advance()
      }
      push('number', source.slice(from, offset), start)
      continue
    }

    const pair = c + char(1)
    if (['**', '==', '!=', '<=', '>='].includes(pair)) {
      advance(); advance(); push('op', pair, start); continue
    }
    if (Object.hasOwn(opening, c)) {
      if (brackets.length >= MAX_DEPTH) syntaxError(start, 'Expression is too deeply nested.')
      brackets.push({ close: opening[c], span: start })
    } else if (c === ')' || c === ']' || c === '}') {
      if (brackets.pop()?.close !== c) syntaxError(start, 'Mismatched closing bracket.')
    } else if (!':,.=+-*/%<>;'.includes(c)) {
      syntaxError(start, 'Unexpected character ' + JSON.stringify(c) + '.')
    }
    advance()
    push('op', c, start)
  }

  if (brackets.length) syntaxError(brackets[brackets.length - 1].span, 'Incomplete or invalid syntax. Close all parentheses and quotes.')
  if (hasStatement) push('newline')
  while (indentStack.length > 1) { indentStack.pop(); push('dedent') }
  push('eof')
  return tokens
}
