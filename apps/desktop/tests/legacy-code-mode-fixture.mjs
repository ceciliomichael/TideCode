// These fixtures replay pre-Python JavaScript tool requests to exercise the
// unchanged isolated engine and provider history behavior. Production uses
// Python syntax, tested separately without this injection.
import { runCodeMode as run } from '../electron/ai/codeMode/loop.ts'
import { executeCodeMode } from '../electron/ai/codeMode/executor.ts'
export function runCodeMode(...args) {
  args[10]={...args[10],executeToolCode:executeCodeMode}
  return run(...args)
}

