import { opendir } from 'node:fs/promises'
import { inspectProjectTarget, parseProjectReference, WorkspaceAccessError } from './projectFilesystem'
import { excludedSearchDirectory } from './searchExclusions'
import type { ProjectMentionEntry } from '../../src/shared/projectWorkspace'

const rowLimit = 8
const maxEntries = 12_000
const maxChars = 512_000

function best(entries: ProjectMentionEntry[], query: string) {
  const rows: { entry: ProjectMentionEntry; score: number }[] = []
  for (const entry of entries) {
    const { path } = entry
    const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase(), lower = path.toLowerCase()
    const score = name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : lower.includes(query) ? 3 : -1
    if (score < 0) continue
    const index = rows.findIndex(row => score < row.score || (row.score === score &&
      (path.length < row.entry.path.length || (path.length === row.entry.path.length && path < row.entry.path))))
    if (index >= 0) rows.splice(index, 0, { entry, score })
    else if (rows.length < rowLimit) rows.push({ entry, score })
    if (rows.length > rowLimit) rows.pop()
  }
  return rows.map(row => row.entry)
}

/** No startup scan, watchers, file reads, or lifetime project index. One short-lived,
 * size-bounded name snapshot serves consecutive queries in the same picker. */
export function createMentionFileFinder() {
  let cache: { root: string; scope: string; files: ProjectMentionEntry[]; limited: boolean; until: number } | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  return async function find(root: string, raw: unknown, signal: AbortSignal) {
    if (typeof raw !== 'string' || raw.length > 256 || /[\0\r\n]/.test(raw)) throw new WorkspaceAccessError('Invalid file query.')
    const value = raw.replace(/\\/g, '/')
    if (value.startsWith('/')) throw new WorkspaceAccessError('Use a project-relative path.')
    const slash = value.lastIndexOf('/'), scope = slash < 0 ? '' : value.slice(0, slash), query = value.slice(slash + 1).toLowerCase()
    const base = parseProjectReference(scope)
    if (base.some(excludedSearchDirectory) || signal.aborted) return { entries: [], limited: false }
    if (cache && cache.root === root && cache.scope === scope && cache.until > Date.now())
      return { entries: best(cache.files, query), limited: cache.limited }
    clearTimeout(expiry); cache = undefined
    const queue = [base], files: ProjectMentionEntry[] = []
    let chars = 0, entries = 0, limited = false
    const deadline = performance.now() + 1500
    outer: for (let i = 0; i < queue.length && !signal.aborted; i++) {
      if (performance.now() > deadline) { limited = true; break }
      const parts = queue[i]
      try {
        const { target, info } = await inspectProjectTarget(root, parts)
        if (!info.isDirectory()) continue
        const dir = await opendir(target)
        for await (const item of dir) {
          if (signal.aborted) break outer
          if (++entries > maxEntries || performance.now() > deadline) { limited = true; break outer }
          if (item.isSymbolicLink() || item.name.startsWith('.tidecode-save-')) continue
          const path = [...parts, item.name].join('/')
          let safe: string[]
          try { safe = parseProjectReference(path) } catch { continue }
          if (item.isDirectory()) {
            if (excludedSearchDirectory(item.name)) continue
            queue.push(safe)
            files.push({ path, kind: 'directory' })
          } else if (item.isFile()) files.push({ path, kind: 'file' })
          else continue
          chars += path.length
          if (!query && files.length === rowLimit) return { entries: best(files, query), limited: false }
          if (chars >= maxChars) { limited = true; break outer }
        }
      } catch (error) {
        if (!parts.length) throw error
        // Missing partial directory, unreachable child or junction.
      }
    }
    if (signal.aborted) return { entries: [], limited: false }
    cache = { root, scope, files, limited, until: Date.now() + 5_000 }
    clearTimeout(expiry)
    expiry = setTimeout(() => { cache = undefined }, 5_000)
    expiry.unref()
    return { entries: best(files, query), limited }
  }
}
