import { watch, type FSWatcher, type Stats } from 'node:fs'
import type { ProjectChange } from '../../src/shared/projectWorkspace'
import { inspectProjectTarget, parseProjectReference, sameEntry, WorkspaceAccessError } from './projectFilesystem'

import { maxWorkspaceWatchers as maxWatchers } from '../../src/shared/workspaceState.ts'
const maxNames = 32
const batchDelay = 85

export function watchReferences(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > maxWatchers || !value.includes('')) {
    throw new WorkspaceAccessError('Too many folders are open for live updates.')
  }
  return [...new Set(value.map(relative => parseProjectReference(relative).join('/')))]
}

export function createProjectWatch(root: string, publish: (changes: ProjectChange[], unavailable: string[]) => void) {
  const open = new Map<string, FSWatcher>()
  const events = new Map<string, Set<string> | null>()
  const unavailable = new Set<string>()
  const identities = new Map<string, Stats>()
  const verifyOnFlush = new Set<string>()
  let desired = new Set<string>()
  const suspended = new Set<string>()
  const excluded = (reference: string) => [...suspended].some(branch =>
    reference.toLowerCase() === branch || reference.toLowerCase().startsWith(branch + '/'))
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function flush() {
    timer = undefined
    const batch = new Map(events)
    const checks = [...verifyOnFlush]
    events.clear()
    verifyOnFlush.clear()
    await Promise.all(checks.map(async relative => {
      const watcher = open.get(relative)
      const identity = identities.get(relative)
      if (!watcher || !identity) return
      try {
        const current = await inspectProjectTarget(root, parseProjectReference(relative))
        if (sameEntry(identity, current.info)) return
      } catch { /* If it disappeared, a parent event or Retry can attach a fresh watcher. */ }
      if (open.get(relative) !== watcher) return
      close(relative)
      unavailable.add(relative)
      batch.set(relative, null)
    }))
    const changes = [...batch.entries()].filter(([relative]) => desired.has(relative))
      .map(([directory, names]) => ({ directory, names: names && [...names] }))
    const errors = [...unavailable].filter(relative => desired.has(relative))
    if (changes.length || errors.length) publish(changes, errors)
    let retry = false
    for (const relative of errors) {
      if (!relative) continue
      const parts = relative.split('/')
      const name = parts.pop()!
      if (changes.some(change => change.directory === parts.join('/') && (!change.names || change.names.includes(name)))) {
        unavailable.delete(relative)
        retry = true
      }
    }
    if (retry) void update([...desired])
  }

  function schedule() {
    if (!timer) timer = setTimeout(() => { void flush() }, batchDelay)
  }

  function changed(relative: string, name: string | null) {
    const names = events.get(relative)
    if (!name || name.includes('/') || name.includes('\\') || (names && names.size >= maxNames)) {
      events.set(relative, null)
    } else if (names !== null) {
      const values = names ?? new Set<string>()
      values.add(name)
      events.set(relative, values)
    }
    schedule()
  }

  function close(relative: string) {
    const watcher = open.get(relative)
    open.delete(relative)
    identities.delete(relative)
    verifyOnFlush.delete(relative)
    watcher?.close()
  }

  async function update(references: string[]) {
    const current = ++revision
    desired = new Set(references)
    for (const relative of open.keys()) if (!desired.has(relative)) close(relative)
    for (const relative of unavailable) if (!desired.has(relative)) unavailable.delete(relative)
    for (const relative of references) {
      if (current !== revision) return
      if (excluded(relative) || open.has(relative) || unavailable.has(relative)) continue
      const parts = parseProjectReference(relative)
      let watcher: FSWatcher | undefined
      try {
        const inspected = await inspectProjectTarget(root, parts)
        if (current !== revision || !desired.has(relative)) return
        if (!inspected.info.isDirectory()) throw new WorkspaceAccessError('This location is not a folder.')
        watcher = watch(inspected.target, { persistent: false, recursive: false }, (kind, filename) => {
          if (open.get(relative) !== watcher) return
          if (kind === 'rename') verifyOnFlush.add(relative)
          changed(relative, filename)
        })
        watcher.on('error', () => {
          if (open.get(relative) !== watcher) return
          close(relative)
          unavailable.add(relative)
          changed(relative, null)
        })
        open.set(relative, watcher)
        identities.set(relative, inspected.info)
        const verified = await inspectProjectTarget(root, parts)
        if (!sameEntry(inspected.info, verified.info)) throw new WorkspaceAccessError('The watched folder changed.')
        if (open.get(relative) !== watcher) continue
        // Reconcile any changes between the first listing and watch attachment.
        changed(relative, null)
      } catch {
        if (!desired.has(relative) || (watcher && open.get(relative) !== watcher)) continue
        if (watcher) close(relative)
        unavailable.add(relative)
        changed(relative, null)
      }
    }
  }

  function dispose() {
    revision++
    desired.clear()
    for (const relative of open.keys()) close(relative)
    events.clear()
    unavailable.clear()
    clearTimeout(timer)
    timer = undefined
  }

  function suspendBranch(relative: string) {
    const branch = relative.toLowerCase()
    suspended.add(branch)
    revision++
    for (const reference of open.keys()) if (excluded(reference)) close(reference)
    for (const reference of unavailable) if (excluded(reference)) unavailable.delete(reference)
    for (const reference of events.keys()) if (excluded(reference)) events.delete(reference)
    return () => {
      suspended.delete(branch)
      void update([...desired])
    }
  }

  return { update, dispose, suspendBranch }
}
