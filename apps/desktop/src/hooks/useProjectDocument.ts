import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ProjectDocument, ProjectDocumentResult } from '../shared/projectWorkspace'
import { workspaceNotifications } from '../shared/notifications'

type DraftPhase = 'queued' | 'saving' | 'error' | 'conflict'

interface DocumentDraft {
  projectId: string
  relative: string
  text: string
  version: string
  sequence: number
  due: number
  phase: DraftPhase
  message?: string
}

interface DocumentOptions {
  projectId: string | null
  active?: string
  document?: ProjectDocument
  onSaved: (projectId: string, relative: string, document: ProjectDocument) => void
  onClose: (relative: string) => void
  onOpen: (relative: string) => void
  onReload: () => void
}

const debounce = 300
const maxDrafts = 8
const maxEditLength = 2 * 1024 * 1024
const keyFor = (projectId: string, relative: string) => `${projectId}:${relative}`

export function useProjectDocument({ projectId, active, document, onSaved, onClose, onOpen, onReload }: DocumentOptions) {
  const bridge = window.tidecodeProjects
  const pool = useRef(new Map<string, DocumentDraft>())
  const writes = useRef(new Map<string, Promise<boolean>>())
  const selection = useRef(projectId)
  const callbacks = useRef({ onSaved, onClose, onOpen, onReload })
  const [drafts, setDrafts] = useState(() => new Map<string, DocumentDraft>())
  const [closeBlocked, setCloseBlocked] = useState(false)
  const activeKey = projectId && active ? keyFor(projectId, active) : undefined
  const draft = activeKey ? drafts.get(activeKey) : undefined
  const atCapacity = !draft && drafts.size >= maxDrafts

  useLayoutEffect(() => {
    selection.current = projectId
    callbacks.current = { onSaved, onClose, onOpen, onReload }
  }, [projectId, onSaved, onClose, onOpen, onReload])

  const publish = useCallback(() => { setDrafts(new Map(pool.current)) }, [])

  const flush = useCallback((key: string, explicit = false): Promise<boolean> => {
    const pending = writes.current.get(key)
    if (pending) return pending
    const original = pool.current.get(key)
    if (!original) return Promise.resolve(true)
    if (!bridge || selection.current !== original.projectId || original.phase === 'conflict' ||
        (original.phase === 'error' && !explicit)) return Promise.resolve(false)
    pool.current.set(key, { ...original, phase: 'saving', message: undefined })
    publish()

    const failed = (message: string): ProjectDocumentResult => ({ ok: false, message })
    const operation = bridge.saveDocument(original.projectId, original.relative, original.version, original.text)
      .catch(() => failed('Could not save this file. Your edits were kept.'))
      .then(result => {
        writes.current.delete(key)
        const latest = pool.current.get(key)
        if (!latest) return result.ok
        if (result.ok) {
          callbacks.current.onSaved(original.projectId, original.relative, result.value)
          if (latest.sequence === original.sequence) pool.current.delete(key)
          else pool.current.set(key, { ...latest, version: result.value.version, phase: 'queued' })
        } else {
          pool.current.set(key, { ...latest, phase: result.conflict ? 'conflict' : 'error', message: result.message })
          workspaceNotifications.publish({ source: 'Files', severity: result.conflict ? 'warning' : 'error',
            message: result.message, context: original.relative, scope: original.projectId })
        }
        publish()
        return result.ok
      })
    writes.current.set(key, operation)
    return operation
  }, [bridge, publish])

  useEffect(() => {
    if (!projectId) return
    const timers: number[] = []
    for (const [key, value] of drafts) {
      if (value.projectId !== projectId || value.phase !== 'queued') continue
      timers.push(window.setTimeout(() => { void flush(key) }, Math.max(0, value.due - Date.now())))
    }
    return () => { timers.forEach(timer => window.clearTimeout(timer)) }
  }, [drafts, flush, projectId])

  useEffect(() => {
    const protectDrafts = (event: BeforeUnloadEvent) => {
      if (!pool.current.size) return
      event.preventDefault()
      event.returnValue = 'Unsaved file edits'
      setCloseBlocked(true)
    }
    window.addEventListener('beforeunload', protectDrafts)
    return () => window.removeEventListener('beforeunload', protectDrafts)
  }, [])

  function edit(text: string) {
    if (!projectId || !active || !activeKey) return
    const previous = pool.current.get(activeKey)
    if (!previous && (!document || document.readOnlyReason || document.text === text || pool.current.size >= maxDrafts)) return
    if (previous?.text === text) return
    const overLimit = text.length > maxEditLength
    if (overLimit && (!previous || previous.text.length <= maxEditLength)) workspaceNotifications.publish({
      source: 'Files', severity: 'warning', message: 'This edit exceeds the 2 MiB limit. Shorten it to continue.',
      context: active, scope: projectId,
    })
    const recoveryPhase = previous?.phase === 'conflict' || previous?.phase === 'saving' ||
      (previous?.phase === 'error' && previous.text.length <= maxEditLength) ? previous.phase : undefined
    pool.current.set(activeKey, {
      projectId, relative: active, text,
      version: previous?.version ?? document!.version,
      sequence: (previous?.sequence ?? 0) + 1,
      phase: recoveryPhase ?? (overLimit ? 'error' : 'queued'),
      message: recoveryPhase ? previous?.message : overLimit ? 'This edit exceeds the 2 MiB limit. Shorten it to continue.' : undefined,
      due: Date.now() + debounce,
    })
    publish()
  }

  async function close(relative: string) {
    if (!projectId) return
    const key = keyFor(projectId, relative)
    while (pool.current.has(key)) {
      if (!await flush(key)) {
        if (selection.current === projectId) callbacks.current.onOpen(relative)
        return
      }
    }
    if (selection.current === projectId) callbacks.current.onClose(relative)
  }

  function reloadDiscardingDraft() {
    if (!activeKey || writes.current.has(activeKey)) return
    pool.current.delete(activeKey)
    callbacks.current.onReload()
    publish()
  }

  return {
    text: draft?.text ?? document?.text,
    error: draft?.message,
    conflict: draft?.phase === 'conflict',
    readOnlyReason: !draft ? document?.readOnlyReason ?? (atCapacity ? 'Resolve the pending file edits before editing another file.' : undefined) : undefined,
    closeBlocked,
    dismissCloseWarning: () => setCloseBlocked(false),
    edit,
    close,
    isDirty: (relative: string, descendants = false) => {
      if (!projectId) return false
      const key = keyFor(projectId, relative)
      return pool.current.has(key) || (descendants && [...pool.current.keys()].some(candidate => candidate.startsWith(key + '/')))
    },
    hasProjectDraft: (id: string, paths?: readonly string[], descendants=false) => {
      const canonical = (name: string) => navigator.userAgent.includes('Windows') ? name.toLowerCase() : name
      const candidates = paths && new Set(paths.map(canonical))
      return [...pool.current.values()].some(draft => draft.projectId === id &&
        (!candidates || candidates.has(canonical(draft.relative)) || (descendants&&[...candidates].some(candidate=>canonical(draft.relative).startsWith(candidate+'/')))))
    },
    retrySave: () => { if (activeKey) void flush(activeKey, true) },
    reloadDiscardingDraft,
  }
}
