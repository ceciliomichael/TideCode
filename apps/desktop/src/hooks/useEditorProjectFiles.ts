import { useCallback, useEffect, useLayoutEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { compareWorkspaceEntries, directoryPageSize, type DirectoryListing, type ProjectDocument, type ProjectWatchUpdate, type WorkspaceEntry, type WorkspaceResult } from '../shared/projectWorkspace'
import { rasterMediaType, type ProjectImage } from '../shared/projectPreview'
import { documentKey, recentDocumentBytes, retainDocument, sourceBytes } from '../shared/documentCache'
import { TabRetentionScope } from '../shared/tabRetention'
import { maxExpandedFolders, maxWorkspaceTabs, maxWorkspaceWatchers, type ProjectTabs } from '../shared/workspaceState'
import type { UpdateProjectTabs } from './useWorkspaceState'

interface ExplorerSnapshot {
  projectId: string | null
  revision: number
  directories: Record<string, WorkspaceResult<DirectoryListing>>
  dirty: Record<string, number>
  pageLimits: Record<string, number>
  revealPath?: string
  previewRevision: number
  watchUnavailable: string[]
  restorePlan: string[]
  pendingRestore: string[]
  treeReady: boolean
}

interface ExplorerBatch { id: string; paths: string[]; finished: boolean }

interface Preview {
  key: string | undefined
  result?: WorkspaceResult<ProjectDocument>
  image?: WorkspaceResult<ProjectImage>
}

const defaultExpansion = ['']
const emptyTabs: string[] = []
const emptyDirectories: ExplorerSnapshot['directories'] = Object.create(null)
const emptyUnavailable: string[] = []

function emptySnapshot(projectId: string | null, revision: number, expanded?: string[]): ExplorerSnapshot {
  const restorePlan = expanded?.filter(path => path !== '') ?? emptyTabs
  return {
    projectId, revision, directories: emptyDirectories, dirty: {}, pageLimits: {}, previewRevision: 0,
    watchUnavailable: emptyUnavailable, restorePlan, pendingRestore: restorePlan, treeReady: !restorePlan.length,
  }
}

function parentFolder(relative: string) { return relative.slice(0, Math.max(0, relative.lastIndexOf('/'))) }

function confirmedEntry(snapshot: ExplorerSnapshot, relative: string, kind?: WorkspaceEntry['kind']): ExplorerSnapshot {
  const parent = parentFolder(relative)
  const name = relative.split('/').at(-1)!
  const listing = snapshot.directories[parent]
  const dirty = { ...snapshot.dirty, [parent]: (Object.hasOwn(snapshot.dirty, parent) ? snapshot.dirty[parent] : 0) + 1 }
  if (!listing?.ok) return { ...snapshot, dirty }
  const { entries, limited } = listing.value
  const existing = entries.findIndex(entry => entry.name === name)
  if ((!kind && existing < 0) || (kind && entries[existing]?.kind === kind)) return { ...snapshot, dirty }
  const next = existing < 0 ? [...entries] : entries.filter((_, index) => index !== existing)
  if (kind) {
    const entry = { name, kind }
    // Don't put an out-of-page entry before the Load More row. The usual
    // reveal path can still load later pages for newly created items.
    if (limited && existing < 0 && entries.length && compareWorkspaceEntries(entry, entries.at(-1)!) > 0) {
      return { ...snapshot, dirty }
    }
    let low = 0
    let high = next.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (compareWorkspaceEntries(next[mid], entry) < 0) low = mid + 1
      else high = mid
    }
    next.splice(low, 0, entry)
    if (limited && next.length > entries.length) next.pop()
  }
  return { ...snapshot, dirty, directories: {
    ...snapshot.directories, [parent]: { ok: true, value: { ...listing.value, entries: next } },
  } }
}

function withinBranch(candidate: string, relative: string) {
  return relative === '' || candidate === relative || candidate.startsWith(relative + '/')
}

