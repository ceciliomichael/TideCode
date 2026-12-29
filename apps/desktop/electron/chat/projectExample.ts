import { opendir } from 'node:fs/promises'
import { inspectProjectTarget } from '../projects/projectFilesystem.ts'
import { projectInstructionNames } from '../../src/shared/codeModePrompt.ts'

// Only the selected root and the explicitly recognized names are inspected.
// Never include linked directories or symlinked instruction files.
export async function detectProjectInstructionFiles(root: string) {
  const selected = await inspectProjectTarget(root, [])
  const directory = await opendir(selected.target)
  const files = new Map<string, string>()
  for await (const entry of directory) {
    const candidate = projectInstructionNames.find(name => name.toLowerCase() === entry.name.toLowerCase())
    if (!candidate || !entry.isFile() || entry.isSymbolicLink() || files.has(candidate)) continue
    files.set(candidate, entry.name)
    if (files.size === projectInstructionNames.length) break
  }
  return projectInstructionNames.flatMap(name => files.has(name) ? [files.get(name)!] : [])
}
