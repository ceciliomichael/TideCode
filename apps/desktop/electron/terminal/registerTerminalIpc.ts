import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { WorkspaceResult } from '../../src/shared/projectWorkspace'
import { terminalLimits, type TerminalSize } from '../../src/shared/terminalWorkspace'
import { inspectProjectTarget, WorkspaceAccessError, workspaceErrorMessage } from '../projects/projectFilesystem'
import { loadNativeShell, type TerminalSession } from './terminalSessions'

interface TerminalAccess {
  authorize: (event: IpcMainInvokeEvent) => unknown
  isCurrentRenderer: (owner: WebContents) => boolean
  rootFor: (id: unknown) => Promise<string>
}

interface TerminalSlot {
  session?: TerminalSession
}

interface TerminalGroup {
  requests: Map<string, TerminalSlot>
  sessions: Map<string, string>
}

interface TerminalOwner {
  projects: Map<string, TerminalGroup>
  starting?: TerminalSlot
}

const terminalId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

function dimensions(raw: unknown): TerminalSize {
  const size = raw as Partial<TerminalSize> | null
  const { columns, rows } = size ?? {}
  if (typeof columns !== 'number' || !Number.isInteger(columns) ||
      typeof rows !== 'number' || !Number.isInteger(rows)) throw new WorkspaceAccessError('Invalid terminal size.')
  return {
    columns: Math.max(terminalLimits.minColumns, Math.min(columns, terminalLimits.maxColumns)),
    rows: Math.max(terminalLimits.minRows, Math.min(rows, terminalLimits.maxRows)),
  }
}

export function registerTerminalIpc({ authorize, isCurrentRenderer, rootFor }: TerminalAccess) {
  const owners = new Map<WebContents, TerminalOwner>()
  const observed = new WeakSet<WebContents>()

  function endSlot(owner: WebContents, state: TerminalOwner, projectId: string, group: TerminalGroup, request: string) {
    const slot = group.requests.get(request)
    group.requests.delete(request)
    if (state.starting === slot) state.starting = undefined
    if (slot?.session) group.sessions.delete(slot.session.id)
    if (!group.requests.size) state.projects.delete(projectId)
    if (!state.projects.size && owners.get(owner) === state) owners.delete(owner)
    slot?.session?.close()
  }

  function endAll(owner: WebContents) {
    const state = owners.get(owner)
    if (!state) return
    for (const [projectId, group] of state.projects) {
      for (const request of group.requests.keys()) endSlot(owner, state, projectId, group, request)
    }
  }

  function observe(owner: WebContents) {
    if (observed.has(owner)) return
    observed.add(owner)
    const reset = () => endAll(owner)
    owner.once('destroyed', reset)
    owner.on('render-process-gone', reset)
    owner.on('did-navigate', reset)
  }

  function handle<T>(channel: string, fallback: string, action: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T> | T) {
    ipcMain.handle('tidecode:terminal:' + channel, async (event, ...args: unknown[]): Promise<WorkspaceResult<T>> => {
      try {
        authorize(event)
        return { ok: true, value: await action(event, ...args) }
      } catch (error) {
        return { ok: false, message: workspaceErrorMessage(error, fallback) }
      }
    })
  }

  function session(owner: WebContents, projectId: unknown, id: unknown) {
    const group = typeof projectId === 'string' ? owners.get(owner)?.projects.get(projectId) : undefined
    const request = typeof id === 'string' ? group?.sessions.get(id) : undefined
    const current = request ? group?.requests.get(request)?.session : undefined
    if (!current || current.closed) throw new WorkspaceAccessError('The terminal session has ended.')
    return current
  }

  handle('open', 'Could not start the local shell. Check that Terminal is supported in this build.', async (event, projectId, size, request) => {
    const owner = event.sender
    if (typeof request !== 'string' || !terminalId.test(request)) throw new WorkspaceAccessError('Invalid terminal request.')
    if (typeof projectId !== 'string' || !terminalId.test(projectId)) throw new WorkspaceAccessError('Choose a saved project first.')
    const geometry = dimensions(size)
    const state: TerminalOwner = owners.get(owner) ?? { projects: new Map() }
    if (state.starting) throw new WorkspaceAccessError('A terminal is still starting. Try again when it opens.')
    const group: TerminalGroup = state.projects.get(projectId) ?? { requests: new Map(), sessions: new Map() }
    if (group.requests.has(request)) throw new WorkspaceAccessError('This terminal is already starting.')
    const slot: TerminalSlot = {}
    group.requests.set(request, slot)
    state.starting = slot
    state.projects.set(projectId, group)
    owners.set(owner, state)
    observe(owner)
    try {
      const root = await rootFor(projectId)
      const launch = await loadNativeShell()
      const { target } = await inspectProjectTarget(root, [])
      authorize(event)
      if (owners.get(owner) !== state || state.projects.get(projectId) !== group || group.requests.get(request) !== slot) {
        throw new WorkspaceAccessError('The terminal was closed before it started.')
      }
      const shell = launch(target, geometry, update => {
        if (owners.get(owner) !== state || group.requests.get(request) !== slot || !isCurrentRenderer(owner)) return
        owner.mainFrame.send('tidecode:terminal:update', { ...update, projectId })
        if (update.type !== 'output') endSlot(owner, state, projectId, group, request)
      })
      slot.session = shell
      group.sessions.set(shell.id, request)
      state.starting = undefined
      return shell.id
    } catch (error) {
      if (owners.get(owner) === state && group.requests.get(request) === slot) endSlot(owner, state, projectId, group, request)
      throw error
    }
  })

  handle('ready', 'Could not display terminal output.', (event, project, id) => session(event.sender, project, id).ready())
  handle('input', 'Could not send input to the terminal.', (event, project, id, data) => {
    if (typeof data !== 'string' || !data.length || data.length > terminalLimits.maxInput) {
      throw new WorkspaceAccessError('Terminal input is too large.')
    }
    session(event.sender, project, id).input(data)
  })
  handle('resize', 'Could not resize the terminal.', (event, project, id, size) => session(event.sender, project, id).resize(dimensions(size)))
  handle('acknowledge', 'Could not receive terminal output.', (event, project, id, sequence) => {
    if (typeof sequence === 'number' && Number.isSafeInteger(sequence) && sequence > 0) session(event.sender, project, id).acknowledge(sequence)
  })
  handle('end', 'Could not close the terminal.', (event, project, id) => {
    const owner = event.sender
    const state = owners.get(owner)
    if (!state || typeof project !== 'string' || typeof id !== 'string') return
    const group = state.projects.get(project)
    if (!group) return
    const request = group.sessions.get(id) ?? id
    if (group.requests.has(request)) endSlot(owner, state, project, group, request)
  })

  return {
    dispose() {
      for (const owner of owners.keys()) endAll(owner)
    },
  }
}
