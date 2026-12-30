import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, shell, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { ProjectBatchEntry, ProjectBatchOutcome, ProjectDocumentFailure, ProjectSelection, WorkspaceResult } from '../../src/shared/projectWorkspace'
import { canonicalProjectRoot, inspectProjectTarget, inspectProjectFiles, parseProjectReference, readProjectDirectory, readProjectText,
  WorkspaceAccessError, workspaceErrorMessage } from './projectFilesystem'
import { explorerClipboardFormat, ownsExplorerClipboard, readWindowsClipboardFiles } from './nativeFileClipboard'
import { createProjectStore, publicProject } from './projectStore'
import { createWorkspaceStateStore } from './workspaceStateStore'
import { createProjectWatch, watchReferences } from './projectWatch'
import { captureProjectFile, captureProjectFolder, createRecycleUndoStore, folderRenameDestination, importDroppedEntries, inspectCapturedEntry, recycleProjectEntry, renameProjectFile, renameProjectFolder, transferProjectFile } from './projectTransfer'
import { createProjectEntry, ProjectDocumentConflict, readProjectDocument, saveProjectDocument } from './projectDocuments'
import { readProjectImage } from './projectImage'
import { markdownWebUrl } from '../../src/shared/markdownLinks'
import { searchProject, type ProjectSearchSnapshot } from './projectSearch'
import { replaceProjectMatches } from './projectReplace'
import { createMentionFileFinder } from './projectMentionFiles'
import { registerTerminalIpc } from '../terminal/registerTerminalIpc'
import { gitBranch, gitBranches, gitCommitFiles, gitDiff, gitSnapshot, performGitAction, prepareGitDiscard } from './projectGit'

interface WatchSlot {
  projectId: string
  subscription: string
  revision: number
  watcher?: ReturnType<typeof createProjectWatch>
}

interface SourceSlot {
  token: string
  projectId: string
  file?: Awaited<ReturnType<typeof captureProjectFile>>
}

type CaptureSlot = 'clipboard' | 'drag' | 'mutation'
type BatchSlot = { token: string; projectId: string; files?: NonNullable<SourceSlot['file']>[] }

