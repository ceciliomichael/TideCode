export type NotificationSeverity = 'info' | 'success' | 'warning' | 'error'
export type NotificationSource = 'Source Control' | 'Files' | 'Terminal' | 'Chat' | 'AI'
export interface NotificationInput {
  source: NotificationSource
  severity: NotificationSeverity
  message: string
  context?: string
  scope?: string
}
export interface WorkspaceNotification extends NotificationInput {
  id: number
  at: number
  count: number
  unread: boolean
}

const maxMessageLength = 1200
const duplicateWindow = 5_000

// One lightweight, bounded renderer-session feed. No provider payloads,
// persistence, per-entry timers, or subscription to intermediate stream events.
export function createNotificationStore(now = Date.now, capacity = 100) {
  let entries: readonly WorkspaceNotification[] = []
  let nextId = 0
  const listeners = new Set<() => void>()
  const update = (next: readonly WorkspaceNotification[]) => {
    if (next === entries) return
    entries = next
    for (const listener of listeners) listener()
  }
  return {
    getSnapshot: () => entries,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    publish(input: NotificationInput) {
      const message = input.message.trim().slice(0, maxMessageLength)
      if (!message) return
      const context = input.context?.trim().slice(0, 240) || undefined
      const at = now()
      const repeated = entries.find(entry => entry.source === input.source && entry.severity === input.severity &&
        entry.message === message && entry.context === context && entry.scope === input.scope && at - entry.at <= duplicateWindow)
      const entry: WorkspaceNotification = {
        ...input, message, context, at, unread: true,
        id: repeated?.id ?? ++nextId, count: (repeated?.count ?? 0) + 1,
      }
      update([entry, ...entries.filter(item => item.id !== repeated?.id)].slice(0, capacity))
    },
    markRead() {
      if (entries.some(entry => entry.unread)) update(entries.map(entry => entry.unread ? { ...entry, unread: false } : entry))
    },
    dismiss(id: number) {
      if (entries.some(entry => entry.id === id)) update(entries.filter(entry => entry.id !== id))
    },
    clear() {
      if (entries.length) update([])
    },
  }
}

export const workspaceNotifications = createNotificationStore()
