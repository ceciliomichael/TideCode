import { type Token, type Span, RESERVED_NAMES, MAX_DEPTH, syntaxError } from './tokens.ts'
import { tokenizePython } from './pythonLexer.ts'
import type { BinaryOperator, UnaryOperator, Branch, Entry, Expr, Stmt } from './ir.ts'

const precedence = new Map<BinaryOperator, number>([
  ['or', 1], ['and', 2], ['==', 4], ['!=', 4], ['<', 4], ['>', 4], ['<=', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6],
])
const location = (t: Span): Span => ({ line: t.line, column: t.column })

/** Parse a deliberately limited language into data, not executable host code. */
export function parsePythonToolCode(source: string): Stmt[] {
  return new PythonParser(tokenizePython(source)).parse()
}

class PythonParser {
  private index = 0
  private depth = 0
  private readonly tokens: Token[]
  constructor(tokens: Token[]) { this.tokens = tokens }

  private current(): Token { return this.tokens[this.index] }
  private next(): Token { return this.tokens[this.index + 1] ?? this.current() }
  private advance(): Token { return this.tokens[this.index++] }
  private is(value: string) {
    const token = this.current()
    return (token.kind === 'name' || token.kind === 'op') && token.value === value
  }
  private take(value: string) {
    if (!this.is(value)) return false
    this.advance()
    return true
  }
  private expect(value: string) {
    if (!this.take(value)) syntaxError(this.current(), 'Expected ' + JSON.stringify(value) + '.')
  }
  private at(kind: Token['kind']) { return this.current().kind === kind }
  private expectKind(kind: Token['kind'], message: string): Token {
    if (!this.at(kind)) syntaxError(this.current(), message)
    return this.advance()
  }
  private nested<T>(action: () => T): T {
    if (++this.depth > MAX_DEPTH) syntaxError(this.current(), 'Expression or statement is too deeply nested.')
    try { return action() } finally { this.depth-- }
  }

  parse(): Stmt[] {
    const result: Stmt[] = []
    while (!this.at('eof')) result.push(this.statement())
    if (!result.length) syntaxError(this.current(), 'Provide Python tool code.')
    return result
  }

  private statement(): Stmt {
    return this.nested(() => {
      if (this.is('if')) return this.ifStatement()
      if (this.is('for')) return this.forStatement()
      return this.simpleStatement()
    })
  }
  private simpleStatement(): Stmt {
    const start = this.current(), span = location(start)
    let statement: Stmt
    if (this.take('return')) {
      const value = this.at('newline') ? undefined : this.tupleExpression()
      statement = { ...span, kind: 'return', value }
    } else if (this.take('pass')) {
      statement = { ...span, kind: 'pass' }
    } else if (start.kind === 'name' && this.next().kind === 'op' && this.next().value === '=') {
      const name = this.variable(this.advance())
      this.expect('=')
      statement = { ...span, kind: 'assign', name, value: this.expression() }
    } else {
      statement = { ...span, kind: 'expression', value: this.expression() }
    }
    this.expectKind('newline', 'Expected end of statement. Unsupported or incomplete syntax.')
    return statement
  }

  private variable(token: Token): string {
    if (token.kind !== 'name' || token.value === 'tools' || RESERVED_NAMES.has(token.value)) {
      syntaxError(token, 'Use a simple variable name other than tools.')
    }
    return token.value
  }
  private suite(): Stmt[] {
    this.expect(':')
    if (!this.at('newline')) return [this.simpleStatement()]
    this.advance()
    this.expectKind('indent', 'Expected an indented block.')
    const body: Stmt[] = []
    while (!this.at('dedent') && !this.at('eof')) body.push(this.statement())
    if (!body.length) syntaxError(this.current(), 'Expected an indented statement.')
    this.expectKind('dedent', 'Unclosed block.')
    return body
  }
  private ifStatement(): Stmt {
    const start = this.advance(), branches: Branch[] = []
    branches.push({ ...location(start), condition: this.expression(), body: this.suite() })
    while (this.is('elif')) {
      const token = this.advance()
      branches.push({ ...location(token), condition: this.expression(), body: this.suite() })
    }
    if (this.is('else')) {
      const token = this.advance()
      branches.push({ ...location(token), body: this.suite() })
    }
    return { ...location(start), kind: 'if', branches }
  }
  private forStatement(): Stmt {
    const start = this.advance()
    const name = this.variable(this.advance())
    this.expect('in')
    const iterable = this.expression()
    return { ...location(start), kind: 'for', name, iterable, body: this.suite() }
  }

