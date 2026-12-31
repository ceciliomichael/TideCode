import { opendir } from 'node:fs/promises'
import { inspectProjectTarget, maxPreviewBytes, parseProjectReference, readProjectBytes } from './projectFilesystem'

import { excludedSearchDirectory } from './searchExclusions'
export const maxSearchEntries = 12_000
export const maxSearchBytes = 64 * 1024 * 1024
const parallelReads = 8

// Fresh enumeration and the regular guarded file reader still own path containment and file identity.
// Batches overlap I/O, but reservations can never exceed the remaining budget and results stay in tree order.
export async function* projectSearchFiles(root: string, signal: AbortSignal, budget: { limited: boolean }) {
  let entries = 0
  let remaining = maxSearchBytes
  const folders: string[][] = [[]]
  const pending: string[] = []

  async function* drain() {
    while (pending.length && !signal.aborted) {
      if (!remaining) { budget.limited = true; return }
      const allowance = Math.min(maxPreviewBytes, remaining)
      const paths = pending.splice(0, Math.max(1, Math.floor(remaining / maxPreviewBytes)))
      const batch = await Promise.all(paths.map(async path => {
        try { return { path, read: await readProjectBytes(root, path, allowance) } }
        catch { return undefined }
      }))
      for (const file of batch) {
        if (signal.aborted) return
        if (!file) { budget.limited ||= allowance < maxPreviewBytes; continue }
        remaining -= file.read.bytes.length
        yield { ...file, partialAllowance: allowance < maxPreviewBytes }
      }
    }
  }

  while (folders.length && !signal.aborted) {
    const parts = folders.pop()!
    try {
      const { target } = await inspectProjectTarget(root, parts)
      const directory = await opendir(target)
      for await (const entry of directory) {
        if (signal.aborted) return
        if (++entries > maxSearchEntries) { budget.limited = true; break }
        if (entry.isSymbolicLink() || entry.name.startsWith('.tidecode-save-')) continue
        const relative = [...parts, entry.name].join('/')
        let ref: string[]
        try { ref = parseProjectReference(relative) } catch { continue }
        if (entry.isDirectory()) {
          if (!excludedSearchDirectory(entry.name)) folders.push(ref)
        } else if (entry.isFile()) {
          pending.push(relative)
          if (pending.length === parallelReads) {
            yield* drain()
            if (!remaining && pending.length) return
          }
        }
      }
    } catch (error) {
      if (!parts.length) throw error
    }
    yield* drain()
    if (entries > maxSearchEntries || (!remaining && pending.length)) return
  }
}

// Native search returns locations only. Open every candidate through the same guarded reader.
export async function* projectSearchCandidates(root: string, paths: readonly string[], signal: AbortSignal, budget: { limited: boolean }, byteBudget = maxSearchBytes) {
  let remaining = byteBudget
  for (let i = 0; i < paths.length && !signal.aborted;) {
    if (!remaining) { budget.limited = true; return }
    const allowance = Math.min(maxPreviewBytes, remaining)
    const count = Math.min(parallelReads, Math.max(1, Math.floor(remaining / maxPreviewBytes)))
    const batch = await Promise.all(paths.slice(i, i + count).map(async path => {
      try { return { path, read: await readProjectBytes(root, path, allowance) } }
      catch { return undefined }
    }))
    i += count
    for (const file of batch) {
      if (signal.aborted) return
      if (!file) { budget.limited ||= allowance < maxPreviewBytes; continue }
      remaining -= file.read.bytes.length
      yield { ...file, partialAllowance: allowance < maxPreviewBytes }
    }
  }
}