function nextDirectory(
  directories: ExplorerSnapshot['directories'],
  dirty: ExplorerSnapshot['dirty'],
  expanded: readonly string[],
  pendingRestore: readonly string[],
  pageLimits: ExplorerSnapshot['pageLimits'],
  revealPath?: string,
  relative = '',
): string | undefined {
  if (pendingRestore.includes(relative)) return undefined
  if (!Object.hasOwn(directories, relative) || Object.hasOwn(dirty, relative)) return relative
  const directory = directories[relative]
  if (!directory.ok || !expanded.includes(relative)) return undefined

  const prefix = relative ? relative + '/' : ''
  const revealChild = revealPath?.startsWith(prefix) ? revealPath.slice(prefix.length).split('/')[0] : undefined
  // A remembered open child can be beyond its parent's first directory page.
  const entries = directory.value.entries
  const missingExpandedChild = directory.value.limited && entries.at(-1)?.kind === 'directory' &&
    expanded.some(path => path !== '' && parentFolder(path) === relative && directories[path]?.ok &&
      !entries.some(entry => entry.name === path.slice(prefix.length)))
  if (directory.value.limited && (directory.value.entries.length < (Object.hasOwn(pageLimits, relative) ? pageLimits[relative] : 0) ||
      missingExpandedChild || (revealChild && !entries.some(entry => entry.name === revealChild)))) return relative

  for (const entry of directory.value.entries) {
    if (entry.kind !== 'directory') continue
    const id = relative ? `${relative}/${entry.name}` : entry.name
    if (!expanded.includes(id)) continue
    const next = nextDirectory(directories, dirty, expanded, pendingRestore, pageLimits, revealPath, id)
    if (next !== undefined) return next
  }
  return undefined
}

