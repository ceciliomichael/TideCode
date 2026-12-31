import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import type { IPty } from 'node-pty'
import type { TerminalSize, TerminalUpdate } from '../../src/shared/terminalWorkspace'
import { WorkspaceAccessError } from '../projects/projectFilesystem'
import { resolveNativeShells } from './nativeShell.ts'

const batchSize = 32 * 1024
const pauseAt = 128 * 1024
const resumeAt = 64 * 1024
const maximumQueued = 512 * 1024
const batchDelay = 16
const loadNativeModule = createRequire(__filename)

function windowsEnvironment() {
  // Retain the user's developer PATH and normal Windows locations, not the host app's credentials or flags.
  const keys = new Set([
    'allusersprofile', 'appdata', 'commonprogramfiles', 'commonprogramfiles(x86)', 'commonprogramw6432', 'comspec',
    'homedrive', 'homepath', 'localappdata', 'number_of_processors', 'os', 'path', 'pathext', 'processor_architecture',
    'programdata', 'programfiles', 'programfiles(x86)', 'programw6432', 'psmodulepath', 'public', 'systemdrive',
    'systemroot', 'temp', 'tmp', 'userdomain', 'username', 'userprofile', 'windir',
  ])
  const env: Record<string, string> = { TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && keys.has(key.toLowerCase())) env[key] = value
  }
  return env
}

export async function loadNativeShell() {
  if (process.platform !== 'win32') throw new WorkspaceAccessError('Local Terminal is available on Windows.')
  const shells = await resolveNativeShells()
  if (!shells.length) throw new WorkspaceAccessError('No supported local shell was found.')
  const pty = loadNativeModule('node-pty') as typeof import('node-pty')
  return (cwd: string, size: TerminalSize, send: (update: TerminalUpdate) => void) => {
    for (const shell of shells) {
      let process: IPty
      try {
        process = pty.spawn(shell.executable, shell.args, {
          cwd, cols: size.columns, rows: size.rows, name: 'xterm-256color',
          env: windowsEnvironment(), useConptyDll: true,
        })
      } catch { continue /* An unavailable native executable may have a usable fallback. */ }
      return createTerminalSession(process, size, send)
    }
    throw new WorkspaceAccessError('Could not start a local terminal shell.')
  }
}

function createTerminalSession(pty: IPty, initialSize: TerminalSize, send: (update: TerminalUpdate) => void) {
  const id = randomUUID()
  let size = initialSize
  let buffer = ''
  let closed = false
  let ready = false
  let paused = false
  let code: number | undefined
  let inFlight: number | undefined
  let sequence = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function close() {
    if (closed) return
    closed = true
    buffer = ''
    if (timer !== undefined) clearTimeout(timer)
    output.dispose()
    exit.dispose()
    if (code === undefined) {
      try { pty.kill() } catch { /* The shell may have already exited. */ }
    }
  }

  function drain() {
    timer = undefined
    if (closed || !ready || inFlight !== undefined) return
    if (buffer) {
      let end = Math.min(buffer.length, batchSize)
      const last = buffer.charCodeAt(end - 1)
      if (end < buffer.length && last >= 0xd800 && last <= 0xdbff) end--
      const data = buffer.slice(0, end)
      buffer = buffer.slice(end)
      inFlight = ++sequence
      send({ sessionId: id, type: 'output', data, sequence })
    } else if (code !== undefined) {
      const exitCode = code
      close()
      send({ sessionId: id, type: 'exit', code: exitCode })
    }
  }

  function schedule() {
    if (!closed && ready && inFlight === undefined && timer === undefined) timer = setTimeout(drain, batchDelay)
  }

  const output = pty.onData(data => {
    if (closed) return
    if (buffer.length + data.length > maximumQueued) {
      close()
      send({ sessionId: id, type: 'error', message: 'The terminal stopped because its output could not keep up.' })
      return
    }
    buffer += data
    if (!paused && buffer.length >= pauseAt) {
      paused = true
      pty.pause()
    }
    schedule()
  })
  const exit = pty.onExit(({ exitCode }) => {
    code = exitCode
    schedule()
  })

  return {
    id,
    get closed() { return closed },
    close,
    ready() {
      ready = true
      schedule()
    },
    acknowledge(ack: number) {
      if (closed || inFlight !== ack) return
      inFlight = undefined
      if (paused && code === undefined && buffer.length <= resumeAt) {
        paused = false
        pty.resume()
      }
      schedule()
    },
    input(data: string) { if (!closed && code === undefined) pty.write(data) },
    resize(next: TerminalSize) {
      if (closed || code !== undefined || (next.columns === size.columns && next.rows === size.rows)) return
      pty.resize(next.columns, next.rows)
      size = next
    },
  }
}

export type TerminalSession = ReturnType<typeof createTerminalSession>
