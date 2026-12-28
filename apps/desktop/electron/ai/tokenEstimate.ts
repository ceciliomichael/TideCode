import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'

const requireHere = createRequire(typeof __filename === 'string' ? __filename : import.meta.url)
const idleMilliseconds = 5_000
type Pending = { resolve: (count: number) => void; reject: (error: Error) => void }
type Session = { worker: Worker; pending: Map<number, Pending>; idle?: ReturnType<typeof setTimeout> }
let session: Session | undefined
let serial = 0

// The vocabulary and its parsed lookup tables are large. Keep a single local
// tokenizer worker for all active AI requests, and release it when work stops.
// No provider or renderer data leaves this process.
function start(): Session {
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads')
    const { countTokens } = require(workerData)
    const options = { disallowedSpecial: new Set() }
    parentPort.on('message', ({ id, text }) => {
      try { parentPort.postMessage({ id, count: countTokens(text, options) }) }
      catch { parentPort.postMessage({ id, failed: true }) }
    })
  `, { eval: true, execArgv: [], workerData: requireHere.resolve('gpt-tokenizer/encoding/o200k_base') })
  const current: Session = { worker, pending: new Map() }
  const fail = () => {
    clearTimeout(current.idle)
    if (session === current) session = undefined
    for (const job of current.pending.values()) job.reject(new Error('Local token estimation failed.'))
    current.pending.clear()
  }
  worker.on('error', fail)
  worker.on('exit', fail)
  worker.on('message', (message: { id: number; count?: number; failed?: boolean }) => {
    const job = current.pending.get(message.id)
    if (!job) return
    current.pending.delete(message.id)
    if (message.failed || typeof message.count !== 'number') job.reject(new Error('Local token estimation failed.'))
    else job.resolve(message.count)
    if (!current.pending.size) {
      worker.unref()
      current.idle = setTimeout(() => {
        if (session === current) session = undefined
        void worker.terminate()
      }, idleMilliseconds)
      current.idle.unref()
    }
  })
  return current
}

export function estimateTokens(text: string, custom: boolean): Promise<number> {
  if (custom) return Promise.resolve(Buffer.byteLength(text))
  const current = session ??= start()
  clearTimeout(current.idle)
  current.worker.ref()
  return new Promise((resolve, reject) => {
    const id = ++serial
    current.pending.set(id, { resolve, reject })
    try { current.worker.postMessage({ id, text }) }
    catch {
      current.pending.delete(id)
      reject(new Error('Local token estimation failed.'))
      if (!current.pending.size) { session = undefined; void current.worker.terminate() }
    }
  })
}