  private tupleExpression(): Expr {
    const first = this.expression()
    if (!this.take(',')) return first
    const items = [first]
    while (!this.at('newline') && !this.is(')')) {
      items.push(this.expression())
      if (!this.take(',')) break
    }
    return { ...location(first), kind: 'array', items }
  }
  private expression(minimum = 1): Expr {
    return this.nested(() => {
      let left = this.prefix()
      let comparison = false
      for (;;) {
        const token = this.current(), op = token.value as BinaryOperator
        const rank = (token.kind === 'name' || token.kind === 'op') ? precedence.get(op) : undefined
        if (rank === undefined || rank < minimum) break
        if (rank === 4 && comparison) syntaxError(token, 'Use separate comparisons rather than a chained comparison.')
        this.advance()
        const right = this.expression(rank + 1)
        left = { ...location(token), kind: 'binary', op, left, right }
        comparison = rank === 4
      }
      return left
    })
  }
  private prefix(): Expr {
    const token = this.current()
    if (this.is('not') || this.is('+') || this.is('-')) {
      this.advance()
      const op = token.value as UnaryOperator
      return { ...location(token), kind: 'unary', op, argument: this.expression(op === 'not' ? 3 : 7) }
    }
    if (this.take('await')) {
      // Legacy accepted an optional await directly before a tool call only.
      const result = this.postfix(this.primary())
      if (result.kind !== 'call') syntaxError(token, 'Only tool calls may use await.')
      return result
    }
    return this.postfix(this.primary())
  }
  private primary(): Expr {
    const token = this.advance(), span = location(token)
    if (token.kind === 'string') return { ...span, kind: 'literal', value: token.value }
    if (token.kind === 'number') {
      if (!/^\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?$/.test(token.value)) {
        syntaxError(token, 'Use decimal numbers.')
      }
      const value = Number(token.value.replace(/_/g, ''))
      if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
        syntaxError(token, 'Number is outside the supported range.')
      }
      return { ...span, kind: 'literal', value }
    }
    if (token.kind === 'name') {
      if (token.value === 'True' || token.value === 'False' || token.value === 'None') {
        return { ...span, kind: 'literal', value: token.value === 'None' ? null : token.value === 'True' }
      }
      if (RESERVED_NAMES.has(token.value)) syntaxError(token, 'Unsupported syntax: ' + token.value + '.')
      return { ...span, kind: 'variable', name: token.value }
    }
    if (token.kind === 'op') {
      if (token.value === '[') {
        const items: Expr[] = []
        if (!this.take(']')) {
          for (;;) {
            items.push(this.expression())
            if (this.take(']')) break
            this.expect(',')
            if (this.take(']')) break
          }
        }
        return { ...span, kind: 'array', items }
      }
      if (token.value === '(') {
        if (this.take(')')) return { ...span, kind: 'array', items: [] }
        const value = this.tupleExpression()
        this.expect(')')
        return value
      }
      if (token.value === '{') return this.dictionary(span)
    }
    return syntaxError(token, 'Expected an expression.')
  }

  private dictionary(span: Span): Expr & { kind: 'dict' } {
    const entries: Entry[] = []
    if (!this.take('}')) {
      for (;;) {
        const key = this.expectKind('string', 'Dictionary keys must be strings.')
        this.expect(':')
        entries.push({ ...location(key), key: key.value, value: this.expression() })
        if (this.take('}')) break
        this.expect(',')
        if (this.take('}')) break
      }
    }
    return { ...span, kind: 'dict', entries }
  }
  private postfix(initial: Expr): Expr {
    let result = initial
    let count = 0
    while (this.is('.') || this.is('[') || this.is('(')) {
      if (++count > MAX_DEPTH) syntaxError(this.current(), 'Expression is too deeply nested.')
      const start = this.advance(), span = location(start)
      if (start.value === '.') {
        const property = this.expectKind('name', 'Expected a property name.')
        if (RESERVED_NAMES.has(property.value)) syntaxError(property, 'Expected a property name.')
        const key: Expr = { ...location(property), kind: 'literal', value: property.value }
        result = { ...span, kind: 'member', object: result, key }
      } else if (start.value === '[') {
        const key = this.expression()
        this.expect(']')
        result = { ...span, kind: 'member', object: result, key }
      } else {
        result = this.call(span, result)
      }
    }
    return result
  }

  private toolPath(expression: Expr): string[] {
    const reversed: string[] = []
    let node = expression
    while (node.kind === 'member') {
      if (node.key.kind !== 'literal' || typeof node.key.value !== 'string') {
        syntaxError(node, 'Tool names must be literal names returned by discovery.')
      }
      reversed.push(node.key.value)
      node = node.object
    }
    if (node.kind !== 'variable' || node.name !== 'tools' || reversed.length === 0) {
      syntaxError(expression, 'Only tools.* functions may be called.')
    }
    return reversed.reverse()
  }
  private call(span: Span, callee: Expr): Expr {
    const path = this.toolPath(callee)
    const args: Entry[] = []
    const seen = new Set<string>()
    let options: Expr | undefined
    function add(entry: Entry, isOptions = false) {
      if (seen.has(entry.key)) syntaxError(entry, 'Duplicate argument ' + entry.key + '.')
      seen.add(entry.key)
      if (isOptions) options = entry.value
      else args.push(entry)
    }
    if (!this.take(')')) {
      for (;;) {
        if (this.take('**')) {
          const token = this.current()
          this.expect('{')
          for (const entry of this.dictionary(location(token)).entries) add(entry)
        } else {
          const key = this.expectKind('name', 'Use keyword arguments, e.g. path=".", or **{...} for non-identifier parameter names.')
          if (RESERVED_NAMES.has(key.value)) syntaxError(key, 'Invalid keyword argument name.')
          this.expect('=')
          add({ ...location(key), key: key.value, value: this.expression() }, key.value === '_options')
        }
        if (this.take(')')) break
        this.expect(',')
        if (this.take(')')) break
      }
    }
    return { ...span, kind: 'call', path, args, options }
  }
}
