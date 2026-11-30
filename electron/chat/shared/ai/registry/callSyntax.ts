import type { AiToolLanguage } from '../../../../../src/lib/appSettings'

const PYTHON_KEYWORDS = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'.split(' '))

export function toolExpression(name: string, language: AiToolLanguage): string {
  if (language === 'javascript') {
    return name
  }
  let expression = 'tools'
  for (const segment of name.replace(/^tools\./u, '').split('.')) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/u.test(segment) && !PYTHON_KEYWORDS.has(segment)) {
      expression += `.${segment}`
    } else {
      expression = `getattr(${expression}, ${JSON.stringify(segment)})`
    }
  }
  return expression
}

function pythonValue(value: unknown): string {
  if (value === null) {
    return 'None'
  }
  if (typeof value === 'boolean') {
    return value ? 'True' : 'False'
  }
  if (Array.isArray(value)) {
    return `[${value.map(pythonValue).join(', ')}]`
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}: ${pythonValue(item)}`).join(', ')}}`
  }
  return JSON.stringify(value)
}

export function formatToolCall(name: string, input: unknown, language: AiToolLanguage): string {
  const argumentsText = language === 'python' ? pythonValue(input) : JSON.stringify(input)
  return `${toolExpression(name, language)}(${argumentsText})`
}
