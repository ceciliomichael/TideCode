import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

export interface OpenFileProbe {
  projectId: string
  path: string
  key: string
  /** Historical and proposed diffs may deliberately be opened without a file. */
  retainUntilPresent?: boolean
}

/** Reconcile only positively confirmed absence, after a second metadata check.
 * Watcher events are hints (including unnamed changes), not proof of deletion.
 * No contents are read, and a view/tab switch cannot apply a stale result. */
export function useOpenFileReconciliation(
  projectId: string | null,
  entries: OpenFileProbe[],
  suspended: (id: string) => boolean,
  close: (id: string, entries: OpenFileProbe[]) => void,
) {
  const latest = useRef({ entries, suspended, close })
  const observed = useRef(new Set<string>())
  const pending = useRef(new Map<string, { timer?: number }>())
  useLayoutEffect(() => {
    latest.current = { entries, suspended, close }
    const active = new Set(entries.map(entry => entry.key))
    for (const key of observed.current) if (!active.has(key)) observed.current.delete(key)
  }, [entries, suspended, close])

  const check = useCallback((id: string) => {
    const bridge = window.tidecodeProjects
    if (!bridge?.inspectFiles) return
    const inspectFiles = bridge.inspectFiles
    const previous = pending.current.get(id)
    if (previous?.timer !== undefined) window.clearTimeout(previous.timer)
    const ticket: { timer?: number } = {}
    pending.current.set(id, ticket)
    const current = () => pending.current.get(id) === ticket && !latest.current.suspended(id)
    const wait = (delay: number) => new Promise<void>(resolve => { window.setTimeout(resolve, delay) })
    async function probe(paths: string[]) {
      const present = new Set<string>(), missing = new Set<string>()
      for (let offset = 0; offset < paths.length; offset += 128) {
        if (!current()) return
        const result = await inspectFiles(id, paths.slice(offset, offset + 128)).catch(() => undefined)
        if (!result?.ok || !current()) return
        result.value.present.forEach(path => present.add(path))
        result.value.missing.forEach(path => missing.add(path))
      }
      return { present, missing }
    }
    async function run() {
      ticket.timer = undefined
      if (!current()) return
      const candidates = latest.current.entries.filter(entry => entry.projectId === id)
      const result = await probe([...new Set(candidates.map(entry => entry.path))])
      if (!result || !current()) return
      for (const entry of candidates) if (result.present.has(entry.path) && entry.retainUntilPresent) observed.current.add(entry.key)
      const absent = candidates.filter(entry => result.missing.has(entry.path) &&
        (!entry.retainUntilPresent || observed.current.has(entry.key)))
      if (!absent.length) return
      // Atomic-save and branch operations can temporarily remove a target.
      await wait(180)
      if (!current()) return
      const confirmed = await probe([...new Set(absent.map(entry => entry.path))])
      if (!confirmed || !current()) return
      const active = new Set(latest.current.entries.map(entry => entry.key))
      const missing = absent.filter(entry => active.has(entry.key) && confirmed.missing.has(entry.path))
      if (missing.length) latest.current.close(id, missing)
    }
    ticket.timer = window.setTimeout(() => {
      void run().finally(() => { if (pending.current.get(id) === ticket) pending.current.delete(id) })
    }, 60)
  }, [])

  // Probe newly opened/restored tabs and the selected project. Do not rescan
  // on every render; only identities/paths, explicit mutations or watcher hints.
  const identity = JSON.stringify(entries.filter(entry => entry.projectId === projectId))
  useEffect(() => {
    if (projectId) check(projectId)
  }, [projectId, identity, check])
  useEffect(() => {
    const onFocus = () => {
      for (const id of new Set(latest.current.entries.map(entry => entry.projectId))) check(id)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      for (const ticket of pending.current.values()) if (ticket.timer !== undefined) window.clearTimeout(ticket.timer)
      pending.current.clear()
    }
  }, [check])
  return check
}