export function useEditorProjectFiles(
  projectId: string | null, explorerVisible: boolean, projectTabs: ProjectTabs[], onChangeProjectTabs: UpdateProjectTabs,
  onWorkspaceChange?: () => void, readActive = true, watchProjectId = projectId,
  openWatchPaths: readonly string[] = [], onWatchChange?: (projectId: string) => void,
) {
  const bridge = window.tidecodeProjects
  const current = projectTabs.find(project => project.projectId === projectId)
  const expanded = current?.expanded ?? defaultExpansion
  const tabs = current?.tabs ?? emptyTabs
  const active = current?.active ?? undefined
  const [snapshot, setSnapshot] = useState<ExplorerSnapshot>(() => emptySnapshot(projectId, 0, current?.expanded))
  // A rollback is a journaled multi-path operation. Keep the old tree mounted
  // until the host releases its guard, then publish the refreshed listings together.
  const batches = useRef(new Map<string, ExplorerBatch>())
  const [visibleBatches, setVisibleBatches] = useState(new Map<string, ExplorerBatch>())
  const batch = projectId ? visibleBatches.get(projectId) : undefined
  function beginExplorerBatch(id: string, project: string, paths: string[]) {
    batches.current.set(project, { id, paths, finished: false })
    setVisibleBatches(new Map(batches.current))
  }
  function finishExplorerBatch(id: string) {
    let changed=false
    for (const [project, current] of batches.current) {
      if (current.id !== id) continue
      if (project === projectId) batches.current.set(project, { ...current, finished: true })
      else batches.current.delete(project)
      changed=true
    }
    if(changed)setVisibleBatches(new Map(batches.current))
  }
  const watchId = useId()
  const revision = snapshot.revision
  const currentSnapshot = snapshot.projectId === projectId ? snapshot : emptySnapshot(projectId, revision + 1, current?.expanded)
  const { directories, dirty, previewRevision, watchUnavailable } = currentSnapshot
  if (snapshot !== currentSnapshot) setSnapshot(currentSnapshot)

  const root = directories['']
  const previewKey = readActive && projectId && active && root?.ok ? `${projectId}:${revision}:${previewRevision}:${active}` : undefined
  const [documents, setDocuments] = useState<Parameters<typeof retainDocument>[0]>([])
  const [documentRetention] = useState(() => new TabRetentionScope(recentDocumentBytes))
  const cachedKeys = useRef(new Set<string>())
  const [preview, setPreview] = useState<Preview>({ key: previewKey })
  const [watchFailure, setWatchFailure] = useState<{ subscription: string; message: string }>()
  const subscription = watchProjectId ? `${watchId}:${watchProjectId}:${revision}` : undefined
  const activeParent = active ? parentFolder(active) : undefined
  const watched = [...new Set(['', ...(explorerVisible ? expanded.filter(id => directories[id]?.ok) : []),
    ...(activeParent === undefined ? [] : [activeParent]), ...openWatchPaths.map(parentFolder)])].slice(0, maxWorkspaceWatchers)
  const watchedPaths = JSON.stringify(watched)
  const requestedDirectory = batch ? undefined : nextDirectory(directories, dirty, explorerVisible ? expanded : [], currentSnapshot.pendingRestore, currentSnapshot.pageLimits, currentSnapshot.revealPath)
  const requestVersion = requestedDirectory === undefined || !Object.hasOwn(dirty, requestedDirectory) ? 0 : dirty[requestedDirectory]

  const currentDirectory = requestedDirectory === undefined ? undefined : directories[requestedDirectory]
  const previousPage = currentDirectory?.ok ? currentDirectory.value : undefined
  const appendPage = !requestVersion && previousPage?.limited ? previousPage : undefined
  const refreshCount = requestVersion && previousPage ? previousPage.entries.length : 0

  // Use only saved open paths. Show a fast local tree together, but never hold the
  // active editor (or delay the Explorer beyond a short frame budget) for a slow folder.
  const { restorePlan } = currentSnapshot
  const acceptRestored = useEffectEvent((plan: string[], results: Map<string, WorkspaceResult<DirectoryListing>>, finished: boolean) => {
    setSnapshot(previous => {
      if (previous.projectId !== projectId || previous.restorePlan !== plan || (projectId && batches.current.has(projectId))) return previous
      const nextDirectories: ExplorerSnapshot['directories'] = Object.assign(Object.create(null), previous.directories)
      for (const [path, listing] of results) {
        if (expanded.includes(path)) nextDirectories[path] = listing
      }
      return {
        ...previous, directories: nextDirectories, treeReady: true,
        pendingRestore: finished ? emptyTabs : previous.pendingRestore.filter(path => !results.has(path)),
        restorePlan: finished ? emptyTabs : plan,
      }
    })
  })
  useEffect(() => {
    if (!bridge || !projectId || batch || !explorerVisible || !restorePlan.length) return
    const list = (path: string) => bridge.listDirectory(projectId, path)
    let live = true
    let released = false
    let next = 0
    let remaining = restorePlan.length
    let ready = new Map<string, WorkspaceResult<DirectoryListing>>()
    function publish() {
      if (!live) return
      released = true
      acceptRestored(restorePlan, ready, remaining === 0)
      ready = new Map()
    }
    const timeout = window.setTimeout(publish, 80)
    async function readNext() {
      while (live && next < restorePlan.length) {
        const path = restorePlan[next++]
        const result = await list(path).catch(() =>
          ({ ok: false as const, message: 'The folder could not be loaded.' }))
        if (!live) return
        ready.set(path, result)
        remaining--
        if (released || !remaining) publish()
      }
    }
    for (let i = 0; i < Math.min(4, restorePlan.length); i++) void readNext()
    return () => { live = false; window.clearTimeout(timeout) }
  }, [bridge, projectId, explorerVisible, restorePlan, batch])

  // Keep the same file painted during a live reload, but never carry a preview into another file or project.
  const previewIdentity = readActive && projectId && active && root?.ok ? documentKey(projectId, active) : undefined
  const [lastIdentity, setLastIdentity] = useState(previewIdentity)
  useLayoutEffect(() => {
    const open = new Set(projectTabs.flatMap(project => project.tabs.map(path => documentKey(project.projectId, path))))
    const current = new Set(documents.filter(entry => open.has(entry.key)).map(entry => entry.key))
    for (const key of cachedKeys.current) if (!current.has(key)) documentRetention.cancel(key)
    cachedKeys.current = current
    if (documents.length !== current.size) setDocuments(previous => previous.filter(entry => open.has(entry.key)))
    for (const entry of documents) {
      if (!current.has(entry.key)) continue
      if (entry.key === previewIdentity) documentRetention.cancel(entry.key)
      else documentRetention.idle(entry.key, sourceBytes(entry.document.text), () => {
        setDocuments(previous => previous.filter(item => item.key !== entry.key))
      })
    }
  }, [documents, previewIdentity, projectTabs, documentRetention])
  useLayoutEffect(() => () => documentRetention.clear(), [documentRetention])
  if (previewIdentity !== lastIdentity) {
    setLastIdentity(previewIdentity)
    const cached = documents.find(entry => entry.key === previewIdentity)
    setPreview({ key: previewKey, result: cached ? { ok: true, value: cached.document } : undefined })
  } else if (preview.key !== previewKey) {
    setPreview({ ...preview, key: previewKey })
  }

  const receiveChange = useEffectEvent((update: ProjectWatchUpdate) => {
    if (update.projectId !== watchProjectId || update.subscription !== subscription) return
    if (!batches.current.has(update.projectId) && update.changes.length) onWatchChange?.(update.projectId)
    if (update.projectId !== projectId) return
    if (explorerVisible && !batch && update.changes.some(change => change.names?.some(name => !name.startsWith('.tidecode-')))) {
      onWorkspaceChange?.()
    }
    const activeName = active?.split('/').at(-1)
    setSnapshot(previous => {
      if (previous.projectId !== projectId || previous.revision !== revision) return previous
      const pending: ExplorerSnapshot['dirty'] = Object.assign(Object.create(null), previous.dirty)
      let nextPreviewRevision = previous.previewRevision
      for (const { directory, names } of update.changes) {
        if (directory === '' || expanded.includes(directory)) {
          pending[directory] = (Object.hasOwn(pending, directory) ? pending[directory] : 0) + 1
        }
        if (directory === activeParent && activeName && (!names || names.some(name => name.toLowerCase() === activeName.toLowerCase()))) {
          nextPreviewRevision++
        }
      }
      return { ...previous, dirty: pending, previewRevision: nextPreviewRevision, watchUnavailable: update.unavailable }
    })
  })

  useEffect(() => {
    if (!bridge || !subscription) return
    const unsubscribe = bridge.onProjectChange(update => { receiveChange(update) })
    return () => {
      unsubscribe()
      void bridge.stopWatching(subscription).catch(() => undefined)
    }
  }, [bridge, subscription])

  useEffect(() => {
    if (!projectId) return
    function checkRootOnFocus() {
      // Some Windows root moves don't produce an event on the old directory handle.
      setSnapshot(previous => previous.projectId !== projectId || previous.revision !== revision ? previous : {
        ...previous, dirty: { ...previous.dirty, '': (previous.dirty[''] ?? 0) + 1 },
      })
    }
    window.addEventListener('focus', checkRootOnFocus)
    return () => window.removeEventListener('focus', checkRootOnFocus)
  }, [projectId, revision])

  useEffect(() => {
    if (!bridge || !watchProjectId || !subscription) return
    let live = true
    const paths = JSON.parse(watchedPaths) as string[]
    void bridge.watchDirectories(watchProjectId, subscription, paths).then(result => {
      if (live) setWatchFailure(result.ok ? undefined : { subscription, message: result.message })
    }, () => { if (live) setWatchFailure({ subscription, message: 'Live Explorer updates are unavailable.' }) })
    return () => { live = false }
  }, [bridge, watchProjectId, subscription, watchedPaths])

  useEffect(() => {
    if (!bridge || !projectId) return
    const relative = requestedDirectory
    if (relative === undefined) return
    let live = true
    const remember = (result: WorkspaceResult<DirectoryListing>) => {
      if (!live) return
      setSnapshot(previous => {
        const pending = Object.hasOwn(previous.dirty, relative) ? previous.dirty[relative] : 0
        if (previous.projectId !== projectId || previous.revision !== revision || pending !== requestVersion || batches.current.has(projectId)) return previous
        const nextDirty = { ...previous.dirty }
        delete nextDirty[relative]
        const nextDirectories = { ...previous.directories, [relative]: result }
        const treePrefix = relative ? `${relative}/` : ''
        const directoriesComplete = !result.ok || !result.value.limited || result.value.entries.at(-1)?.kind === 'file'
        const children = new Set(result.ok ? result.value.entries.filter(entry => entry.kind === 'directory').map(entry => entry.name) : [])
        for (const path of new Set([...Object.keys(nextDirectories), ...Object.keys(nextDirty)])) {
          if (path === relative || !path.startsWith(treePrefix)) continue
          if (directoriesComplete && !children.has(path.slice(treePrefix.length).split('/')[0])) {
            delete nextDirectories[path]
            delete nextDirty[path]
          }
        }
        const reveal = previous.revealPath
        const foundOrExhausted = reveal && parentFolder(reveal) === relative &&
          (!result.ok || !result.value.limited || result.value.entries.some(entry => entry.name === reveal.slice(treePrefix.length)))
        return { ...previous, dirty: nextDirty, directories: nextDirectories, revealPath: foundOrExhausted ? undefined : reveal }
      })
    }
    const list = (after?: DirectoryListing['entries'][number]) => bridge.listDirectory(projectId, relative, after)
    async function readPages() {
      const listing = await list(appendPage?.entries.at(-1))
      if (!live || !listing.ok) return listing
      const entries = appendPage ? [...appendPage.entries, ...listing.value.entries] : listing.value.entries
      let limited = listing.value.limited
      // A watch refresh revalidates the previously visible pages, without dropping the scroll position.
      while (live && limited && entries.length < refreshCount) {
        const more = await list(entries.at(-1))
        if (!more.ok) return more
        entries.push(...more.value.entries)
        limited = more.value.limited
      }
      return { ok: true as const, value: { entries, limited } }
    }
    void readPages().then(remember, () => remember({ ok: false, message: 'The folder could not be loaded.' }))
    return () => { live = false }
  }, [bridge, projectId, revision, requestedDirectory, requestVersion, appendPage, refreshCount])

  const batchSnapshot = useEffectEvent(() => currentSnapshot)
  const batchExpanded = useEffectEvent(() => expanded)
  useEffect(() => {
    if (!bridge || !projectId || !batch?.finished) return
    const before = batchSnapshot()
    const loaded = Object.keys(before.directories)
    const targets = new Set<string>([...Object.keys(before.dirty), ...before.pendingRestore])
    for (const changed of batch.paths) {
      let parent = parentFolder(changed)
      while (parent && !Object.hasOwn(before.directories, parent)) parent = parentFolder(parent)
      targets.add(parent)
      for (const directory of [...loaded, ...batchExpanded()]) {
        if (withinBranch(directory.toLowerCase(), changed.toLowerCase())) targets.add(directory)
      }
    }
    if (!before.directories['']) targets.add('')
    // Do not load a previously unseen subtree simply because it changed.
    const paths = [...targets].filter(path => !path || Object.hasOwn(before.directories, path) || batchExpanded().includes(path))
    const results = new Map<string, WorkspaceResult<DirectoryListing>>()
    let live = true, cursor = 0
    async function readNext() {
      while (live && cursor < paths.length) {
        const relative = paths[cursor++]
        const previous = before.directories[relative]
        const count = previous?.ok ? previous.value.entries.length : 0
        try {
          const first = await bridge!.listDirectory(projectId!, relative)
          if (!first.ok) { results.set(relative, first); continue }
          const entries = [...first.value.entries]
          let limited = first.value.limited
          while (live && limited && entries.length < count) {
            const more = await bridge!.listDirectory(projectId!, relative, entries.at(-1))
            if (!more.ok) { results.set(relative, more); break }
            entries.push(...more.value.entries); limited = more.value.limited
          }
          if (!results.has(relative)) results.set(relative, { ok: true, value: { entries, limited } })
        } catch { results.set(relative, { ok: false, message: 'The folder could not be loaded.' }) }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, paths.length) }, readNext)).then(() => {
      if (!live || batches.current.get(projectId) !== batch) return
      setSnapshot(previous => {
        if (previous.projectId !== projectId || previous.revision !== before.revision) return previous
        const nextDirectories = { ...previous.directories }
        const nextDirty = { ...previous.dirty }
        // Parent listings prune missing branches after their children have been reconciled.
        for (const [relative, result] of [...results].sort(([a], [b]) => b.length - a.length)) {
          nextDirectories[relative] = result
          if (nextDirty[relative] === before.dirty[relative]) delete nextDirty[relative]
          const prefix = relative ? relative + '/' : ''
          const complete = !result.ok || !result.value.limited || result.value.entries.at(-1)?.kind === 'file'
          if (!complete) continue
          const children = new Set(result.ok ? result.value.entries.filter(entry => entry.kind === 'directory').map(entry => entry.name) : [])
          for (const path of new Set([...Object.keys(nextDirectories), ...Object.keys(nextDirty)])) {
            if (path !== relative && path.startsWith(prefix) && !children.has(path.slice(prefix.length).split('/')[0])) {
              delete nextDirectories[path]; delete nextDirty[path]
            }
          }
        }
        return { ...previous, directories: nextDirectories, dirty: nextDirty,
          pendingRestore: previous.pendingRestore.filter(path => !results.has(path)),
          restorePlan: previous.restorePlan.filter(path => !results.has(path)),
          treeReady: true }
      })
      batches.current.delete(projectId)
      setVisibleBatches(new Map(batches.current))
    })
    return () => { live = false }
  }, [bridge, projectId, batch])

  useEffect(() => {
    if (!bridge || !projectId || !active || !previewKey) return
    let live = true
    const identity = documentKey(projectId, active)
    function remember(result: WorkspaceResult<ProjectDocument>) {
      if (!live) return
      setDocuments(previous => retainDocument(previous, identity, result.ok ? result.value : undefined))
      setPreview(previous => previous.key === previewKey ? { key: previewKey, result } : previous)
    }
    if (rasterMediaType(active)) {
      const rememberImage = (image: WorkspaceResult<ProjectImage>) => {
        if (live) setPreview(previous => previous.key === previewKey ? { key: previewKey, image } : previous)
      }
      void bridge.readImage(projectId, active).then(rememberImage, () => rememberImage({ ok: false, message: 'The image could not be loaded.' }))
    } else {
      void bridge.readDocument(projectId, active, 'editor-preview').then(remember, () => remember({ ok: false, message: 'The file could not be loaded.' }))
    }
    return () => { live = false }
  }, [bridge, projectId, active, previewKey])

  const [notice, setNotice] = useState<{ projectId: string; message: string }>()

  function updateExpansion(change: (expanded: string[]) => string[]) {
    if (projectId) onChangeProjectTabs(projectId, session => {
      const next = change(session.expanded ?? defaultExpansion)
      return { ...session, expanded: next.length === 1 && next[0] === '' ? undefined : next }
    })
  }

  function expandToEntry(relative: string, folder: boolean): boolean {
    if (!projectId) return false
    const directory = folder ? relative : parentFolder(relative)
    const parts = directory ? directory.split('/') : []
    const parents = ['', ...parts.map((_, index) => parts.slice(0, index + 1).join('/'))]
    const missing = parents.filter(path => !expanded.includes(path))
    if (expanded.length + missing.length > maxExpandedFolders) {
      setNotice({ projectId, message: 'Collapse a folder before expanding another.' })
      return false
    }
    const parent = directories[parentFolder(relative)]
    const missingEntry = relative && (!parent?.ok || !parent.value.entries.some(entry => entry.name === relative.split('/').at(-1)))
    if (missingEntry) setSnapshot(previous => previous.projectId !== projectId || previous.revealPath === relative ? previous : { ...previous, revealPath: relative })
    if (missing.length) updateExpansion(previous => [...new Set([...parents, ...previous])])
    setNotice(undefined)
    return true
  }

  function expandFolder(relative: string): boolean {
    if (!projectId) return false
    if (expanded.includes(relative)) return true
    if (expanded.length >= maxExpandedFolders) {
      setNotice({ projectId, message: 'Collapse a folder before expanding another.' })
      return false
    }
    updateExpansion(previous => [...previous, relative])
    setNotice(undefined)
    return true
  }

  const loadMore = useCallback((relative: string) => {
    if (!projectId) return
    setSnapshot(previous => {
      const result = previous.directories[relative]
      if (previous.projectId !== projectId || !result?.ok || !result.value.limited) return previous
      const wanted = result.value.entries.length + directoryPageSize
      return previous.pageLimits[relative] === wanted ? previous : { ...previous, pageLimits: { ...previous.pageLimits, [relative]: wanted } }
    })
  }, [projectId])

  function toggleFolder(relative: string) {
    if (!projectId) return
    if (expanded.includes(relative)) {
      updateExpansion(previous => previous.filter(item => !withinBranch(item, relative)))
      setSnapshot(previous => ({
        ...previous,
        revealPath: undefined,
        pageLimits: Object.fromEntries(Object.entries(previous.pageLimits).filter(([id]) => !withinBranch(id, relative))),
        directories: Object.fromEntries(Object.entries(previous.directories)
          .filter(([id]) => id === '' || !withinBranch(id, relative))),
        dirty: Object.fromEntries(Object.entries(previous.dirty)
          .filter(([id]) => id === '' || !withinBranch(id, relative))),
      }))
    } else {
      expandFolder(relative)
      return
    }
    setNotice(undefined)
  }

  function openFile(relative: string) {
    if (!projectId) return
    if (!tabs.includes(relative) && tabs.length >= maxWorkspaceTabs) {
      setNotice({ projectId, message: 'Close a file tab to open another.' })
      return
    }
    onChangeProjectTabs(projectId, session => {
      if (session.tabs.includes(relative)) return { ...session, active: relative }
      if (session.tabs.length >= maxWorkspaceTabs) return session
      return { ...session, tabs: [...session.tabs, relative], active: relative }
    })
    setNotice(undefined)
  }

  function closeFile(relative: string) {
    if (!projectId) return
    const key = documentKey(projectId, relative)
    setDocuments(previous => retainDocument(previous, key))
    onChangeProjectTabs(projectId, session => {
      const position = session.tabs.indexOf(relative)
      if (position === -1) return session
      const remaining = session.tabs.filter(tab => tab !== relative)
      return {
        ...session,
        tabs: remaining,
        active: session.active === relative ? remaining[Math.min(position, remaining.length - 1)] ?? null : session.active,
      }
    })
    setNotice(undefined)
  }

  function retry() {
    setSnapshot(previous => emptySnapshot(previous.projectId, previous.revision + 1, current?.expanded))
    setWatchFailure(undefined)
    setNotice(undefined)
  }

  function fileMoved(source: string, destination: string, folder = false) {
    if (!projectId) return
    const remap = (id: string) => (folder ? withinBranch(id, source) : id === source)
      ? destination + id.slice(source.length) : id
    onChangeProjectTabs(projectId, session => ({
      ...session, tabs: [...new Set(session.tabs.map(remap))],
      active: session.active === null ? null : remap(session.active),
    }))
    if (folder) {
      updateExpansion(previous => previous.map(remap))
      setSnapshot(previous => previous.projectId !== projectId ? previous : {
        ...previous,
        directories: Object.fromEntries(Object.entries(previous.directories).filter(([id]) => !withinBranch(id, source))),
        watchUnavailable: previous.watchUnavailable.filter(id => !withinBranch(id, source)),
      })
    }
    setDocuments(previous => previous.filter(entry => {
      const prefix = projectId + ':'
      if (!entry.key.startsWith(prefix)) return true
      const relative = entry.key.slice(prefix.length)
      return folder ? !withinBranch(relative, source) : relative !== source
    }))
    setSnapshot(previous => previous.projectId !== projectId ? previous : {
      ...confirmedEntry(confirmedEntry(previous, source), destination, folder ? 'directory' : 'file'), revealPath: destination,
    })
  }

  function invalidateDirectories(...folders: string[]) {
    setSnapshot(previous => {
      if (!projectId || previous.projectId !== projectId) return previous
      const dirty: ExplorerSnapshot['dirty'] = Object.assign(Object.create(null), previous.dirty)
      for (const folder of new Set(folders)) dirty[folder] = (dirty[folder] ?? 0) + 1
      return { ...previous, dirty }
    })
  }

  /** Reconcile confirmed external changes (AI/Git) without discarding the
   * hydrated tree, its pages, or the open editor. Missing branches are picked up
   * by their closest loaded ancestor; expanded descendants are checked too. */
  function invalidateEntryPaths(id: string, paths?: readonly string[]) {
    setSnapshot(previous => {
      if (previous.projectId !== id) return previous
      const loaded = Object.keys(previous.directories)
      const affected = new Set<string>()
      if (paths === undefined) {
        for (const directory of loaded) affected.add(directory)
        affected.add('')
      } else {
        for (const changed of paths) {
          let parent = parentFolder(changed)
          while (parent && !Object.hasOwn(previous.directories, parent)) parent = parentFolder(parent)
          affected.add(parent)
          // Directory deletion/recreation can affect cached descendant listings.
          for (const directory of loaded) if (withinBranch(directory, changed)) affected.add(directory)
        }
      }
      if (!affected.size) return previous
      const dirty: ExplorerSnapshot['dirty'] = Object.assign(Object.create(null), previous.dirty)
      for (const directory of affected) dirty[directory] = (dirty[directory] ?? 0) + 1
      return { ...previous, dirty }
    })
  }

  function fileRecycled(relative: string, folder = false) {
    if (folder) {
      for (const tab of tabs) if (withinBranch(tab,relative)) closeFile(tab)
      setDocuments(previous=>previous.filter(entry=>!projectId||!entry.key.startsWith(projectId+':')||!withinBranch(entry.key.slice(projectId.length+1),relative)))
      updateExpansion(previous=>previous.filter(id=>!withinBranch(id,relative)))
      setSnapshot(previous=>previous.projectId!==projectId?previous:{...previous,
        directories:Object.fromEntries(Object.entries(previous.directories).filter(([id])=>!withinBranch(id,relative))),
        pageLimits:Object.fromEntries(Object.entries(previous.pageLimits).filter(([id])=>!withinBranch(id,relative))),
      })
    } else closeFile(relative)
    setSnapshot(previous => previous.projectId === projectId ? confirmedEntry(previous, relative) : previous)
  }

  function fileRestored(relative: string) {
    setSnapshot(previous => previous.projectId === projectId ? confirmedEntry(previous, relative, 'file') : previous)
  }

  function entryCreated(relative: string, folder: boolean) {
    if (!projectId) return
    const parent = parentFolder(relative)
    updateExpansion(previous => {
      const expandedParents = parent ? ['', ...parent.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'))] : ['']
      if (folder) expandedParents.push(relative)
      return [...new Set([...expandedParents, ...previous])].slice(0, maxExpandedFolders)
    })
    setSnapshot(previous => previous.projectId !== projectId ? previous : {
      ...confirmedEntry(previous, relative, folder ? 'directory' : 'file'), revealPath: relative,
    })
    if (!folder) openFile(relative)
  }

  function documentSaved(id: string, relative: string, document: ProjectDocument) {
    setDocuments(previous => retainDocument(previous, documentKey(id, relative), document))
    if (projectId !== id || active !== relative || !previewKey) return
    setPreview(previous => previous.key !== previewKey ? previous : { key: previewKey, result: { ok: true, value: document } })
    setSnapshot(previous => previous.projectId !== id ? previous : { ...previous, previewRevision: previous.previewRevision + 1 })
  }

  function invalidateDocuments(id: string, paths: string[]) {
    if (!paths.length) return
    const keys = new Set(paths.map(relative => documentKey(id, relative)))
    setDocuments(previous => previous.filter(entry => !keys.has(entry.key)))
    setSnapshot(previous => previous.projectId !== id ? previous : {
      ...previous, previewRevision: previous.previewRevision + 1,
    })
  }

  function reloadDocument() {
    setSnapshot(previous => ({ ...previous, previewRevision: previous.previewRevision + 1 }))
  }

  return {
    active, directories, expanded, loadMore, tabs, openFile, closeFile, toggleFolder, expandFolder, expandToEntry, retry, fileMoved, fileRecycled, fileRestored, entryCreated, documentSaved, reloadDocument, invalidateDocuments, invalidateDirectories, invalidateEntryPaths, beginExplorerBatch, finishExplorerBatch,
    root, treeReady: currentSnapshot.treeReady, revealPath: currentSnapshot.revealPath,
    content: previewIdentity === lastIdentity ? preview.result : undefined,
    image: previewIdentity === lastIdentity ? preview.image : undefined,
    notice: notice?.projectId === projectId ? notice.message : undefined,
    watchError: (watchFailure?.subscription === subscription ? watchFailure?.message : undefined) ||
      (watchUnavailable.some(path => watched.includes(path)) ? 'Live updates are unavailable for an open folder.' : undefined),
  }
}
