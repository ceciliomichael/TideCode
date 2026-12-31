import { spawn } from 'node:child_process'
import { inspectProjectTarget, maxPreviewBytes, parseProjectReference } from './projectFilesystem'
import { maxSearchBytes, maxSearchEntries } from './projectSearchFiles'
import { excludedSearchDirectories, excludedSearchDirectory } from './searchExclusions'
import type { ProjectSearchOptions } from '../../src/shared/projectWorkspace'

const maxOutputBytes = 4 * 1024 * 1024
const nativeDeadlineMs = 3000
let executable: Promise<string | undefined> | undefined

function ripgrepExecutable() {
  // Keep the executable outside ASAR. Loading lazily means a missing optional platform
  // package cannot prevent the desktop from booting or from using guarded Search.
  return executable ??= import('@vscode/ripgrep').then(({ rgPath }) =>
    rgPath.replace(/\.asar([\\/])/, '.asar.unpacked$1'), () => undefined)
}

// Only accelerate regexes with a provably necessary literal prefix. The JS scanner
// remains authoritative for all regex grammar, boundaries and replacement captures.
export function requiredSearchLiteral(query: string, options: ProjectSearchOptions): string | undefined {
  let literal = query
  if (options.regex) {
    if (query.includes('|')) return undefined
    const prefix = /^(?:\^|\\[bB])*(?:\.\*\??)?([A-Za-z0-9_ -]+)/.exec(query)
    if (!prefix) return undefined
    literal = prefix[1]
    if (/^[?*{]/.test(query.slice(prefix[0].length))) literal = literal.slice(0, -1)
  }
  // Rust and JS Unicode tables can differ for non-ASCII case folding. Keep those
  // queries on the precise existing scanner. Valid UTF-8 exact literals are safe.
  if (!literal || literal.includes('\0') || /[\uD800-\uDFFF]/u.test(literal) ||
      (!options.matchCase && Array.from(literal).some(character => character.charCodeAt(0) > 127))) return undefined
  return literal
}

export interface RipgrepCandidates { paths: string[] }

export async function findRipgrepCandidates(root: string, literal: string, matchCase: boolean, signal: AbortSignal): Promise<RipgrepCandidates | undefined> {
  if (signal.aborted) return { paths: [] }
  const command = await ripgrepExecutable()
  if (!command) return undefined
  // The canonical root must still be valid immediately before starting the native scan.
  await inspectProjectTarget(root, [])
  if (signal.aborted) return { paths: [] }
  const args = ['--no-config', '--hidden', '--no-ignore', '--no-follow', '--text', '--encoding', 'none',
    '--files-with-matches', '--null', '--stats', '--fixed-strings', '--max-filesize', String(maxPreviewBytes),
    matchCase ? '--case-sensitive' : '--ignore-case', '--glob', '!**/.tidecode-save-*']
  for (const name of excludedSearchDirectories) args.push('--iglob', '!**/' + name + '/**')
  args.push('-e', literal, '--', '.')
  return new Promise(resolve => {
    let child: ReturnType<typeof spawn>
    try { child = spawn(command, args, { cwd: root, windowsHide: true, shell: false,
      stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C', LANG: 'C' } }) }
    catch { resolve(undefined); return }
    let finished = false
    let bytes = 0
    const chunks: Buffer[] = []
    const done = (value?: RipgrepCandidates) => {
      if (finished) return
      finished = true
      clearTimeout(deadline)
      signal.removeEventListener('abort', abort)
      resolve(value)
    }
    const stop = () => { try { child.kill() } catch { /* Child may already have exited. */ } }
    const abort = () => { stop(); done({ paths: [] }) }
    const deadline = setTimeout(() => { stop(); done(undefined) }, nativeDeadlineMs)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) { abort(); return }
    child.stdout?.on('data', (chunk: Buffer) => {
      if (finished) return
      bytes += chunk.length
      if (bytes > maxOutputBytes) { stop(); done(undefined); return }
      chunks.push(chunk)
    })
    child.stdout?.on('error', () => { stop(); done(undefined) })
    child.on('error', () => done(undefined))
    child.on('close', code => {
      if (finished) return
      if (code !== 0 && code !== 1) { done(undefined); return }
      try {
        const output = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
        const parts = output.split('\0')
        // --stats makes ripgrep scan full files even with --files-with-matches. If
        // the workspace exceeds the previous search budgets, use the bounded walker
        // instead of silently presenting a different, incomplete Replace All scope.
        const stats = parts.pop() ?? ''
        const searched = /(?:^|\n)(\d+) files searched\r?\n/.exec(stats)
        const scanned = /(?:^|\n)(\d+) bytes searched\r?\n/.exec(stats)
        if (!searched || !scanned || Number(searched[1]) > maxSearchEntries || Number(scanned[1]) > maxSearchBytes) { done(undefined); return }
        const paths = new Set<string>()
        for (let path of parts) {
          if (process.platform === 'win32') path = path.replace(/\\/g, '/')
          if (path.startsWith('./')) path = path.slice(2)
          let segments: string[]
          try { segments = parseProjectReference(path) } catch { continue }
          if (!segments.length || segments.some((part, index) => part.startsWith('.tidecode-save-') ||
            (index < segments.length - 1 && excludedSearchDirectory(part)))) continue
          paths.add(path)
        }
        done({ paths: [...paths].sort() })
      } catch { done(undefined) }
    })
  })
}
