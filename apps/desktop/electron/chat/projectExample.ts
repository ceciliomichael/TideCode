import { opendir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { inspectProjectTarget } from '../projects/projectFilesystem.ts'
import { codeModeExample, createCodeModeExample, projectInstructionNames, type CodeModeExample } from '../../src/shared/codeModePrompt.ts'

// Only the selected root and the explicitly recognized names are inspected.
// The primer asks the model to use guarded Read, never silently includes content.
export async function detectProjectExample(root: string): Promise<CodeModeExample> {
  try {
    const selected = await inspectProjectTarget(root, [])
    const directory = await opendir(selected.target)
    const files = new Map<string, string>()
    for await (const entry of directory) {
      const candidate = projectInstructionNames.find(name => name.toLowerCase() === entry.name.toLowerCase())
      if (!candidate || !entry.isFile() || entry.isSymbolicLink() || files.has(candidate)) continue
      try {
        const checked = await inspectProjectTarget(root, [entry.name])
        if (checked.info.isFile() && path.relative(checked.target, await realpath(checked.target)) === '') files.set(candidate, entry.name)
      } catch { /* Missing, unavailable or linked candidates are not advertised. */ }
      if (files.size === projectInstructionNames.length) break
    }
    return createCodeModeExample(projectInstructionNames.flatMap(name => files.has(name) ? [files.get(name)!] : []))
  } catch { return codeModeExample }
}
