import { parse } from 'acorn'

export async function compileJavaScriptProgram(isolate, context, message) {
  const tree = parse(message.source, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true,
    locations: true,
  })
  const imports = []
  const body = []
  let position = 0
  for (const statement of tree.body) {
    if (statement.type !== 'ImportDeclaration') {
      continue
    }
    if (statement.source.value !== 'tools') {
      const error = new SyntaxError('Only the built-in "tools" module can be imported. Host modules, packages, paths and URLs are unavailable in exec.')
      error.executionLocation = { line: statement.loc.start.line, column: statement.loc.start.column + 1 }
      throw error
    }
    body.push(message.source.slice(position, statement.start))
    const declaration = message.source.slice(statement.start, statement.end)
    // Blank only the import declaration. Preserve every source newline and
    // every authored string so wrapper diagnostics keep their original lines.
    body.push(declaration.replace(/[^\r\n\u2028\u2029]/g, ' '))
    imports.push(declaration)
    position = statement.end
  }
  body.push(message.source.slice(position))

  const roots = [...new Set(message.paths.map((path) => path.split('.')[0]))]
  const exports = ['export default globalThis.tools;']
  for (const [index, name] of roots.entries()) {
    if (name === 'default') {
      continue
    }
    exports.push(`const value${index} = globalThis.tools[${JSON.stringify(name)}]; export { value${index} as ${JSON.stringify(name)} };`)
  }
  const toolsModule = await isolate.compileModule(exports.join('\n'), { filename: 'tidecode-tools.js' })
  // Static imports live at module scope; the user's remaining statements live
  // in an async function, retaining exec's top-level return/await convention.
  const programModule = await isolate.compileModule(
    `export default (async function() {\n'use strict';\n${body.join('')}\n});\n${imports.join('\n')}`,
    { filename: 'tidecode-exec.js', lineOffset: -2 },
  )
  await programModule.instantiate(context, (specifier) => {
    if (specifier !== 'tools') {
      throw new Error('Only the built-in "tools" module is available.')
    }
    return toolsModule
  })
  await programModule.evaluate({ timeout: message.limits.timeoutMs })
  return programModule.namespace.get('default', { reference: true })
}
