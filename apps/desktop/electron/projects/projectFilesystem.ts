import { constants, type Stats } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { compareWorkspaceEntries as compareEntries, directoryPageSize as maxDirectoryEntries, type DirectoryListing, type WorkspaceEntry } from '../../src/shared/projectWorkspace.ts'

// Keep just the two latest moderate-sized paged folders, not open directory handles.
// A first page always reads live. Continuations reuse a snapshot only while metadata matches.
const cacheableDirectorySize = 8192
const recentListings = new Map<string, { info: Stats; entries: WorkspaceEntry[]; expires: number }>()
export const maxPreviewBytes = 2 * 1024 * 1024
const activeSaveStages = new Set<string>()

export function hideActiveSaveStage(stage: string) {
  activeSaveStages.add(stage)
  return () => { activeSaveStages.delete(stage) }
}

export class WorkspaceAccessError extends Error {}

export function workspaceErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof WorkspaceAccessError) return error.message
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case 'ENOENT':
    case 'ENOTDIR':
      return 'The folder or file is no longer available.'
    case 'EACCES':
    case 'EPERM':
      return 'TideCode does not have permission to open this folder or file.'
    default:
      return fallback
  }
}

function isWithin(root: string, target: string) {
  const relative = path.relative(root, target)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

function safeSegment(segment: string) {
  if (segment === '' || segment === '.' || segment === '..' || /[\\/:\0]/.test(segment)) return false
  if (process.platform !== 'win32') return true
  return !/[<>"|?*]|[ .]$/.test(segment) &&
    !Array.from(segment).some(character => character.charCodeAt(0) < 32) &&
    !/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(segment)
}

export function parseProjectReference(relativePath: unknown) {
  if (relativePath === '') return []
  if (typeof relativePath !== 'string' || relativePath.length > 4096) {
    throw new WorkspaceAccessError('Invalid workspace location.')
  }
  const parts = relativePath.split('/')
  if (!parts.every(safeSegment)) throw new WorkspaceAccessError('Invalid workspace location.')
  return parts
}

export async function canonicalProjectRoot(selectedPath: string) {
  const info = await lstat(selectedPath)
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new WorkspaceAccessError('Choose a regular folder, not a link.')
  }
  return realpath(selectedPath)
}

export async function inspectProjectTarget(root: string, parts: string[]) {
  let target = root
  let info = await lstat(root)
  if (info.isSymbolicLink() || !info.isDirectory() || path.relative(root, await realpath(root)) !== '') {
    throw new WorkspaceAccessError('This project folder is no longer available at its original location.')
  }

  for (const [index, part] of parts.entries()) {
    target = path.join(target, part)
    info = await lstat(target)
    if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()) ||
        (index < parts.length - 1 && !info.isDirectory())) {
      throw new WorkspaceAccessError('Links and special files cannot be opened in Explorer.')
    }
  }
  const resolved = await realpath(target)
  if (!isWithin(root, resolved) || path.relative(target, resolved) !== '') {
    throw new WorkspaceAccessError('Links outside the selected folder cannot be opened.')
  }
  return { target, info }
}

export function sameEntry(left: Stats, right: Stats) {
  return left.dev === right.dev && left.ino === right.ino && left.birthtimeMs === right.birthtimeMs
}

