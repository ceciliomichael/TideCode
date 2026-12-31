import { type Span, MAX_DEPTH, syntaxError } from './tokens.ts'
import { parsePythonToolCode } from './pythonParser.ts'
import type { BinaryOperator, Expr, Stmt } from './ir.ts'

export interface CompilePythonOptions {
  /** Optional exact registry validation. When unset, allow simple literal names
   * and the explicit three-part MCP namespace, never prototype methods. */
  isTool?: (path: readonly string[]) => boolean
}

const safeSingleName = /^[A-Za-z_][A-Za-z_0-9]*$/
const forbiddenRootNames = new Set(['constructor', 'prototype', '__proto__', 'toJSON', 'then',
  'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
  'toString', 'valueOf', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__'])
const defaultIsTool = (path: readonly string[]) =>
  (path.length === 1 && safeSingleName.test(path[0])) ||
  (path.length === 3 && path[0] === 'mcp' && path[1].length > 0 && path[2].length > 0)
const quote = (string: string) => JSON.stringify(string)
const binary: Record<BinaryOperator, string> = {
  '+': '+', '-': '-', '*': '*', '/': '/', '%': '%', '==': '===', '!=': '!==',
  '<': '<', '>': '>', '<=': '<=', '>=': '>=', and: '&&', or: '||',
}

/** Compile the fully parsed restricted Python AST to trusted JavaScript syntax.
 * The returned program is intended for an isolated QuickJS guest, not Node eval.
 * No original source fragments are pasted into the generated program. */
export function compilePythonToolCode(source: string, options: CompilePythonOptions = {}): string {
  const program = parsePythonToolCode(source)
  return compileProgram(program, options)
}

function compileProgram(program: readonly Stmt[], options: CompilePythonOptions = {}): string {
  const locals = new Set<string>()
  const isTool = options.isTool ?? defaultIsTool
  function safeDepth(node: Span, depth: number) {
    if (depth > MAX_DEPTH) syntaxError(node, 'Expression is too deeply nested.')
  }
  function expression(expr: Expr, depth: number): string {
    safeDepth(expr, depth)
    const render = (child: Expr) => expression(child, depth + 1)
    switch (expr.kind) {
      case 'literal': return JSON.stringify(expr.value)
      case 'variable':
        if (expr.name === 'tools') syntaxError(expr, 'The tools object may only be used in literal tool calls.')
        return '$py_' + expr.name
      case 'array': return '[' + expr.items.map(render).join(',') + ']'
      case 'dict':
        return '{' + expr.entries.map(entry => '[' + quote(entry.key) + ']:' + render(entry.value)).join(',') + '}'
      case 'member': return '(' + render(expr.object) + ')[' + render(expr.key) + ']'
      case 'unary': return '(' + (expr.op === 'not' ? '!' : expr.op) + render(expr.argument) + ')'
      case 'binary': return '(' + render(expr.left) + binary[expr.op] + render(expr.right) + ')'
      case 'call': {
        // Disallow reaching any inherited function through the top-level tools object
        // even if the supplied registry check is permissive.
        if (!defaultIsTool(expr.path) || forbiddenRootNames.has(expr.path[0]) || !isTool(expr.path)) {
          syntaxError(expr, 'Use an exact registered tool function name.')
        }
        const args = '{' + expr.args.map(entry => '[' + quote(entry.key) + ']:' + render(entry.value)).join(',') + '}'
        const access = 'tools' + expr.path.map(part => '[' + quote(part) + ']').join('')
        return '(await ' + access + '(' + args + (expr.options === undefined ? '' : ',' + render(expr.options)) + '))'
      }
    }
  }
  function statements(body: readonly Stmt[], depth = 0): string {
    return body.map(stmt => {
      safeDepth(stmt, depth)
      const render = (expr: Expr) => expression(expr, depth + 1)
      const nested = (children: readonly Stmt[]) => statements(children, depth + 1)
      switch (stmt.kind) {
        case 'return': return stmt.value === undefined ? 'return;' : 'return ' + render(stmt.value) + ';'
        case 'assign': {
          const name = '$py_' + stmt.name
          locals.add(name)
          return name + '=' + render(stmt.value) + ';'
        }
        case 'expression': return render(stmt.value) + ';'
        case 'pass': return ';'
        case 'if':
          return stmt.branches.map((branch, index) => {
            const block = '{' + nested(branch.body) + '}'
            return branch.condition !== undefined
              ? (index === 0 ? 'if' : 'else if') + '(' + render(branch.condition) + ')' + block
              : 'else' + block
          }).join('')
        case 'for': {
          const name = '$py_' + stmt.name
          locals.add(name)
          return 'for(' + name + ' of ' + render(stmt.iterable) + '){' + nested(stmt.body) + '}'
        }
      }
    }).join('\n')
  }
  const body = statements(program)
  if (!body.trim()) syntaxError({ line: 1, column: 1 }, 'Provide Python tool code.')
  return (locals.size ? 'let ' + [...locals].join(',') + ';\n' : '') + body
}