export function registerProjectIpc(rendererUrl: string) {
  const appUrl = new URL(rendererUrl).href
  const store = createProjectStore(app.getPath('home'))
  const recycleUndo = createRecycleUndoStore(app.getPath('home'))
  const recycling = new Set<string>()
  const workspaceState = createWorkspaceStateStore(app.getPath('home'),
    async () => new Set((await store.list()).map(project => project.id)))
  const choices = new WeakMap<WebContents, { token: string; root: string }>()
  const picking = new WeakSet<WebContents>()
  const watches = new WeakMap<WebContents, WatchSlot>()
  const searches = new WeakMap<WebContents, { request: string; controller: AbortController }>()
  const searchSnapshots = new WeakMap<WebContents, { id: unknown; request: string; snapshot: ProjectSearchSnapshot }>()
  const replacing = new WeakSet<WebContents>()
  const sources = new WeakMap<WebContents, Map<CaptureSlot, SourceSlot>>()
  const batches = new WeakMap<WebContents, Map<CaptureSlot, BatchSlot>>()
  const observed = new WeakSet<WebContents>()
  const mentions = new WeakMap<WebContents, { request: string; controller: AbortController }>()
  const findMentionFiles = createMentionFileFinder()
  const transferring = new WeakSet<WebContents>()
  const documentSaves = new Map<string, Promise<unknown>>()
  const fileMutations = new Set<string>()
  const folderMutations = new Set<string>()
  const gitMutations = new Set<string>()
  const gitSyncs = new Map<string, { owner: WebContents; request: string; controller: AbortController }>()

  function within(key: string, branch: string) { return key === branch || key.startsWith(branch + '/') }

  function folderBusy(key: string) {
    return gitMutations.has(key.slice(0, key.indexOf(':'))) || [...folderMutations].some(branch => within(key, branch))
  }

  function documentKey(id: unknown, relative: unknown) {
    if (typeof id !== 'string' || typeof relative !== 'string' || relative.length > 4096) {
      throw new WorkspaceAccessError('Choose a text file in a saved project.')
    }
    return `${id}:${process.platform === 'win32' ? relative.toLowerCase() : relative}`
  }

  function stopWatching(owner: WebContents) {
    watches.get(owner)?.watcher?.dispose()
    watches.delete(owner)
  }

  function observeOwner(owner: WebContents) {
    if (observed.has(owner)) return
    observed.add(owner)
    function reset() {
      stopWatching(owner)
      for (const sync of gitSyncs.values()) if (sync.owner === owner) sync.controller.abort()
      mentions.get(owner)?.controller.abort()
      mentions.delete(owner)
      searches.get(owner)?.controller.abort()
      searches.delete(owner)
      choices.delete(owner)
      searchSnapshots.delete(owner)
      sources.delete(owner)
      batches.delete(owner)
    }
    owner.once('destroyed', reset)
    owner.on('did-navigate', reset)
    owner.on('render-process-gone', reset)
  }

  function trustedWindow(event: IpcMainInvokeEvent) {
    const frame = event.senderFrame
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || !frame || frame !== event.sender.mainFrame || frame.url !== appUrl) {
      throw new WorkspaceAccessError('Projects are available only in the TideCode window.')
    }
    observeOwner(event.sender)
    return window
  }

  function handle<T>(channel: string, fallback: string, action: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T>) {
    ipcMain.handle('tidecode:projects:' + channel, async (event, ...args: unknown[]): Promise<WorkspaceResult<T> | ProjectDocumentFailure> => {
      try {
        trustedWindow(event)
        return { ok: true, value: await action(event, ...args) }
      } catch (error) {
        return { ok: false, message: workspaceErrorMessage(error, fallback), conflict: error instanceof ProjectDocumentConflict || undefined }
      }
    })
  }

  handle('list', 'Could not load saved projects.', async () => (await store.list()).map(publicProject))
  handle('read-workspace-state', 'Could not load the saved workspace layout.', () => workspaceState.load())
  handle('save-workspace-state', 'Could not update the workspace layout.', async (_event, state) => {
    workspaceState.schedule(state)
  })

  handle<ProjectSelection | null>('pick', 'Could not open the folder chooser.', async event => {
    const sender = event.sender
    if (picking.has(sender)) return null
    choices.delete(sender)
    picking.add(sender)
    try {
      const result = await dialog.showOpenDialog(trustedWindow(event), { title: 'Add Project', properties: ['openDirectory'] })
      if (result.canceled || !result.filePaths[0]) return null
      trustedWindow(event)
      const root = await canonicalProjectRoot(result.filePaths[0])
      const existing = await store.findByRoot(root)
      const token = randomUUID()
      choices.set(sender, { token, root })
      return { token, existingProjectId: existing?.id }
    } finally {
      picking.delete(sender)
    }
  })

  handle('save', 'Could not save this project.', async (event, token) => {
    const pending = choices.get(event.sender)
    if (!pending || pending.token !== token) throw new WorkspaceAccessError('Choose the project folder again.')
    choices.delete(event.sender)
    return publicProject(await store.save(pending.root))
  })

  handle('cancel', 'Could not cancel project selection.', async (event, token) => {
    if (choices.get(event.sender)?.token === token) choices.delete(event.sender)
  })

  handle('search', 'Could not search this project.', async (event, id, request, query, options) => {
    if (typeof request !== 'string' || request.length > 80 || !request) {
      throw new WorkspaceAccessError('Invalid search request.')
    }
    const sender = event.sender
    searches.get(sender)?.controller.abort()
    const previous = searchSnapshots.get(sender)
    searchSnapshots.delete(sender)
    const controller = new AbortController()
    searches.set(sender, { request, controller })
    try {
      const snapshot = await searchProject(await store.rootFor(id), query, options, controller.signal,
        previous?.id === id ? previous?.snapshot.misses : undefined)
      if (!controller.signal.aborted && searches.get(sender)?.controller === controller) {
        searchSnapshots.set(sender, { id, request, snapshot })
      }
      return snapshot.results
    } finally {
      if (searches.get(sender)?.controller === controller) searches.delete(sender)
    }
  })
  handle('cancel-search', 'Could not cancel search.', async (event, request) => {
    const search = searches.get(event.sender)
    if (search && search.request === request) search.controller.abort()
  })

  handle('replace-matches', 'Could not safely replace matches.', async (event, id, raw) => {
    const sender = event.sender
    const saved = searchSnapshots.get(sender)
    if (!raw || typeof raw !== 'object') throw new WorkspaceAccessError('Invalid replacement.')
    const { searchRequest, target, replacement, preserveCase } = raw as Record<string, unknown>
    if (!saved || saved.id !== id || saved.request !== searchRequest || replacing.has(sender)) {
      throw new WorkspaceAccessError('These results are no longer current. Search again before replacing.')
    }
    if (typeof replacement !== 'string' || replacement.length > 4096 || replacement.includes('\0') ||
        typeof preserveCase !== 'boolean') throw new WorkspaceAccessError('Enter valid replacement text.')
    const { results, versions } = saved.snapshot
    let matches = results.matches
    if (target === 'all') {
      if (results.limited) throw new WorkspaceAccessError('Narrow your search before replacing all matches.')
    } else {
      if (!target || typeof target !== 'object') throw new WorkspaceAccessError('Select a match first.')
      const { path, line, column } = target as Record<string, unknown>
      matches = matches.filter(match => match.path === path && match.line === line && match.column === column)
    }
    if (!matches.length) throw new WorkspaceAccessError('No matching text is selected.')
    replacing.add(sender)
    searchSnapshots.delete(sender)
    try {
      const root = await store.rootFor(id)
      return await replaceProjectMatches(root, matches, versions, saved.snapshot.regexDetails, replacement, preserveCase, async (relative, version, text) => {
        trustedWindow(event)
        const key = documentKey(id, relative)
        if (documentSaves.has(key) || fileMutations.has(key) || folderBusy(key) || transferring.has(sender)) {
          throw new WorkspaceAccessError('Another file operation is running.')
        }
        const running = saveProjectDocument(root, relative, version, text)
        documentSaves.set(key, running)
        try { return await running } finally {
          if (documentSaves.get(key) === running) documentSaves.delete(key)
        }
      })
    } finally {
      replacing.delete(sender)
    }
  })

  handle('mention-files', 'Could not find project files.', async (event, id, request, query) => {
    if (typeof request !== 'string' || request.length > 64) throw new WorkspaceAccessError('Invalid file query.')
    const owner = event.sender
    mentions.get(owner)?.controller.abort()
    const controller = new AbortController()
    mentions.set(owner, { request, controller })
    try { return await findMentionFiles(await store.rootFor(id), query, controller.signal) }
    finally { if (mentions.get(owner)?.controller === controller) mentions.delete(owner) }
  })
  handle('cancel-mention', 'Could not close file search.', async (event, request) => {
    const lookup = mentions.get(event.sender)
    if (lookup && lookup.request === request) lookup.controller.abort()
  })
  handle('directory', 'Could not list this folder.', async (_event, id, relative, after) =>
    readProjectDirectory(await store.rootFor(id), relative, after))
  handle('inspect-files', 'Could not confirm the workspace files.', async (_event, id, paths) =>
    inspectProjectFiles(await store.rootFor(id), paths))
  handle('file', 'Could not preview this file.', async (_event, id, relative) =>
    readProjectText(await store.rootFor(id), relative))

  handle('markdown-web-link', 'Could not open this web link.', async (_event, id, value) => {
    await store.rootFor(id)
    const url = markdownWebUrl(value)
    if (!url) throw new WorkspaceAccessError('Only HTTP and HTTPS web links can be opened.')
    await shell.openExternal(url)
  })
  handle('image', 'Could not open this image.', async (_event, id, relative) =>
    readProjectImage(await store.rootFor(id), relative))

  handle('git-snapshot', 'Could not load Source Control.', async (_event, id, knownHistory) =>
    gitSnapshot(await store.rootFor(id), knownHistory))
  handle('git-branch', 'Could not read the Git branch.', async (_event, id) =>
    gitBranch(await store.rootFor(id)))
  handle('git-branches', 'Could not list Git branches.', async (_event, id) =>
    gitBranches(await store.rootFor(id)))
  handle('git-commit-files', 'Could not load the files in this commit.', async (_event, id, commit) =>
    gitCommitFiles(await store.rootFor(id), commit))
  handle('git-diff', 'Could not load this diff.', async (_event, id, request) =>
    gitDiff(await store.rootFor(id), request))
  handle('git-prepare-discard', 'Could not review these files for discard.', async (_event, id, paths) =>
    prepareGitDiscard(await store.rootFor(id), paths))
  handle('git-action', 'Could not complete this Git action.', async (event, id, request) => {
    if (typeof id !== 'string') throw new WorkspaceAccessError('Choose a saved project.')
    if (gitMutations.has(id) || transferring.has(event.sender) ||
      [...documentSaves.keys(), ...fileMutations, ...folderMutations].some(key => key.startsWith(id + ':'))) {
      throw new WorkspaceAccessError('Wait for the other project operation to finish.')
    }
    trustedWindow(event)
    const action = request as { kind?: unknown; id?: unknown } | undefined
    const syncRequest = action?.kind === 'sync' ? action.id : undefined
    const sync = action?.kind === 'sync' ? { owner: event.sender, request: String(syncRequest), controller: new AbortController() } : undefined
    if (sync && (typeof syncRequest !== 'string' || !/^[0-9a-f-]{36}$/i.test(syncRequest))) throw new WorkspaceAccessError('Invalid Git synchronization request.')
    gitMutations.add(id)
    if (sync) gitSyncs.set(id, sync)
    try {
      const root = await store.rootFor(id)
      const result = await performGitAction(root, request, target => shell.trashItem(target), sync?.controller.signal)
      if (result.pullRequest) {
        try { await shell.openExternal(result.pullRequest) }
        catch { return { ...result, message: result.message + ' Could not open the GitHub compare page.' } }
      }
      return result
    } finally {
      if (sync && gitSyncs.get(id) === sync) gitSyncs.delete(id)
      gitMutations.delete(id)
    }
  })

  handle('cancel-git-sync', 'Could not stop Git synchronization.', async (event, id, request) => {
    trustedWindow(event)
    if (typeof id !== 'string' || typeof request !== 'string') return
    const sync = gitSyncs.get(id)
    if (sync?.owner === event.sender && sync.request === request) sync.controller.abort()
  })

  handle('copy-path', 'Could not copy this path.', async (event, id, reference, relative) => {
    if (typeof relative !== 'boolean') throw new WorkspaceAccessError('Invalid Explorer path action.')
    const parts = parseProjectReference(reference)
    const selected = await inspectProjectTarget(await store.rootFor(id), parts)
    trustedWindow(event)
    await clipboard.writeText(relative ? parts.join('/') || '.' : selected.target)
  })

  handle('create-entry', 'Could not create this entry.', async (_event, id, parent, name, folder) => {
    if (folderBusy(documentKey(id, parent))) throw new WorkspaceAccessError('Wait for the folder rename to finish.')
    return createProjectEntry(await store.rootFor(id), parent, name, folder)
  })

  handle('document', 'Could not open this text file.', async (_event, id, relative, purpose) => {
    const key = documentKey(id, relative)
    await documentSaves.get(key)?.catch(() => undefined)
    return readProjectDocument(await store.rootFor(id), relative, purpose === 'editor-preview')
  })

  handle('save-document', 'Could not save this file. Your edits were kept.', async (event, id, relative, version, text) => {
    const key = documentKey(id, relative)
    if (documentSaves.has(key) || fileMutations.has(key) || folderBusy(key) || transferring.has(event.sender)) {
      throw new WorkspaceAccessError('A file operation is still running. Try saving again.')
    }
    const running = store.rootFor(id).then(root => {
      trustedWindow(event)
      return saveProjectDocument(root, relative, version, text)
    })
    documentSaves.set(key, running)
    try {
      return await running
    } finally {
      if (documentSaves.get(key) === running) documentSaves.delete(key)
    }
  })

  handle('watch', 'Live Explorer updates are unavailable.', async (event, id, subscription, paths) => {
    if (typeof id !== 'string' || typeof subscription !== 'string' || !subscription || subscription.length > 150) {
      throw new WorkspaceAccessError('Invalid Explorer subscription.')
    }
    const references = watchReferences(paths)
    const owner = event.sender
    let slot = watches.get(owner)
    if (!slot || slot.subscription !== subscription || slot.projectId !== id) {
      stopWatching(owner)
      slot = { projectId: id, subscription, revision: 0 }
      watches.set(owner, slot)
    }
    const current = slot
    const revision = ++current.revision
    if (!current.watcher) {
      const root = await store.rootFor(id)
      if (watches.get(owner) !== current || current.revision !== revision) return
      current.watcher = createProjectWatch(root, (changes, unavailable) => {
        if (watches.get(owner) !== current || owner.isDestroyed() || owner.mainFrame.url !== appUrl) return
        owner.mainFrame.send('tidecode:projects:changed', { projectId: id, subscription, changes, unavailable })
      })
    }
    await current.watcher.update(references)
  })

  handle('unwatch', 'Could not close Explorer updates.', async (event, subscription) => {
    if (watches.get(event.sender)?.subscription === subscription) stopWatching(event.sender)
  })

  // A distinct selection snapshot is owned by the renderer, not arbitrary paths
  // supplied at execution time. Parent selections subsume their descendants.
  handle('capture-entries', 'Could not select these items.', async (event, id, input, slot) => {
    if (typeof id !== 'string' || !Array.isArray(input) || !input.length || input.length > 128 ||
        (slot !== 'clipboard' && slot !== 'mutation' && slot !== 'drag')) throw new WorkspaceAccessError('Select up to 128 project items.')
    const canonical = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value
    const entries = new Map<string, ProjectBatchEntry>()
    for (const item of input) {
      if (!item || typeof item.path !== 'string' || typeof item.folder !== 'boolean') throw new WorkspaceAccessError('Invalid item selection.')
      const parts = parseProjectReference(item.path)
      if (!parts.length || parts.some(part => ['.git','.hg','.svn'].includes(part.toLowerCase()))) throw new WorkspaceAccessError('Project roots and repository metadata cannot be batch-selected.')
      const relative = parts.join('/')
      entries.set(canonical(relative), { path: relative, folder: item.folder })
    }
    const selected = [...entries.values()].filter(item => ![...entries.values()].some(parent => parent.folder && canonical(item.path).startsWith(canonical(parent.path) + '/')))
    const owner = event.sender
    const slots = batches.get(owner) ?? new Map<CaptureSlot, BatchSlot>()
    batches.set(owner, slots)
    const pending: BatchSlot = { token: randomUUID(), projectId: id }
    slots.set(slot, pending)
    if (slot === 'clipboard') await clipboard.write([new ClipboardItem({ [explorerClipboardFormat]: new Blob([pending.token]) })])
    // Invalidate the corresponding single-item ticket as well.
    sources.get(owner)?.delete(slot)
    const root = await store.rootFor(id)
    const files: NonNullable<SourceSlot['file']>[] = []
    for (const entry of selected) {
      files.push(await (entry.folder ? captureProjectFolder(root, entry.path) : captureProjectFile(root, entry.path)))
      if (slots.get(slot) !== pending || batches.get(owner) !== slots) throw new WorkspaceAccessError('The selection changed. Select it again.')
    }
    trustedWindow(event)
    pending.files = files
    return { token: pending.token }
  })

  function selectedBatch(event: IpcMainInvokeEvent, id: unknown, token: unknown, slot: CaptureSlot) {
    const selected = batches.get(event.sender)?.get(slot)
    if (!selected?.files || selected.projectId !== id || selected.token !== token) throw new WorkspaceAccessError('Select the items again.')
    return { selected, files: selected.files }
  }
  async function withBatchLock<T>(event: IpcMainInvokeEvent, id: string, paths: string[], action: (root: string) => Promise<T>) {
    const owner = event.sender
    const branches = [...new Set(paths.map(relative => documentKey(id, relative)))]
    if (transferring.has(owner) || gitMutations.has(id) || branches.some(branch =>
      [...documentSaves.keys(), ...fileMutations, ...folderMutations].some(key => within(key, branch) || within(branch, key)))) {
      throw new WorkspaceAccessError('Wait for the other file operation to finish.')
    }
    branches.forEach(branch => folderMutations.add(branch))
    transferring.add(owner)
    try { const root = await store.rootFor(id); trustedWindow(event); return await action(root) }
    finally { branches.forEach(branch => folderMutations.delete(branch)); transferring.delete(owner) }
  }

  handle('paste-clipboard', 'Could not paste clipboard items.', async (event, id, directory, token) => {
    if (typeof id !== 'string' || (token !== undefined && typeof token !== 'string')) throw new WorkspaceAccessError('Invalid clipboard selection.')
    const parts = parseProjectReference(directory)
    const items = await clipboard.read()
    const selected = batches.get(event.sender)?.get('clipboard')
    if (selected?.files && selected.projectId === id && selected.token === token && await ownsExplorerClipboard(items, selected.token)) {
      return { kind: 'internal' as const }
    }
    if (process.platform !== 'win32') return { kind: 'empty' as const }
    const paths = await readWindowsClipboardFiles(items)
    if (!paths.length) return { kind: 'empty' as const }
    trustedWindow(event)
    const count = await withBatchLock(event, id, [parts.join('/')], root => importDroppedEntries(root, parts.join('/'), paths))
    return { kind: 'imported' as const, count }
  })

  handle('start-native-drag', 'Could not start dragging these items.', async (event, id, token) => {
    if (process.platform !== 'win32' || typeof id !== 'string') throw new WorkspaceAccessError('Native file dragging is currently supported on Windows.')
    const { selected, files } = selectedBatch(event, id, token, 'drag')
    const root = await store.rootFor(id)
    const paths: string[] = []
    for (const file of files) {
      const key = documentKey(id, file.parts.join('/'))
      if (folderBusy(key) || [...documentSaves.keys(), ...fileMutations].some(branch => within(key, branch) || within(branch, key))) {
        throw new WorkspaceAccessError('Wait for the current file operations to finish.')
      }
      paths.push((await inspectCapturedEntry(root, file)).target)
    }
    trustedWindow(event)
    if (batches.get(event.sender)?.get('drag') !== selected) throw new WorkspaceAccessError('The drag selection changed.')
    const icon = await app.getFileIcon(paths[0], { size: 'small' }).catch(() => nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 255), { width: 16, height: 16 }))
    for (const file of files) await inspectCapturedEntry(root, file)
    trustedWindow(event)
    if (batches.get(event.sender)?.get('drag') !== selected) throw new WorkspaceAccessError('The drag selection changed.')
    // Electron's Windows implementation advertises COPY|LINK, never MOVE.
    event.sender.startDrag({ file: paths[0], files: paths, icon })
  })

  handle('transfer-entries', 'The items could not be transferred.', async (event, id, token, directory, move) => {
    if (typeof id !== 'string' || typeof move !== 'boolean') throw new WorkspaceAccessError('Invalid file transfer.')
    const slot = batches.get(event.sender)?.get('drag')?.token === token ? 'drag' : 'clipboard'
    const { selected, files } = selectedBatch(event,id,token,slot)
    if (slot === 'clipboard' && !await ownsExplorerClipboard(await clipboard.read(), selected.token)) throw new WorkspaceAccessError('The clipboard changed. Copy or cut the items again.')
    const parts = parseProjectReference(directory)
    const destinations = files.map(file => [...parts,file.parts.at(-1)!].join('/'))
    const sources = files.map(file => file.parts.join('/'))
    const canonical = (value:string) => process.platform === 'win32' ? value.toLowerCase() : value
    if (files.some((file,index) => file.info.isDirectory() && within(canonical(destinations[index]),canonical(sources[index])) && destinations[index] !== sources[index])) throw new WorkspaceAccessError('A folder cannot be transferred inside itself.')
    if (new Set(destinations.map(canonical)).size !== destinations.length || (move && destinations.some((target,index) => canonical(target)===canonical(sources[index])))) throw new WorkspaceAccessError('Some selected items have the same destination or are already there.')
    return withBatchLock(event,id,[...sources,...destinations],async root => {
      const target=await inspectProjectTarget(root,parts)
      if (!target.info.isDirectory()) throw new WorkspaceAccessError('Choose a destination folder.')
      for (const file of files) await inspectCapturedEntry(root,file)
      for (const [index,destination] of destinations.entries()) {
        if (!move && canonical(destination)===canonical(sources[index])) continue // intentional same-folder duplicate
        const name=destination.split('/').at(-1)!
        try { await lstat(path.join(target.target,name)); throw new WorkspaceAccessError('An item with this name already exists. Nothing was overwritten.') }
        catch(error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      }
      const outcome:ProjectBatchOutcome={completed:[]}
      for (let index=0;index<files.length;index++) {
        const file=files[index], relative=sources[index], folder=file.info.isDirectory()
        let resume: (()=>void)|undefined
        try {
          trustedWindow(event)
          if (batches.get(event.sender)?.get(slot) !== selected) throw new WorkspaceAccessError('The selection changed.')
          const current=await inspectCapturedEntry(root,file)
          if (move) {
            const watcher=watches.get(event.sender)
            if (folder && watcher?.projectId===id) resume=watcher.watcher?.suspendBranch(relative)
            const destination=folder ? await renameProjectFolder(root,file,destinations[index]) : await transferProjectFile(root,file,parts.join('/'),true)
            outcome.completed.push({path:relative,folder,destination})
          } else {
            // Existing staged import publishes an exclusive copy, giving same-folder copies a unique name.
            if (!folder && canonical(destinations[index])!==canonical(relative)) await transferProjectFile(root,file,parts.join('/'),false)
            else await importDroppedEntries(root,parts.join('/'),[current.target],file)
            outcome.completed.push({path:relative,folder})
          }
        } catch(error) { outcome.error=workspaceErrorMessage(error,'Could not transfer the selected item.'); break }
        finally { resume?.() }
      }
      if (move && outcome.completed.length) {
        const completed=new Set(outcome.completed.map(item=>item.path))
        selected.files=files.filter(file=>!completed.has(file.parts.join('/')))
        if (!selected.files.length) batches.get(event.sender)?.delete(slot)
      }
      return outcome
    })
  })

  handle('recycle-entries', 'Could not move these items to the Recycle Bin.', async (event,id,token) => {
    if (typeof id !== 'string' || recycling.has(id)) throw new WorkspaceAccessError('Wait for the other deletion or restore.')
    const { selected, files }=selectedBatch(event,id,token,'mutation')
    const paths=files.map(file=>file.parts.join('/'))
    recycling.add(id)
    try { return await withBatchLock(event,id,paths,async root=>{
      for (const file of files) await inspectCapturedEntry(root,file)
      const outcome:ProjectBatchOutcome={completed:[]}
      const stage=files.length<=8 && files.every(file=>file.info.isFile()) && files.reduce((sum,file)=>sum+file.info.size,0)<=32*1024*1024
      for (const file of files) {
        const relative=file.parts.join('/'),folder=file.info.isDirectory()
        let resume:(()=>void)|undefined
        try {
          trustedWindow(event)
          if (batches.get(event.sender)?.get('mutation')!==selected) throw new WorkspaceAccessError('The selection changed.')
          const watcher=watches.get(event.sender)
          if (folder && watcher?.projectId===id) resume=watcher.watcher?.suspendBranch(relative)
          const recycle=(filename:string)=>{trustedWindow(event);return shell.trashItem(filename)}
          if (stage) await recycleUndo.recycle(id,root,file,recycle,outcome.completed.length>0)
          else { await recycleProjectEntry(root,file,recycle); if (!outcome.completed.length) recycleUndo.forget(id) }
          outcome.completed.push({path:relative,folder})
        } catch(error) { outcome.error=workspaceErrorMessage(error,'Could not recycle the selected item.'); break }
        finally { resume?.() }
      }
      batches.get(event.sender)?.delete('mutation')
      return outcome
    }) } finally { recycling.delete(id) }
  })

  handle('list-undo-entries','Could not inspect the recent deletion.',async(event,id)=>{
    if(typeof id!=='string')throw new WorkspaceAccessError('Choose a saved project.')
    await store.rootFor(id);trustedWindow(event)
    return recycleUndo.lastBatch(id).map(entry=>entry.parts.join('/'))
  })
  handle('undo-recycle-entries','Could not restore the deleted items.',async(event,id,expected)=>{
    if(typeof id!=='string'||recycling.has(id)) throw new WorkspaceAccessError('Wait for the other deletion or restore.')
    const entries=recycleUndo.lastBatch(id)
    if (!entries.length) throw new WorkspaceAccessError('No recent deletion to undo. Use the Windows Recycle Bin for other items.')
    if (!Array.isArray(expected) || expected.length!==entries.length || entries.some((entry,index)=>entry.parts.join('/')!==expected[index])) throw new WorkspaceAccessError('The recent deletion changed. Try Undo again.')
    recycling.add(id)
    try { return await withBatchLock(event,id,entries.map(entry=>entry.parts.join('/')),async root=>{
      const outcome:ProjectBatchOutcome={completed:[]}
      for (const entry of entries) {
        try { const relative=await recycleUndo.undo(id,root,entry,()=>{trustedWindow(event)}); outcome.completed.push({path:relative,folder:false}) }
        catch(error){ outcome.error=workspaceErrorMessage(error,'Could not restore this item.'); break }
      }
      return outcome
    }) } finally { recycling.delete(id) }
  })

  handle('capture', 'Could not select this file for transfer.', async (event, id, relative, slot, folder) => {
    if (typeof id !== 'string' || (slot !== 'clipboard' && slot !== 'drag' && slot !== 'mutation') || (folder !== undefined && (folder !== true || slot === 'drag'))) {
      throw new WorkspaceAccessError('Invalid file transfer.')
    }
    const owner = event.sender
    let current = sources.get(owner)
    if (!current) {
      current = new Map()
      sources.set(owner, current)
    }
    const pending: SourceSlot = { token: randomUUID(), projectId: id }
    current.set(slot, pending)
    if (slot !== 'drag') batches.get(owner)?.delete(slot)
    const root = await store.rootFor(id)
    pending.file = await (folder ? captureProjectFolder(root, relative) : captureProjectFile(root, relative))
    trustedWindow(event)
    if (sources.get(owner) !== current || current.get(slot) !== pending) {
      throw new WorkspaceAccessError('The file selection is no longer active.')
    }
    return { token: pending.token }
  })

  handle('transfer', 'The file could not be transferred.', async (event, id, token, directory, move) => {
    const owner = event.sender
    const slots = sources.get(owner)
    const captured = [slots?.get('clipboard'), slots?.get('drag')].find(source => source?.token === token && source?.projectId === id)
    if (!captured?.file || typeof move !== 'boolean') throw new WorkspaceAccessError('Select a file from the current project first.')
    const key = documentKey(id, captured.file.parts.join('/'))
    if (documentSaves.has(key) || fileMutations.has(key) || folderBusy(key) || folderBusy(documentKey(id, directory))) throw new WorkspaceAccessError('This file has an operation in progress. Try again shortly.')
    if (transferring.has(owner)) throw new WorkspaceAccessError('A file transfer is already running.')
    transferring.add(owner)
    try {
      return await transferProjectFile(await store.rootFor(id), captured.file, directory, move)
    } finally {
      transferring.delete(owner)
    }
  })

  handle('import-drop', 'The dropped items could not be copied.', async (event, id, directory, paths) => {
    const owner = event.sender
    if (transferring.has(owner) || folderBusy(documentKey(id, directory))) {
      throw new WorkspaceAccessError('A file operation is already running. Try the drop again shortly.')
    }
    transferring.add(owner)
    try {
      const root = await store.rootFor(id)
      trustedWindow(event)
      return await importDroppedEntries(root, directory, paths)
    } finally {
      transferring.delete(owner)
    }
  })

  async function mutateCaptured<T>(event: IpcMainInvokeEvent, id: unknown, token: unknown,
    action: (root: string, file: NonNullable<SourceSlot['file']>) => Promise<T>,
  ) {
    const owner = event.sender
    const slots = sources.get(owner)
    const captured = slots?.get('mutation')
    if (!captured?.file || captured.token !== token || captured.projectId !== id) {
      throw new WorkspaceAccessError('Select the file again before changing it.')
    }
    const key = documentKey(id, captured.file.parts.join('/'))
    if (documentSaves.has(key) || fileMutations.has(key) || folderBusy(key) || transferring.has(owner)) {
      throw new WorkspaceAccessError('Wait for the file operation to finish and try again.')
    }
    fileMutations.add(key)
    try {
      const root = await store.rootFor(id)
      trustedWindow(event)
      if (sources.get(owner)?.get('mutation') !== captured) throw new WorkspaceAccessError('The file selection changed. Select it again.')
      const result = await action(root, captured.file)
      if (slots?.get('mutation') === captured) slots.delete('mutation')
      return result
    } finally {
      fileMutations.delete(key)
    }
  }

  handle('rename-file', 'Could not rename this file.', async (event, id, token, name) =>
    mutateCaptured(event, id, token, (root, file) => renameProjectFile(root, file, name)))

  handle('rename-folder', 'Could not move or rename this folder.', async (event, id, token, name, directory) => {
    const owner = event.sender
    const slots = sources.get(owner)
    const slot = directory === undefined ? 'mutation' : 'clipboard'
    const selected = slots?.get(slot)
    const source = selected?.file
    if (!selected || !source?.info.isDirectory() || selected.token !== token || selected.projectId !== id) {
      throw new WorkspaceAccessError('Select the folder again before moving or renaming it.')
    }
    const relative = source.parts.join('/')
    const destination = slot === 'mutation' ? folderRenameDestination(source, name) :
      [...parseProjectReference(directory), source.parts.at(-1)!].join('/')
    if (slot === 'clipboard' && within(destination.toLowerCase(), relative.toLowerCase()) && destination !== relative) {
      throw new WorkspaceAccessError('A folder cannot be moved inside itself.')
    }
    if (destination === relative) return relative
    const branches = [documentKey(id, relative), documentKey(id, destination)]
    if (transferring.has(owner) || gitMutations.has(selected.projectId) || branches.some(branch =>
      [...documentSaves.keys(), ...fileMutations, ...folderMutations].some(key => within(key, branch) || within(branch, key)))) {
      throw new WorkspaceAccessError('Wait for the file operation to finish and try again.')
    }
    branches.forEach(branch => folderMutations.add(branch))
    let resume: (() => void) | undefined
    try {
      const root = await store.rootFor(id)
      trustedWindow(event)
      if (sources.get(owner)?.get(slot) !== selected) throw new WorkspaceAccessError('The folder selection changed. Select it again.')
      const watch = watches.get(owner)
      if (watch?.projectId === id) resume = watch?.watcher?.suspendBranch(relative)
      const renamed = await renameProjectFolder(root, source, destination)
      if (slots?.get(slot) === selected) slots?.delete(slot)
      return renamed
    } finally {
      branches.forEach(branch => folderMutations.delete(branch))
      resume?.()
    }
  })

  handle('recycle-file', 'Could not move this file to the Recycle Bin.', async (event, id, token, confirmedName) =>
    mutateCaptured(event, id, token, async (root, file) => {
      if (confirmedName !== file.parts.at(-1)) throw new WorkspaceAccessError('The confirmed filename does not match.')
      if (typeof id !== 'string' || recycling.has(id)) throw new WorkspaceAccessError('Wait for the other delete or restore to finish.')
      recycling.add(id)
      try {
        await recycleUndo.recycle(id, root, file, filename => {
          trustedWindow(event)
          return shell.trashItem(filename)
        })
      } finally {
        recycling.delete(id)
      }
    }))

  handle('undo-recycle', 'Could not restore the deleted file.', async (event, id) => {
    if (typeof id !== 'string') throw new WorkspaceAccessError('Choose a saved project.')
    if (recycling.has(id)) throw new WorkspaceAccessError('Wait for the other delete or restore to finish.')
    const entry = recycleUndo.last(id)
    if (!entry) {
      throw new WorkspaceAccessError('There is no deletion to undo in this project. Check the Windows Recycle Bin for files deleted earlier.')
    }
    const key = documentKey(id, entry.parts.join('/'))
    if (documentSaves.has(key) || fileMutations.has(key) || folderBusy(key) || transferring.has(event.sender)) {
      throw new WorkspaceAccessError('Wait for the other file operation to finish.')
    }
    recycling.add(id)
    fileMutations.add(key)
    try {
      return await recycleUndo.undo(id, await store.rootFor(id), entry, () => { trustedWindow(event) })
    } finally {
      fileMutations.delete(key)
      recycling.delete(id)
    }
  })
  const terminal = registerTerminalIpc({
    authorize: trustedWindow,
    rootFor: store.rootFor,
    isCurrentRenderer: owner => !owner.isDestroyed() && owner.mainFrame.url === appUrl,
  })
  return { flushWorkspaceState: () => Promise.all([workspaceState.flush(), recycleUndo.dispose()]), closeTerminals: terminal.dispose, rootForProject: store.rootFor, listProjectRoots: store.list }
}