// A failed preview is not evidence of a deleted file. Only inspect metadata,
// and require the original project root to remain reachable before reporting
// any absence. Permission, link and other transient failures stay unknown.
export async function inspectProjectFiles(root: string, input: unknown) {
  if (!Array.isArray(input) || input.length > 128) throw new WorkspaceAccessError('Invalid file presence request.')
  const paths = [...new Set(input.map(relative => parseProjectReference(relative).join('/')))]
  if (paths.includes('')) throw new WorkspaceAccessError('Invalid file presence request.')
  const initial = await inspectProjectTarget(root, [])
  const present: string[] = [], missing: string[] = []
  // Bound filesystem concurrency without allocating or reading file contents.
  for (let offset = 0; offset < paths.length; offset += 8) {
    const results = await Promise.all(paths.slice(offset, offset + 8).map(async relative => {
      try {
        const { info } = await inspectProjectTarget(root, parseProjectReference(relative))
        return { relative, state: info.isFile() ? 'present' : 'missing' }
      } catch (error) {
        return { relative, state: (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? 'missing' : 'unknown' }
      }
    }))
    for (const item of results) {
      if (item.state === 'present') present.push(item.relative)
      if (item.state === 'missing') missing.push(item.relative)
    }
  }
  const verified = await inspectProjectTarget(root, [])
  if (!sameEntry(initial.info, verified.info)) throw new WorkspaceAccessError('The project folder changed.')
  return { present, missing }
}

export async function readProjectDirectory(root: string, relativePath: unknown, after?: unknown): Promise<DirectoryListing> {
  const parts = parseProjectReference(relativePath)
  const { target, info } = await inspectProjectTarget(root, parts)
  if (!info.isDirectory()) throw new WorkspaceAccessError('This location is not a folder.')

  let cursor: WorkspaceEntry | undefined
  if (after !== undefined) {
    if (!after || typeof after !== 'object' || !('name' in after) || typeof after.name !== 'string' ||
        after.name.length > 255 || !safeSegment(after.name) || !('kind' in after) ||
        (after.kind !== 'file' && after.kind !== 'directory')) throw new WorkspaceAccessError('Invalid folder page.')
    cursor = { name: after.name, kind: after.kind }
  }
  const cached = recentListings.get(target)
  if (cursor && cached && cached.expires > Date.now() && sameEntry(info, cached.info) &&
      info.mtimeMs === cached.info.mtimeMs && info.ctimeMs === cached.info.ctimeMs) {
    let lo = 0, hi = cached.entries.length
    while (lo < hi) {
      const mid = Math.floor((hi + lo) / 2)
      if (compareEntries(cached.entries[mid], cursor) <= 0) lo = mid + 1
      else hi = mid
    }
    return { entries: cached.entries.slice(lo, lo + maxDirectoryEntries), limited: lo + maxDirectoryEntries < cached.entries.length }
  }
  recentListings.delete(target)
  let entries: WorkspaceEntry[] = []
  let eligible = 0
  let cacheable = !cursor
  const directory = await opendir(target)
  for await (const entry of directory) {
    if (!safeSegment(entry.name) || entry.isSymbolicLink() || activeSaveStages.has(path.join(target, entry.name))) continue
    const kind = entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : undefined
    if (!kind) continue
    const item: WorkspaceEntry = { name: entry.name, kind }
    if (cursor && compareEntries(item, cursor) <= 0) continue
    eligible++
    entries.push(item)
    if (entries.length > cacheableDirectorySize) cacheable = false
    // Huge directories still have no user-facing ceiling: keep the next sorted page
    // in bounded memory, without opening any child or collecting the entire folder.
    if (!cacheable && entries.length >= maxDirectoryEntries * 2) {
      entries.sort(compareEntries)
      entries.length = maxDirectoryEntries
    }
  }
  const afterScan = await inspectProjectTarget(root, parts)
  if (!sameEntry(info, afterScan.info)) throw new WorkspaceAccessError('The folder changed. Retry to open its latest contents.')
  entries.sort(compareEntries)
  if (cacheable && eligible > maxDirectoryEntries && info.mtimeMs === afterScan.info.mtimeMs && info.ctimeMs === afterScan.info.ctimeMs) {
    if (recentListings.size >= 2) recentListings.delete(recentListings.keys().next().value!)
    recentListings.set(target, { info, entries, expires: Date.now() + 30_000 })
  }
  return { entries: entries.slice(0, maxDirectoryEntries), limited: eligible > maxDirectoryEntries }
}

export async function readProjectBytes(root: string, relativePath: unknown, byteLimit = maxPreviewBytes) {
  const parts = parseProjectReference(relativePath)
  const { target, info } = await inspectProjectTarget(root, parts)
  if (!info.isFile()) throw new WorkspaceAccessError('This location is not a regular file.')
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const file = await open(target, flags)
  try {
    const [opened, verified] = await Promise.all([file.stat(), inspectProjectTarget(root, parts)])
    if (!opened.isFile() || !sameEntry(info, opened) || !sameEntry(opened, verified.info)) {
      throw new WorkspaceAccessError('The file changed. Reopen it to retry.')
    }
    const oversized = () => new WorkspaceAccessError('This file exceeds the ' + byteLimit / (1024 * 1024) + ' MiB preview limit.')
    if (opened.size > byteLimit) throw oversized()
    // One extra byte detects growth while reading without ever loading the full file.
    const bytes = Buffer.alloc(Math.min(opened.size + 1, byteLimit + 1))
    let total = 0
    while (total < bytes.length) {
      const { bytesRead } = await file.read(bytes, total, bytes.length - total, total)
      if (!bytesRead) break
      total += bytesRead
    }
    if (total > byteLimit) throw oversized()
    const latest = await file.stat()
    const onDisk = await inspectProjectTarget(root, parts)
    if (total !== opened.size || latest.size !== opened.size || latest.mtimeMs !== opened.mtimeMs ||
        latest.ctimeMs !== opened.ctimeMs || !sameEntry(opened, onDisk.info) || onDisk.info.ctimeMs !== opened.ctimeMs) {
      throw new WorkspaceAccessError('The file changed. Reopen it to retry.')
    }
    return { bytes: bytes.subarray(0, total), info: latest }
  } finally {
    await file.close()
  }
}

export function decodeProjectText(contents: Buffer) {
  if (!contents.includes(0)) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(contents) } catch { /* Not UTF-8 text. */ }
  }
  throw new WorkspaceAccessError('This file is not supported as a text preview.')
}

/** The editor, Search and Replace use the same logical LF-delimited text. */
export function normalizeProjectLineEndings(text: string) {
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
}

export async function readProjectText(root: string, relativePath: unknown) {
  return decodeProjectText((await readProjectBytes(root, relativePath)).bytes)
}
