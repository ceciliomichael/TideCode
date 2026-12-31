import type { TerminalProjectUpdate, TerminalWorkspaceBridge } from '../../shared/terminalWorkspace'

type Receive = (update: TerminalProjectUpdate) => void
const routes = new Map<string, { project: string; receive: Receive }>()
let disconnect: (() => void) | undefined

// One listener crosses Electron's context bridge. Hidden shells keep parsing their
// own stream without copying every other tab's output into their callbacks.
export function listenToTerminal(bridge: TerminalWorkspaceBridge, project: string, id: string, receive: Receive) {
  const route = { project, receive }
  routes.set(id, route)
  disconnect ??= bridge.onUpdate(update => {
    const owner = routes.get(update.sessionId)
    if (owner?.project === update.projectId) owner.receive(update)
  })
  return () => {
    if (routes.get(id) !== route) return
    routes.delete(id)
    if (!routes.size) {
      disconnect?.()
      disconnect = undefined
    }
  }
}
