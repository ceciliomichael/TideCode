import { Worker } from 'node:worker_threads'
import { WorkspaceAccessError } from './projectFilesystem'

export class ProjectRegexScanError extends WorkspaceAccessError {}

export interface RegexScanMatch {
  line: number
  column: number
  length: number
  offset: number
  captures: ([number, number] | undefined)[]
  groups?: Record<string, [number, number] | undefined>
}

// Fixed worker program; user patterns are passed only as data to RegExp.
const script = String.raw`
const { parentPort, workerData } = require('node:worker_threads')
const expression = new RegExp(workerData.source, workerData.flags)
parentPort.on('message', ({text, limit}) => {
  const results = []
  for (let offset = 0, line = 1; offset <= text.length; line++) {
    const newline = text.indexOf('\n', offset)
    const end = newline < 0 ? text.length : newline
    const value = text.slice(offset, end)
    expression.lastIndex = 0
    for (const match of value.matchAll(expression)) {
      const absolute = range => range ? [offset + range[0], offset + range[1]] : undefined
      results.push({
        line, column: match.index + 1, length: match[0].length, offset: offset + match.index,
        captures: match.indices.slice(1).map(absolute),
        groups: match.indices.groups && Object.fromEntries(Object.entries(match.indices.groups)
          .map(([key, value]) => [key, absolute(value)])),
      })
      if (results.length >= limit) { parentPort.postMessage(results); return }
    }
    offset = end + 1
  }
  parentPort.postMessage(results)
})
`

export function createProjectRegexScanner(source: string, flags: string, signal: AbortSignal) {
  const worker = new Worker(script, {
    eval: true, workerData: { source, flags },
    resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 },
  })
  let failed = false
  let rejectPending: (() => void) | undefined
  const stop = () => { void worker.terminate().catch(() => undefined) }
  worker.on('error', () => {
    failed = true
    rejectPending?.()
  })

  async function scan(text: string, limit: number): Promise<RegexScanMatch[]> {
    if (signal.aborted) throw new ProjectRegexScanError('Search canceled.')
    if (failed) throw new ProjectRegexScanError('Regex search is unavailable.')
    return new Promise<RegexScanMatch[]>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout)
        rejectPending = undefined
        signal.removeEventListener('abort', abort)
        worker.off('message', receive)
      }
      const abort = () => { cleanup(); stop(); reject(new ProjectRegexScanError('Search canceled.')) }
      const receive = (matches: RegexScanMatch[]) => { cleanup(); resolve(matches) }
      const timeout = setTimeout(() => {
        cleanup()
        stop()
        reject(new ProjectRegexScanError('This regular expression took too long. Try a simpler pattern.'))
      }, 1000)
      rejectPending = () => { cleanup(); reject(new ProjectRegexScanError('Regex search stopped before it could finish.')) }
      signal.addEventListener('abort', abort, { once: true })
      worker.once('message', receive)
      try { worker.postMessage({ text, limit }) } catch { cleanup(); reject(new ProjectRegexScanError('Regex search stopped before it could finish.')) }
    })
  }
  return { scan, stop }
}