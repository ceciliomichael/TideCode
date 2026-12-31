import { workspaceContracts, terminalContracts, skillContracts } from '../../../src/shared/builtinFunctions.ts'
import { compilePythonToolCode as compile } from './syntax/compile.ts'

// TideCode retains its own built-in catalog and exact MCP namespace policy.
// The source-owned TideBridge parser compiles the same restricted Python syntax;
// only the generated JavaScript runs in the isolated QuickJS guest.
const knownFunctions = new Set<string>([
  'discover',
  'describe',
  ...workspaceContracts.map(contract => contract.name),
  ...terminalContracts.map(contract => contract.name),
  ...skillContracts.map(contract => contract.name),
])

export function compilePythonToolCode(source: string): string {
  return compile(source, {
    isTool: path =>
      (path.length === 1 && knownFunctions.has(path[0])) ||
      (path.length === 3 && path[0] === 'mcp'),
  })
}
