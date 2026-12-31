import type { Span } from './tokens.ts'

export type Literal = string | number | boolean | null
export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '>' | '<=' | '>=' | 'and' | 'or'
export type UnaryOperator = '+' | '-' | 'not'
export interface Entry extends Span { key: string; value: Expr }
export type Expr =
  | (Span & { kind: 'literal'; value: Literal })
  | (Span & { kind: 'variable'; name: string })
  | (Span & { kind: 'array'; items: Expr[] })
  | (Span & { kind: 'dict'; entries: Entry[] })
  | (Span & { kind: 'member'; object: Expr; key: Expr })
  | (Span & { kind: 'call'; path: string[]; args: Entry[]; options?: Expr })
  | (Span & { kind: 'binary'; op: BinaryOperator; left: Expr; right: Expr })
  | (Span & { kind: 'unary'; op: UnaryOperator; argument: Expr })
export interface Branch extends Span { condition?: Expr; body: Stmt[] }
export type Stmt =
  | (Span & { kind: 'return'; value?: Expr })
  | (Span & { kind: 'assign'; name: string; value: Expr })
  | (Span & { kind: 'expression'; value: Expr })
  | (Span & { kind: 'pass' })
  | (Span & { kind: 'if'; branches: Branch[] })
  | (Span & { kind: 'for'; name: string; iterable: Expr; body: Stmt[] })
