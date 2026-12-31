import { createHash } from 'node:crypto'
import type { ProjectSearchMatch, ProjectSearchOptions, ProjectSearchResults } from '../../src/shared/projectWorkspace'
import { decodeProjectText, normalizeProjectLineEndings, WorkspaceAccessError } from './projectFilesystem'
import { projectDocumentVersion } from './projectDocuments'
import { createProjectRegexScanner, type RegexScanMatch } from './projectRegexWorker'
import { maxSearchBytes, projectSearchFiles, projectSearchCandidates } from './projectSearchFiles'
import { findRipgrepCandidates, requiredSearchLiteral } from './projectRipgrep'

const maxMatches = 500
const minRememberedBytes = 8 * 1024
const maxRememberedMisses = 2048

// Only digests, never file bodies. A stricter literal query can reuse a negative only after a
// fresh guarded read proves the entire content is identical, even if file timestamps were restored.
interface LiteralMisses {
  query: string
  matchCase: boolean
  hashes: Set<string>
}

export interface ProjectSearchSnapshot {
  results: ProjectSearchResults
  versions: Map<string, string>
  regexDetails?: Map<ProjectSearchMatch, RegexScanMatch>
  misses?: LiteralMisses
}

export async function searchProject(root: string, query: unknown, raw: unknown, signal: AbortSignal, previous?: LiteralMisses, engine: 'auto' | 'guarded' = 'auto', singleFile?: string): Promise<ProjectSearchSnapshot> {
  const options = raw as Partial<ProjectSearchOptions> | undefined
  if (typeof query !== 'string' || !query.trim() || query.length > 256 || /[\r\n]/.test(query) ||
      typeof options?.matchCase !== 'boolean' || typeof options.wholeWord !== 'boolean' || typeof options.regex !== 'boolean') {
    throw new WorkspaceAccessError('Enter a single search term of up to 256 characters.')
  }
  const literal = query.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')
  const source = options.regex ? query : literal
  const boundary = '[\\p{L}\\p{M}\\p{N}_]'
  const expression = options.wholeWord ? '(?<!' + boundary + ')(?:' + source + ')(?!' + boundary + ')' : source
  const flags = options.matchCase ? 'gu' : 'giu'
  let pattern: RegExp
  try { pattern = new RegExp(expression, flags) }
  catch { throw new WorkspaceAccessError('Invalid regular expression.') }
  const nativeMatchCase = options.matchCase
  const necessary = engine === 'auto' ? requiredSearchLiteral(query, options as ProjectSearchOptions) : undefined
  let scanner: ReturnType<typeof createProjectRegexScanner> | undefined
  const matches: ProjectSearchMatch[] = []
  const versions = new Map<string, string>()
  const regexDetails = options.regex ? new Map<ProjectSearchMatch, RegexScanMatch>() : undefined
  const misses = !options.regex && !options.wholeWord && !/[\uD800-\uDFFF]/u.test(query) ? { query, matchCase: options.matchCase, hashes: new Set<string>() } : undefined
  const reuse = !options.regex && previous && (!previous.matchCase || options.matchCase) && query.includes(previous.query) ? previous.hashes : undefined
  const budget = { limited: false }

  // The guarded walker wins on tiny projects and dense queries that hit the result
  // cap immediately. Probe a few live files, then use ripgrep only for sparse work.
  // The same walker continues if native discovery is unavailable or exceeds a budget.
  async function* searchFiles() {
    if (singleFile !== undefined) { yield* projectSearchCandidates(root, [singleFile], signal, budget); return }
    const walker = projectSearchFiles(root, signal, budget)
    const visited = new Set<string>()
    let bytes = 0
    let totalBytes = 0
    let probeAt = 12
    let attempted = !necessary
    for await (const file of walker) {
      if (!attempted) {
        visited.add(file.path)
        bytes += file.read.bytes.length
        totalBytes += file.read.bytes.length
      }
      yield file
      if (attempted || !necessary || signal.aborted) continue
      if (visited.size < probeAt && bytes < 512 * 1024) continue
      if (versions.size * 4 > visited.size) {
        probeAt = visited.size * 2
        bytes = 0
        continue
      }
      attempted = true
      const candidates = await findRipgrepCandidates(root, necessary, nativeMatchCase, signal)
      if (!candidates || signal.aborted) continue
      await walker.return(undefined)
      yield* projectSearchCandidates(root, candidates.paths.filter(path => !visited.has(path)), signal, budget, Math.max(0, maxSearchBytes - totalBytes))
      return
    }
  }

  try {
    scan: for await (const { path, read, partialAllowance } of searchFiles()) {
      let hash: string | undefined
      const digest = () => hash ??= createHash('sha256').update(read.bytes).digest('base64')
      const worthRemembering = read.bytes.length >= minRememberedBytes
      const rememberMiss = () => {
        if (misses && worthRemembering && misses.hashes.size < maxRememberedMisses) misses.hashes.add(digest())
      }
      if (worthRemembering && reuse?.size && reuse.has(digest())) { rememberMiss(); continue }
      let text: string
      try { text = normalizeProjectLineEndings(decodeProjectText(read.bytes)) }
      catch { budget.limited ||= partialAllowance; continue }
      const append = (line: number, start: number, end: number, offset: number, length: number, detail?: RegexScanMatch) => {
        if (matches.length >= maxMatches) return false
        if (!versions.has(path)) versions.set(path, projectDocumentVersion(read))
        const beforeStart = Math.max(start, offset - 60)
        const matchedEnd = Math.min(offset + 256, offset + length)
        const afterEnd = Math.min(end, offset + length + 100)
        // Retained preview strings must not keep a multi-megabyte decoded
        // source alive through V8's sliced-string representation. Copy only
        // the requested code units (UTF-16 also preserves split surrogates).
        const snippet = (from: number, to: number) => {
          const value = text.slice(from, to)
          return text.length > 4096 ? Buffer.from(value, 'utf16le').toString('utf16le') : value
        }
        const item = {
          path, line, column: offset - start + 1, length,
          before: (beforeStart > start ? '.' : '') + snippet(beforeStart, offset),
          match: snippet(offset, matchedEnd),
          after: (matchedEnd < offset + length ? '.' : '') + snippet(offset + length, afterEnd) + (afterEnd < end ? '.' : ''),
        }
        matches.push(item)
        if (detail) regexDetails?.set(item, detail)
        return true
      }
      if (options.regex) {
        scanner ??= createProjectRegexScanner(expression, flags + 'd', signal)
        const found = await scanner.scan(text, maxMatches - matches.length + 1)
        for (const item of found) {
          const start = item.offset - item.column + 1
          const newline = text.indexOf('\n', start)
          const end = newline < 0 ? text.length : newline
          if (!append(item.line, start, end, item.offset, item.length, item)) {
            budget.limited = true
            break scan
          }
        }
      } else {
        // A literal cannot span lines. Find it once across the file; locate lines only for actual hits.
        let start = 0, line = 1, end = -1
        for (const match of text.matchAll(pattern)) {
          while (match.index > end) {
            if (end >= 0) { start = end + 1; line++ }
            const newline = text.indexOf('\n', start)
            end = newline < 0 ? text.length : newline
          }
          if (!append(line, start, end, match.index, match[0].length)) {
            budget.limited = true
            break scan
          }
        }
        if (!versions.has(path)) rememberMiss()
      }
    }
    return { results: { matches, limited: budget.limited }, versions, regexDetails, misses }
  } finally {
    scanner?.stop()
  }
}
