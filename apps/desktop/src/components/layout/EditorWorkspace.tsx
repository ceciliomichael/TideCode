import { Activity, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, Code, ExternalLink, FileDiff, Eye, Files, FolderOpen, GitBranch, History, Layers, PanelRight, Plus, Search, Settings, SquarePen, Terminal } from 'lucide-react'
import { useEditorProjectFiles } from '../../hooks/useEditorProjectFiles'
import { useNotificationMessage } from '../../hooks/useNotificationMessage'
import { workspaceNotifications } from '../../shared/notifications'
import { NotificationCenter } from './NotificationCenter'
import { useOpenFileReconciliation, type OpenFileProbe } from '../../hooks/useOpenFileReconciliation'
import { useExplorerSelection } from '../../hooks/useExplorerSelection'
import { useExplorerGrammarWarmup } from '../../hooks/useExplorerGrammarWarmup'
import { useProjectDocument } from '../../hooks/useProjectDocument'
import { useTabRetention } from '../../hooks/useTabRetention'
import { tabImageBudget } from '../../shared/tabRetention'
import { documentKey } from '../../shared/documentCache'
import { useWorkspaceEditorModels } from '../../hooks/useWorkspaceEditorModels'
import { filePreviewTabId, useFilePreviewTabs } from '../../hooks/useFilePreviewTabs'
import { useTerminalDecks } from '../../hooks/useTerminalDecks'
import type { UpdateProjectTabs } from '../../hooks/useWorkspaceState'
import { projectAbsolutePath, type DirectoryListing, type WorkspaceProject, type WorkspaceResult } from '../../shared/projectWorkspace'
import { rasterMediaType, sourcePreviewType, type ProjectImage } from '../../shared/projectPreview'
import type { AiTaskModelSelection } from '../../shared/ai'
import type { ProjectTabs, WorkspaceLayout } from '../../shared/workspaceState'
import { ActivityBar } from '../ui/components/activity-bar/ActivityBar'
import { EditorTabs } from '../ui/components/editor-tabs/EditorTabs'
import { FileExplorer, type FileExplorerHandle, type FileExplorerNode } from '../ui/components/file-explorer/FileExplorer'
import { WorkspaceCodeEditor } from './WorkspaceCodeEditor'
import { loadEditorEngine } from '../ui/components/code-editor/editorEngine'
import { Button, IconButton } from '../ui/components/button/Button'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import { Dialog } from '../ui/components/dialog/Dialog'
import { DropdownMenu } from '../ui/components/dropdown-menu/DropdownMenu'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { SidebarResizeHandle } from './SidebarResizeHandle'
import { ExplorerFileActions } from './ExplorerFileActions'
import { WorkspaceFilePreview } from './WorkspaceFilePreview'
import { WorkspaceAssetPreview, type AssetViewState } from './WorkspaceAssetPreview'
import { DiagramTabHost } from '../ui/components/diagram/Diagram'
import type { GalleryDiagram } from '../ui/components/diagram/DiagramGallery'
import { WorkspaceDiagramPreview, type DiagramTabViewState } from './WorkspaceDiagramPreview'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import { WorkspaceSearchPanel } from './WorkspaceSearchPanel'
import { ProjectGitReader } from '../source-control/projectGitReader'
import { SourceControlPanel, type HistoryDiffLabel, type SourceControlViewState } from '../source-control/SourceControlPanel'
import { GitFileDiff } from '../source-control/GitFileDiff'
import { ChatDiffTab, SnapshotChatDiffTab, ChatDiffTabHost, ChatFolderRevealHost } from '../chat/ChatDiffTab'
import { ChatWorkspacePanel, type ChatWorkspaceTool } from './ChatWorkspacePanels'
import type { PreviewFileDiff } from '../chat/FileDiffPreview'
import { ChatDiffSnapshot } from '../chat/chatDiffSnapshot'
import type { GitBranchOperation, GitDiffRequest } from '../../shared/projectGit'
import { BranchPickerDialog } from '../source-control/BranchPickerDialog'
import type { ProjectReplaceRequest, ProjectSearchMatch } from '../../shared/projectWorkspace'
import type { editor as Monaco, IPosition } from 'monaco-editor'
import { getCodeLanguageInfo, resolveCodeLanguage } from '../ui/components/markdown/code/language'
import { TerminalPanel } from './TerminalPanel'
import styles from './EditorWorkspace.module.css'

const sections = [
  { id: 'explorer', label: 'Explorer', icon: <Files size={20} /> },
  { id: 'search', label: 'Search', icon: <Search size={20} /> },
  { id: 'source-control', label: 'Source Control', icon: <GitBranch size={20} /> },
]

const noGitSnapshot = () => undefined
const noGitSubscription = () => () => {}

function explorerGitLabels(snapshot: ReturnType<ProjectGitReader['getSnapshot']>) {
  const labels = new Map<string, 'modified' | 'untracked'>()
  if (snapshot?.kind !== 'repository') return labels
  for (const entries of [snapshot.staged, snapshot.unstaged]) {
    for (const file of entries) {
      const status = file.untracked ? 'untracked' : 'modified'
      let relative = file.path
      for (;;) {
        if (labels.get(relative) !== 'modified') labels.set(relative, status)
        if (!relative) break
        relative = relative.slice(0, Math.max(0, relative.lastIndexOf('/')))
      }
    }
  }
  return labels
}

// Keep visited panel DOM (including scroll/selection) for this project. Activity
// disconnects effects while hidden: no Git polling, search work or tree observers.
function SidebarTab({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active)
  if (active && !visited) setVisited(true)
  if (!visited && !active) return null
  return <Activity mode={active ? 'visible' : 'hidden'}>{children}</Activity>
}

// Colons are not valid workspace segments, so continuation rows cannot collide with a file.
const morePrefix = ':more:'
function NextFolderPage({ folder, load }: { folder: string; load: (id: string) => void }) {
  const marker = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const row = marker.current?.closest('button')
    if (!row) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) load(folder)
    }, { root: row.closest('[data-empty]'), rootMargin: '192px 0px' })
    observer.observe(row)
    return () => observer.disconnect()
  }, [load, folder])
  return <span ref={marker} />
}
interface RecentExplorerEntry { projectId: string; parent: string; relative: string; folder: boolean }

function folderNode(id: string, label: string, directories: Record<string, WorkspaceResult<DirectoryListing>>, loadMore: (id: string) => void,
  recentByParent: ReadonlyMap<string, readonly RecentExplorerEntry[]>, revealPath?: string,
): FileExplorerNode {
  const listing = Object.hasOwn(directories, id) ? directories[id] : undefined
  const children: FileExplorerNode[] = []
  if (listing?.ok) {
    for (const entry of listing.value.entries) {
      const childId = id ? `${id}/${entry.name}` : entry.name
      children.push(entry.kind === 'directory'
        ? folderNode(childId, entry.name, directories, loadMore, recentByParent, revealPath)
        : { id: childId, label: entry.name, get icon() { return <WorkspaceFileIcon filename={entry.name} /> } })
    }
    const recent = recentByParent.get(id)
    if (recent?.length) {
      // The inline creation slot is between folders and files. Keep confirmed
      // entries in that slot after replacing the draft, including during relists.
      // Existing recent files retain their order when another file is created.
      const pinned = new Map(recent.map(entry => [entry.relative, entry]))
      const existing = new Map(children.filter(child => pinned.has(child.id)).map(child => [child.id, child]))
      if (listing.value.limited && revealPath && pinned.has(revealPath) && !existing.has(revealPath)) {
        const entry = pinned.get(revealPath)!
        const name = revealPath.split('/').at(-1)!
        existing.set(revealPath, entry.folder
          ? folderNode(revealPath, name, directories, loadMore, recentByParent, revealPath)
          : { id: revealPath, label: name, get icon() { return <WorkspaceFileIcon filename={name} /> } })
      }
      const unpinned = children.filter(child => !existing.has(child.id))
      const firstFile = unpinned.findIndex(child => child.children === undefined)
      const boundary = firstFile < 0 ? unpinned.length : firstFile
      const recentFolders = recent.filter(entry => entry.folder).reverse().flatMap(entry => existing.get(entry.relative) ?? [])
      const recentFiles = recent.filter(entry => !entry.folder).flatMap(entry => existing.get(entry.relative) ?? [])
      children.splice(0, children.length, ...unpinned.slice(0, boundary), ...recentFolders, ...recentFiles, ...unpinned.slice(boundary))
    }
    if (listing.value.limited) children.push({ id: morePrefix + id, label: 'Load more files', icon: <NextFolderPage key={listing.value.entries.length} folder={id} load={loadMore} /> })
  }
  return { id, label, children }
}

function insertCreationRow(nodes: FileExplorerNode[], draft?: { parent: string; row: FileExplorerNode; pendingRelative?: string }): FileExplorerNode[] {
  if (!draft) return nodes
  return nodes.map(node => {
    if (!node.children) return node
    if (node.id === draft.parent) {
      // A filesystem watcher can discover the just-published item before its
      // create IPC reply. Keep only the naming row until that reply commits.
      const children = draft.pendingRelative ? node.children.filter(child => child.id !== draft.pendingRelative) : node.children
      const firstFile = children.findIndex(child => child.children === undefined)
      const at = firstFile < 0 ? children.length : firstFile
      return { ...node, children: [...children.slice(0, at), draft.row, ...children.slice(at)] }
    }
    return !node.id || draft.parent.startsWith(node.id + '/')
      ? { ...node, children: insertCreationRow(node.children, draft) } : node
  })
}

interface EditorWorkspaceProps {
  revertedDiffs?: import('../../hooks/useMessageEdit').RevertedDiffNotice
  project?: WorkspaceProject
  gitTaskModel: AiTaskModelSelection | null
  hasProjects: boolean
  onProjects: () => void
  onAddProject: () => void
  enabled: boolean
  wordWrap: boolean
  covered: boolean
  onNewChat: () => void
  onSettings: () => void
  onManageUsage?: () => void
  onHistory: () => void
  renderHeader: (actions: ReactNode) => ReactNode
  children: ReactNode
  chatViewActions: ReactNode
  chatTool: ChatWorkspaceTool | null
  chatSourceOpen: boolean
  onSelectChatTool: (tool: ChatWorkspaceTool | null) => void
  onOpenChatSourcePanel: () => void
  onCloseChatSourceTab: (hasDiff: boolean) => void
  onOpenChatDiffPanel: () => void
  onCloseChatDiffPanel: () => void
  layout: WorkspaceLayout
  onLayoutChange: (patch: Partial<WorkspaceLayout>) => void
  projectTabs: ProjectTabs[]
  onChangeProjectTabs: UpdateProjectTabs
}

const startPosition: IPosition = { lineNumber: 1, column: 1 }

function EditorDocumentStatus({ filename, editor, retained }: {
  filename?: string
  editor?: Monaco.IStandaloneCodeEditor
  retained?: IPosition
}) {
  const [live, setLive] = useState<{ editor: Monaco.IStandaloneCodeEditor; position: IPosition }>()
  useLayoutEffect(() => {
    if (!editor) {
      setLive(undefined)
      return
    }
    const update = () => {
      const position = editor.getPosition()
      if (position) setLive({ editor, position })
    }
    const cursor = editor.onDidChangeCursorPosition(update)
    update()
    return () => cursor.dispose()
  }, [editor])
  const position = (editor && live?.editor === editor ? live.position : retained) ?? startPosition
  return <div className={styles.documentStatus} aria-hidden={!filename || undefined}>
    <span className={styles.statusLabel}>{filename && `Ln ${position.lineNumber}, Col ${position.column}`}</span>
    <span className={styles.statusLabel} data-editor-status-language>{filename && getCodeLanguageInfo(undefined, filename).label}</span>
  </div>
}

export function EditorWorkspace({
  project, gitTaskModel, hasProjects, onProjects, onAddProject, enabled, wordWrap, covered, onNewChat, onSettings, onManageUsage, onHistory,
  children, renderHeader, chatViewActions, chatTool, chatSourceOpen, onSelectChatTool, onOpenChatSourcePanel, onCloseChatSourceTab, onOpenChatDiffPanel, onCloseChatDiffPanel,
  layout, onLayoutChange, projectTabs, onChangeProjectTabs, revertedDiffs,
}: EditorWorkspaceProps) {
  const chatDiffOpen = chatTool === 'diff'
  const chatSideOpen = !enabled && chatTool !== null
  const fileSurfaceVisible = enabled || chatSideOpen && chatTool === 'file'
  const sourceKey = project?.id ?? 'none'
  const retainedSource = useTabRetention(!enabled && chatTool === 'source' && chatSourceOpen ? { key: sourceKey, value: sourceKey, bytes: 256 * 1024 } : undefined,
    chatSourceOpen ? new Set([sourceKey]) : new Set<string>())
  const sourceStates = useRef(new Map<string, SourceControlViewState>())
  let sourceState = sourceStates.current.get(sourceKey)
  if (!sourceState) { sourceState = {}; sourceStates.current.set(sourceKey, sourceState) }

  const { editorSection, editorChatOpen: chatOpen } = layout
  const section = enabled ? editorSection : chatTool === 'explorer' || chatTool === 'search' ? chatTool : null
  const [chatNavigationTabs, setChatNavigationTabs] = useState<('explorer' | 'search')[]>([])
  function openChatNavigation(tool: 'explorer' | 'search') {
    setChatNavigationTabs(previous => previous.includes(tool) ? previous : [...previous, tool])
    onSelectChatTool(tool)
  }
  const openExplorer = () => enabled ? onLayoutChange({ editorSection: 'explorer' }) : openChatNavigation('explorer')
  const sidebar = useRef<HTMLDivElement>(null)
  const sidebarId = useId()

  const [breadcrumbReveal, setBreadcrumbReveal] = useState<{ projectId: string; file: string; path: string }>()
  const chatPanel = useRef<HTMLElement>(null)
  const chatId = useId()
  const [chatSideWidth, setChatSideWidth] = useState<number>()
  const chatSideRef = useRef<HTMLDivElement>(null)
  const chatSideId = useId()
  // One stable deck host moves between the Editor and Chat layout slots.
  // Portals preserve the expensive child instances when the UI changes view.
  const [visualHost] = useState(() => { const host = document.createElement('div'); host.className = styles.visualDeckHost; return host })
  const editorVisualSlot = useRef<HTMLDivElement>(null)
  const chatVisualSlot = useRef<HTMLDivElement>(null)
  const visualParking = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const target = (enabled ? editorVisualSlot.current : chatVisualSlot.current) ?? visualParking.current
    if (target && visualHost.parentElement !== target) target.append(visualHost)
  })
  const sidebarWidth = layout.editorSidebarWidth
  const chatWidth = layout.editorChatWidth
  const [confirmReload, setConfirmReload] = useState<{ projectId: string; relative: string }>()
  const workspaceLayout = useRef<HTMLDivElement>(null)
  const [renameLock, setRenameLock] = useState<{ projectId: string; paths: ReadonlySet<string>; descendants: boolean; targets?: {projectId:string;paths:string[]}[] }>()
  const renameLockRef = useRef(renameLock)
  const selectedFile = fileSurfaceVisible && project ? projectTabs.find(tab => tab.projectId === project.id)?.active : null
  const editorModels = useWorkspaceEditorModels(projectTabs, selectedFile && project ? documentKey(project.id, selectedFile) : undefined)
  const terminals = useTerminalDecks(project)
  const terminalVisible = terminals.visible
  const terminalProject = project?.id
  const terminalSlotRef = useRef<HTMLDivElement>(null)
  const terminalSlotId = useId()
  const [stacked, setStacked] = useState(() => window.matchMedia('(max-width: 820px)').matches)
  useLayoutEffect(() => {
    const media = window.matchMedia('(max-width: 820px)')
    const sync = () => setStacked(media.matches)
    sync(); media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  // The same terminal deck stays mounted; only its grid position changes.
  const terminalSide = terminalVisible && !stacked && (enabled ? !chatOpen : !chatSideOpen)
  const [maximizedFor, setMaximizedFor] = useState<{ projectId: string; side: boolean }>()
  const maximized = maximizedFor !== undefined && maximizedFor.projectId === terminalProject && terminalVisible && maximizedFor.side === terminalSide
  if (maximizedFor && !maximized) setMaximizedFor(undefined)

  const [terminalHeight, setTerminalHeight] = useState(260)
  const [terminalBounds, setTerminalBounds] = useState({ minimum: 180, maximum: 620 })

  useLayoutEffect(() => {
    const frame = workspaceLayout.current
    if (!frame || !terminalVisible || terminalSide) return
    const header = enabled ? null : frame.firstElementChild
    function measure() {
      if (!frame?.clientHeight) return
      const available = enabled
        ? frame.clientHeight / (chatOpen && stacked ? 2 : 1)
        : frame.clientHeight - (header?.getBoundingClientRect().height ?? 0)
      const maximum = Math.max(0, Math.min(620, Math.floor(available * 0.78)))
      const minimum = Math.min(180, maximum)
      setTerminalBounds(previous => previous.minimum === minimum && previous.maximum === maximum ? previous : { minimum, maximum })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    if (header) observer.observe(header)
    return () => observer.disconnect()
  }, [chatOpen, enabled, terminalVisible, terminalSide, stacked])

  const resize = { ...terminalBounds, height: Math.min(terminalBounds.maximum, Math.max(terminalBounds.minimum, terminalHeight)),
    onHeight: setTerminalHeight }
  const toggleMaximize = () => setMaximizedFor(maximized || !terminalProject ? undefined : { projectId: terminalProject, side: terminalSide })
  const openProjectId = enabled || chatSideOpen ? project?.id ?? null : null
  const diffProjectId = project?.id ?? null
  const gitReaderProjectId = diffProjectId
  const gitReader = useMemo(() => gitReaderProjectId ? new ProjectGitReader(gitReaderProjectId) : undefined, [gitReaderProjectId])
  const explorerGitSnapshot = useSyncExternalStore(
    gitReader?.subscribe ?? noGitSubscription, gitReader?.getSnapshot ?? noGitSnapshot,
  )
  const gitLabels = useMemo(() => explorerGitLabels(explorerGitSnapshot), [explorerGitSnapshot])
  const [branchPicker, setBranchPicker] = useState<string>()
  const [branchInfo, setBranchInfo] = useState<{ id: string; name: string | null }>()
  const acceptBranch = useCallback((id: string, name: string | null) => {
    setBranchInfo(previous => previous?.id === id && previous.name === name ? previous : { id, name })
  }, [])
  const branchFromPanel = section === 'source-control' || !enabled && chatTool === 'source'
  useEffect(() => {
    const bridge = window.tidecodeProjects
    if (!openProjectId || !bridge || !gitReader || branchFromPanel || covered) return
    let current = true
    let pending = false
    const update = async () => {
      if (pending) return
      pending = true
      try {
        // Explorer and editor tabs display Git status even without an open
        // Source Control panel. Refresh their shared snapshot, not just HEAD.
        const result = await gitReader.read()
        if (!current) return
        if (result.ok) {
          acceptBranch(openProjectId, result.value.kind === 'repository' ? result.value.branch || 'Detached HEAD' : null)
          return
        }
        const fallback = await bridge.gitBranch(openProjectId)
        if (current) acceptBranch(openProjectId, fallback.ok ? fallback.value : null)
      } catch {
        if (current) acceptBranch(openProjectId, null)
      } finally { pending = false }
    }
    const whenVisible = () => { if (document.visibilityState === 'visible') void update() }
    const timer = window.setInterval(whenVisible, 8_000)
    window.addEventListener('focus', whenVisible)
    document.addEventListener('visibilitychange', whenVisible)
    return () => { current = false; clearInterval(timer); window.removeEventListener('focus', whenVisible); document.removeEventListener('visibilitychange', whenVisible) }
  }, [openProjectId, gitReader, branchFromPanel, covered, acceptBranch])
  const branchName = openProjectId && explorerGitSnapshot
    ? explorerGitSnapshot.kind === 'repository' ? explorerGitSnapshot.branch || 'Detached HEAD' : null
    : branchInfo?.id === openProjectId ? branchInfo.name : null
  useEffect(() => {
    if (!enabled || branchPicker !== openProjectId) setBranchPicker(undefined)
  }, [enabled, branchPicker, openProjectId])
  const [settledGitReader, setSettledGitReader] = useState<ProjectGitReader>()
  const gitPaintReady = !gitReader || !window.tidecodeProjects || Boolean(explorerGitSnapshot) ||
    settledGitReader === gitReader
  const gitLabelClass = (file: string) => {
    if (!gitPaintReady) return styles.gitPendingLabel
    const status = gitLabels.get(file)
    return status === 'modified' ? styles.gitModifiedLabel : status === 'untracked' ? styles.gitUntrackedLabel : undefined
  }
  const decorationTimeout = useRef<number | undefined>(undefined)
  const refreshExplorerGit = useCallback((confirmedCreation = false) => {
    if (section !== 'explorer' || !gitReader || !branchName) return
    window.clearTimeout(decorationTimeout.current)
    // Explicit creates have already reached disk. Don't wait for the watcher
    // batch before asking Git, and don't guess that an ignored file is new.
    decorationTimeout.current = window.setTimeout(() => { void gitReader.read().catch(() => undefined) }, confirmedCreation ? 0 : 350)
  }, [section, gitReader, branchName])
  useEffect(() => () => window.clearTimeout(decorationTimeout.current), [refreshExplorerGit])

  // Start one shared Git read in parallel with the folder and editor reads.
  useEffect(() => {
    if (!gitReader || !window.tidecodeProjects) return
    let active = true
    void gitReader.read(false, true).then(result => {
      if (active && result.ok) acceptBranch(gitReader.projectId,
        result.value.kind === 'repository' ? result.value.branch || 'Detached HEAD' : null)
    }).catch(() => undefined).finally(() => {
      if (active) setSettledGitReader(gitReader)
    })
    return () => { active = false }
  }, [gitReader, acceptBranch])

  function lockRename(source: string, destination: string, descendants = false) { return lockPaths([source,destination],descendants) }
  function lockPaths(paths: string[], descendants = false) {
    if (!openProjectId || renameLockRef.current) return undefined
    const next = { projectId: openProjectId, paths: new Set(paths), descendants }
    renameLockRef.current = next
    setRenameLock(next)
    return () => {
      if (renameLockRef.current !== next) return
      renameLockRef.current = undefined
      setRenameLock(undefined)
    }
  }
  const [allDiagramTabs, setDiagramTabs] = useState<{ id: string; label: string; projectId: string | null; entries: GalleryDiagram[]; state: DiagramTabViewState; bytes: number }[]>([])
  const [activeDiagramId, setActiveDiagram] = useState<string>()
  const diagramTabs = allDiagramTabs.filter(tab => tab.projectId === openProjectId)
  const activeDiagram = diagramTabs.some(tab => tab.id === activeDiagramId) ? activeDiagramId : undefined
  const selectedDiagram = fileSurfaceVisible && !maximized ? diagramTabs.find(tab => tab.id === activeDiagram) : undefined
  const retainedDiagrams = useTabRetention(selectedDiagram ? { key: selectedDiagram.id, value: selectedDiagram, bytes: selectedDiagram.bytes } : undefined,
    new Set(allDiagramTabs.map(tab => tab.id)))
  const [diffTabs, setDiffTabs] = useState<({ id: string; hideUnchanged?: boolean } & (
    { kind: 'git'; projectId: string; request: GitDiffRequest; historyLabel?: HistoryDiffLabel } |
    { kind: 'chat'; projectId: string | null; callId: string; file: ChatDiffSnapshot | PreviewFileDiff; proposed?: boolean }
  ))[]>([])
  const [activeDiff, setActiveDiff] = useState<string>()
  const visibleDiffTabs = diffTabs.filter(tab => tab.projectId === diffProjectId)
  const activeDiffTab = enabled || chatDiffOpen ? visibleDiffTabs.find(tab => tab.id === activeDiff) ?? (!enabled ? visibleDiffTabs.at(-1) : undefined) : undefined
  const selectedDiff = (enabled && !maximized || !enabled && chatDiffOpen) ? activeDiffTab : undefined
  useEffect(() => {
    // Compact descriptors even when an oversized warm viewer was evicted
    // before it could observe its inactive state.
    for (const tab of diffTabs) if (tab.kind === 'chat' && tab.file instanceof ChatDiffSnapshot && tab.id !== selectedDiff?.id) void tab.file.compact()
  }, [diffTabs, selectedDiff?.id])
  const diffStates = useRef(new Map<string, { current?: Monaco.IDiffEditorViewState | null }>())
  const [diffBytes, setDiffBytes] = useState<Record<string, number>>({})
  const reportDiffBytes = useCallback((id: string, bytes: number) => setDiffBytes(previous => previous[id] === bytes ? previous : { ...previous, [id]: bytes }), [])
  const retainedDiffs = useTabRetention(selectedDiff ? { key: selectedDiff.id, value: selectedDiff.id,
    bytes: diffBytes[selectedDiff.id] ?? (selectedDiff.kind === 'chat' ? (selectedDiff.file instanceof ChatDiffSnapshot ? selectedDiff.file.viewerBytes : 512 * 1024 + (selectedDiff.file.oldContent.length + selectedDiff.file.newContent.length) * 16) : 512 * 1024) } : undefined,
    new Set(diffTabs.map(tab => tab.id)), undefined, selectedDiff?.id, diffBytes)
  function diffStateFor(id: string) {
    let state = diffStates.current.get(id)
    if (!state) { state = {}; diffStates.current.set(id, state) }
    return state
  }
  const foldDiffContext = activeDiffTab?.hideUnchanged ?? true
  const diffFilePath = (tab: typeof diffTabs[number]) => tab.kind === 'git' ? tab.request.path : tab.file.filename
  const checkMissingFiles = useRef<(id: string) => void>(() => undefined)
  const openWatchPaths = diffProjectId ? [
    ...(projectTabs.find(session => session.projectId === diffProjectId)?.tabs ?? []),
    ...visibleDiffTabs.map(diffFilePath),
  ] : []
  const watchProjectId = openProjectId ?? (openWatchPaths.length ? diffProjectId : null)
  const { directories, expanded, loadMore, tabs, active, content, image, openFile, closeFile, toggleFolder, expandFolder, expandToEntry, root, treeReady, revealPath, retry, fileMoved,
    entryCreated, fileRecycled, fileRestored, documentSaved, reloadDocument, invalidateDocuments, invalidateDirectories, invalidateEntryPaths, beginExplorerBatch, finishExplorerBatch, notice: explorerNotice, watchError } = useEditorProjectFiles(
    openProjectId, section === 'explorer', projectTabs, onChangeProjectTabs, refreshExplorerGit, fileSurfaceVisible && !activeDiagram && !activeDiffTab && !maximized,
    watchProjectId, openWatchPaths, id => checkMissingFiles.current(id),
  )
  useNotificationMessage('Files', explorerNotice, 'warning', openProjectId ?? undefined, project?.name)
  useNotificationMessage('Files', watchError, 'warning', openProjectId ?? undefined, project?.name)
  useNotificationMessage('Files', content && !content.ok ? content.message : undefined, 'error', openProjectId ?? undefined, active)
  useExplorerGrammarWarmup(directories)
  const previews = useFilePreviewTabs(openProjectId, tabs, active)
  const [rasterPages, setRasterPages] = useState<ReadonlyMap<string, string>>(() => new Map())
  const rasterPageKey = (source: string) => JSON.stringify([openProjectId, source])
  const rasterPath = (source: string) => rasterPages.get(rasterPageKey(source)) ?? source
  function setRasterPage(source: string, path: string) {
    setRasterPages(previous => {
      const key = rasterPageKey(source)
      if (previous.get(key) === path || (path === source && !previous.has(key))) return previous
      const updated = new Map(previous)
      if (path === source) updated.delete(key)
      else updated.set(key, path)
      return updated
    })
  }
  function activateDiff(id: string) { setActiveDiff(id) }
  const diffPath = activeDiffTab?.kind === 'git' ? activeDiffTab.request.path : activeDiffTab?.file.filename
  const breadcrumbFile = diffPath ?? active
  function openGitDiff(request: GitDiffRequest, historyLabel?: HistoryDiffLabel) {
    if (!diffProjectId) return
    const id = 'git-diff:' + JSON.stringify([diffProjectId, request])
    setDiffTabs(previous => previous.some(tab => tab.id === id) ? previous : [...previous, { kind: 'git', id, projectId: diffProjectId, request, historyLabel }])
    setActiveDiagram(undefined)
    previews.deselect()
    activateDiff(id)
    if (!enabled) onOpenChatDiffPanel()
  }
  function openChatDiff(callId: string, file: PreviewFileDiff, proposed = false) {
    const id = 'chat-diff:' + JSON.stringify([diffProjectId, callId])
    setDiffTabs(previous => previous.some(tab => tab.id === id) ? previous : [...previous, { kind: 'chat', id, projectId: diffProjectId, callId, file: proposed ? file : new ChatDiffSnapshot(file), proposed }])
    setActiveDiagram(undefined)
    previews.deselect()
    activateDiff(id)
    if (!enabled) onOpenChatDiffPanel()
  }
  const closeDiagram = useCallback((id: string) => {
    setDiagramTabs(current => current.some(tab => tab.id === id) ? current.filter(tab => tab.id !== id) : current)
    setActiveDiagram(current => current === id ? undefined : current)
  }, [])
  const openDiagram = useCallback((id: string, label: string, entries?: GalleryDiagram[]) => {
    if (!entries?.length) return
    const bytes = 512 * 1024 + JSON.stringify(entries.map(({ model, layout }) => [model, layout])).length * 12
    setDiagramTabs(current => current.some(tab => tab.id === id) ? current : [...current, {
      id, label, entries, projectId: openProjectId, bytes, state: { selected: id, zoom: 'fit', camera: {} },
    }])
    setActiveDiagram(id)
    setActiveDiff(undefined)
    if (!enabled) onSelectChatTool('file')
  }, [openProjectId, enabled, onSelectChatTool])
  const diagramHost = useMemo(() => ({ detached: true, target: null, open: openDiagram, close: closeDiagram }), [closeDiagram, openDiagram])
  const explorerNavigation = useRef<FileExplorerHandle>(null)
  const [editorFocusRequest, setEditorFocusRequest] = useState<{ projectId: string; path: string }>()
  const revealEntry = (id: string, focus?: boolean) => explorerNavigation.current?.reveal(id, focus)
  const [tabHighlight, setTabHighlight] = useState<{ projectId: string; path: string }>()
  const pendingTabReveal = useRef<typeof tabHighlight>(undefined)
  const [recentEntries, setRecentEntries] = useState<RecentExplorerEntry[]>([])
  const recentByParent = useMemo(() => {
    const byParent = new Map<string, RecentExplorerEntry[]>()
    for (const entry of recentEntries) {
      if (entry.projectId !== openProjectId) continue
      const siblings = byParent.get(entry.parent)
      if (siblings) siblings.push(entry)
      else byParent.set(entry.parent, [entry])
    }
    return byParent
  }, [recentEntries, openProjectId])
  const tree = useMemo(() => treeReady && project && root?.ok ? [folderNode('', project.name, directories, loadMore, recentByParent, revealPath)] : [],
    [treeReady, project, root, directories, loadMore, recentByParent, revealPath])
  const explorerStarting = Boolean(project && (!root || (root.ok && (!treeReady || !gitPaintReady))))
  const selection = useExplorerSelection({ projectId: openProjectId, tree, expanded, active, toggleFolder, revealEntry })
  useEffect(() => {
    if (!tabHighlight || covered) return
    function clearAway(event: Event) {
      if (!(event.target instanceof Element) ||
          !event.target.closest('[data-workspace-editor]') || !workspaceLayout.current?.contains(event.target)) {
        pendingTabReveal.current = undefined
        setTabHighlight(undefined)
      }
    }
    document.addEventListener('pointerdown', clearAway, true)
    document.addEventListener('focusin', clearAway, true)
    return () => {
      document.removeEventListener('pointerdown', clearAway, true)
      document.removeEventListener('focusin', clearAway, true)
    }
  }, [tabHighlight, covered])
  useLayoutEffect(() => {
    const target = pendingTabReveal.current
    if (!target || target.projectId !== openProjectId || section !== 'explorer' || explorerStarting) return
    if (explorerNavigation.current?.reveal(target.path)) pendingTabReveal.current = undefined
  }, [tree, expanded, explorerStarting, openProjectId, section, tabHighlight])

  function highlightTabFile(path: string) {
    if (!openProjectId || section !== 'explorer') return
    selection.select(path)
    if (!expandToEntry(path, false)) return
    const next = { projectId: openProjectId, path }
    pendingTabReveal.current = next
    setTabHighlight(next)
  }
  const [approvalFolderReveal, setApprovalFolderReveal] = useState<{ projectId: string; path: string }>()
  function revealApprovalFolder(path: string) {
    if (!openProjectId) return
    if (section !== 'explorer') openExplorer()
    if (expandToEntry(path, true)) setApprovalFolderReveal({ projectId: openProjectId, path })
  }
  useLayoutEffect(() => {
    if (!approvalFolderReveal) return
    if (approvalFolderReveal.projectId !== openProjectId || section !== 'explorer') {
      setApprovalFolderReveal(undefined)
      return
    }
    if (explorerNavigation.current?.reveal(approvalFolderReveal.path, true)) {
      selection.select(approvalFolderReveal.path)
      setApprovalFolderReveal(undefined)
    }
  }, [approvalFolderReveal, openProjectId, section, tree, expanded])
  function revealBreadcrumb(path: string, folder: boolean) {
    if (!openProjectId || !breadcrumbFile) return
    if (section !== 'explorer') openExplorer()
    if (!expandToEntry(path, folder)) return
    selection.select(path)
    setBreadcrumbReveal({ projectId: openProjectId, file: breadcrumbFile, path })
  }
  useLayoutEffect(() => {
    if (!breadcrumbReveal) return
    if (breadcrumbReveal.projectId !== openProjectId || breadcrumbReveal.file !== breadcrumbFile || section !== 'explorer') {
      setBreadcrumbReveal(undefined)
      return
    }
    if (explorerNavigation.current?.reveal(breadcrumbReveal.path)) setBreadcrumbReveal(undefined)
  }, [breadcrumbFile, breadcrumbReveal, openProjectId, section, tree, expanded])

  function selectFile(id: string) {
    if (!rasterMediaType(id)) void loadEditorEngine().catch(() => undefined)
    setSearchJump(undefined)
    setActiveDiagram(undefined)
    setActiveDiff(undefined)
    previews.deselect()
    selection.select(id)
    openFile(id)
    if (!enabled) onSelectChatTool('file')
  }
  function selectFolder(id: string) {
    selection.select(id)
    toggleFolder(id)
  }
  const file = useProjectDocument({ projectId: openProjectId, active, document: content?.ok ? content.value : undefined,
    onSaved: documentSaved, onClose: id => {
      const preview = previews.tabs.find(tab => tab.source === id)
      previews.close(id); setRasterPage(id, id); selection.replace(id); closeFile(id)
      selectNextAfterClose(preview ? [id, filePreviewTabId(preview)] : [id])
    }, onOpen: selectFile, onReload: () => { reloadDocument(); if (openProjectId) checkMissingFiles.current(openProjectId) } })
  const aiMutationLock=useRef<{id:string;lock:NonNullable<typeof renameLock>}|undefined>(undefined)
  const aiDraftGuard=useRef(file.hasProjectDraft)
  const explorerBatch=useRef({beginExplorerBatch,finishExplorerBatch})
  const refreshWorkspaceChanges = useCallback((id: string, paths?: string[]) => {
    invalidateDocuments(id, paths ?? tabs)
    invalidateEntryPaths(id, paths)
    checkMissingFiles.current(id)
    if (openProjectId === id) refreshExplorerGit(true)
  }, [invalidateDocuments, invalidateEntryPaths, tabs, openProjectId, refreshExplorerGit])
  const aiChanged = useRef((id: string, paths: string[]) => refreshWorkspaceChanges(id, paths))
  useLayoutEffect(() => {
    aiDraftGuard.current = file.hasProjectDraft
    explorerBatch.current = {beginExplorerBatch,finishExplorerBatch}
    aiChanged.current = refreshWorkspaceChanges
  }, [file.hasProjectDraft, refreshWorkspaceChanges, beginExplorerBatch, finishExplorerBatch])
  useEffect(()=>{
    const bridge=window.tidecodeAi
    if(!bridge?.onMutationGuard)return
    const unlock=(id:string)=>{
      explorerBatch.current.finishExplorerBatch(id)
      if(aiMutationLock.current?.id!==id)return
      const lock=aiMutationLock.current.lock
      aiMutationLock.current=undefined
      if(renameLockRef.current===lock){renameLockRef.current=undefined;setRenameLock(undefined);for(const target of lock.targets??[lock])checkMissingFiles.current(target.projectId)}
    }
    const guard=bridge.onMutationGuard(request=>{
      const targets=request.targets??[{projectId:request.projectId,paths:request.paths}]
      if(renameLockRef.current||targets.some(target=>aiDraftGuard.current(target.projectId,target.paths.includes('')?undefined:target.paths,request.folder)))return false
      const lock={projectId:request.projectId,paths:new Set(request.paths),descendants:request.folder,targets}
      aiMutationLock.current={id:request.id,lock};renameLockRef.current=lock;setRenameLock(lock)
      if(request.batch)for(const target of targets)explorerBatch.current.beginExplorerBatch(request.id,target.projectId,target.paths)
      return true
    })
    const release=bridge.onMutationGuardRelease(unlock)
    const changed=bridge.onWorkspaceChanged((id,paths)=>aiChanged.current(id,paths))
    return ()=>{guard();release();changed();if(aiMutationLock.current)unlock(aiMutationLock.current.id)}
  },[])
  const hasGitDraft = (paths?: readonly string[]) => !!project && file.hasProjectDraft(project.id, paths)
  function refreshAfterGit(paths?: string[]) {
    if (diffProjectId) refreshWorkspaceChanges(diffProjectId, paths)
  }
  async function switchGitBranch(operation: GitBranchOperation) {
    const id = openProjectId
    const bridge = window.tidecodeProjects
    const unavailable = (message: string) => {
      workspaceNotifications.publish({ source: 'Source Control', severity: 'warning', message, scope: id ?? undefined, context: project?.name })
      return { ok: false as const, message }
    }
    if (!id || !bridge || !gitReader) return unavailable('Choose a project first.')
    if (file.hasProjectDraft(id)) return unavailable('Finish saving your editor changes before switching branches.')
    const unlock = lockPaths([''], true)
    if (!unlock) return unavailable('Wait for the current file operation to finish.')
    try {
      const result = await bridge.gitAction(id, operation)
      workspaceNotifications.publish({ source: 'Source Control', severity: result.ok ? 'success' : 'error',
        message: result.ok ? result.value.message : result.message, scope: id, context: project?.name })
      if (result.ok) {
        acceptBranch(id, result.value.branch ?? 'Detached HEAD')
        const removed = new Set(diffTabs.filter(tab => tab.projectId === id && tab.kind === 'git' && tab.request.kind !== 'commit').map(tab => tab.id))
        setDiffTabs(previous => previous.filter(tab => !removed.has(tab.id)))
        for (const key of removed) diffStates.current.delete(key)
        setDiffBytes(previous => {
          if (!removed.size) return previous
          const next = { ...previous }
          for (const key of removed) delete next[key]
          return next
        })
        setActiveDiff(previous => previous && removed.has(previous) ? undefined : previous)
        selectNextAfterClose([...removed])
      }
      // Even a failed command can have reached disk before reporting an error.
      refreshWorkspaceChanges(id)
      await gitReader.read(true).catch(() => undefined)
      return result
    } catch {
      return unavailable('Could not switch branches.')
    } finally { unlock() }
  }
  async function applyProjectReplace(request: ProjectReplaceRequest, paths: string[]) {
    const projectId = openProjectId
    const bridge = window.tidecodeProjects
    if (!projectId || !bridge) return { ok: false as const, message: 'Choose a project to replace text.' }
    if (renameLockRef.current) return { ok: false as const, message: 'Wait for the current file operation to finish.' }
    const dirty = paths.find(path => file.isDirty(path))
    if (dirty) return { ok: false as const, message: 'Save or resolve your edits in ' + dirty + ' before replacing.' }
    const lock = { projectId, paths: new Set(paths), descendants: false }
    renameLockRef.current = lock
    setRenameLock(lock)
    try {
      const result = await bridge.replaceProjectMatches(projectId, request)
      if (result.ok) invalidateDocuments(projectId, result.value.changed)
      return result
    } finally {
      if (renameLockRef.current === lock) {
        renameLockRef.current = undefined
        setRenameLock(undefined)
      }
    }
  }

  function fileLocked(relative: string, lock = renameLock) {
    const canonical=(value:string)=>navigator.userAgent.includes('Windows')?value.toLowerCase():value
    if(!lock)return false
    const paths=lock.targets?lock.targets.find(target=>target.projectId===openProjectId)?.paths:lock.projectId===openProjectId?[...lock.paths]:undefined
    return paths?.some(path => !path||canonical(relative) === canonical(path) || (lock.descendants && canonical(relative).startsWith(canonical(path) + '/')))??false
  }
  const [searchJump, setSearchJump] = useState<{ projectId: string; match: ProjectSearchMatch }>()
  const [searchEditor, setSearchEditor] = useState<{ projectId: string | null; path: string; editor: Monaco.IStandaloneCodeEditor }>()
  useEffect(() => {
    if (!searchJump || searchJump.projectId !== openProjectId || searchJump.match.path !== active ||
      searchEditor?.projectId !== openProjectId || searchEditor?.path !== active) return
    const editor = searchEditor.editor
    const model = editor.getModel()
    if (!model) return
    const { line, column, length } = searchJump.match
    const range = model.validateRange({ startLineNumber: line, endLineNumber: line, startColumn: column, endColumn: column + length })
    editor.setSelection(range)
    editor.revealRangeInCenterIfOutsideViewport(range)
    editor.focus()
    setSearchJump(undefined)
  }, [active, openProjectId, searchEditor, searchJump])
  function openSearchMatch(match: ProjectSearchMatch) {
    if (!openProjectId) return
    selectFile(match.path)
    setSearchJump({ projectId: openProjectId, match })
  }
  const renamingActive = Boolean(active && fileLocked(active))
  const isRaster = Boolean(active && rasterMediaType(active))
  const sourceVisible = fileSurfaceVisible && !previews.active && !activeDiagram && !activeDiffTab && !maximized
  const visibleWordWrap = useRef(wordWrap)
  useLayoutEffect(() => {
    if (covered) return
    const changed = visibleWordWrap.current !== wordWrap
    visibleWordWrap.current = wordWrap
    if (changed && sourceVisible && searchEditor?.projectId === openProjectId && searchEditor.path === active) {
      // Monaco accepts option changes while Settings covers the workspace, but
      // the virtual lines can stay stale until the next explicit layout/paint.
      searchEditor.editor.layout()
      searchEditor.editor.render(true)
    }
  }, [covered, wordWrap, sourceVisible, searchEditor, openProjectId, active])
  useLayoutEffect(() => {
    if (!editorFocusRequest) return
    if (editorFocusRequest.projectId !== openProjectId || editorFocusRequest.path !== active || !sourceVisible || isRaster) {
      setEditorFocusRequest(undefined)
    } else if (searchEditor?.projectId === openProjectId && searchEditor?.path === active) {
      searchEditor.editor.focus()
      setEditorFocusRequest(undefined)
    } else if (content && !content.ok) {
      setEditorFocusRequest(undefined)
    }
  }, [active, content, editorFocusRequest, isRaster, openProjectId, searchEditor, sourceVisible])
  const breadcrumbPath = diffPath ?? previews.active?.path ?? (active && isRaster ? rasterPath(active) : active)
  const largePreview = Boolean(content?.ok && content.value.largePreview && file.readOnlyReason)
  const previewKind = !largePreview && active && file.text !== undefined ? sourcePreviewType(active) : undefined
  const previewId = openProjectId && active ? openProjectId + ':' + active : undefined
  type PreviewSurface = { projectId: string; source: string; path: string; kind: 'raster' | 'svg' | 'markdown'; text?: string; image?: WorkspaceResult<ProjectImage> }
  const previewKey = (id: string, type: string, source: string) => JSON.stringify([id, type, source])
  const previewKeys = new Set([
    ...projectTabs.flatMap(tab => tab.tabs.filter(path => rasterMediaType(path)).map(path => previewKey(tab.projectId, 'raster', path))),
    ...previews.allTabs.filter(tab => projectTabs.some(project => project.projectId === tab.projectId && project.tabs.includes(tab.source))).map(tab => previewKey(tab.projectId, tab.kind, tab.source)),
  ])
  const [previewWeights, setPreviewWeights] = useState<Record<string, number>>({})
  const assetStates = useRef(new Map<string, AssetViewState>())
  const markdownStates = useRef(new Map<string, { top: number }>())
  const [anchors, setAnchors] = useState<Record<string, { anchor: string; request: number }>>({})
  const previewError = previews.active && content && !content.ok ? content.message : undefined
  if (previewError && previews.active) previewKeys.delete(previewKey(previews.active.projectId, previews.active.kind, previews.active.source))
  const activePreview = fileSurfaceVisible && !maximized && !activeDiagram && !activeDiffTab && !largePreview && !previewError && openProjectId && active
    ? previews.active ? { projectId: openProjectId, source: previews.active.source, path: previews.active.path, kind: previews.active.kind, text: file.text } as PreviewSurface
      : isRaster ? { projectId: openProjectId, source: active, path: rasterPath(active), kind: 'raster', image: root && !root.ok ? root : image } as PreviewSurface : undefined
    : undefined
  const activePreviewKey = activePreview ? previewKey(activePreview.projectId, activePreview.kind, activePreview.source) : undefined
  const readyPreview = activePreview && activePreviewKey && (activePreview.kind !== 'markdown' || activePreview.text !== undefined)
    ? { key: activePreviewKey, value: activePreview, bytes: previewWeights[activePreviewKey] ?? (64 * 1024 + (activePreview.text?.length ?? 0) * 16 + (activePreview.image?.ok ? activePreview.image.value.bytes.byteLength : 0)) } : undefined
  const retainedPreviews = useTabRetention<PreviewSurface>(readyPreview, previewKeys, tabImageBudget, activePreviewKey, previewWeights,
    (oldValue, nextValue) => ({ ...nextValue, image: nextValue.image ?? oldValue.image, text: nextValue.text ?? oldValue.text }))
  function assetStateFor(key: string) {
    let state = assetStates.current.get(key)
    if (!state) { state = { camera: {} }; assetStates.current.set(key, state) }
    return state
  }
  function markdownStateFor(key: string) {
    let state = markdownStates.current.get(key)
    if (!state) { state = { top: 0 }; markdownStates.current.set(key, state) }
    return state
  }
  useLayoutEffect(() => {
    for (const key of assetStates.current.keys()) if (!previewKeys.has(key)) assetStates.current.delete(key)
    for (const key of markdownStates.current.keys()) if (!previewKeys.has(key)) markdownStates.current.delete(key)
    const closedWeights = Object.keys(previewWeights).filter(key => !previewKeys.has(key))
    if (closedWeights.length) setPreviewWeights(previous => {
      const next = { ...previous }; for (const key of closedWeights) delete next[key]; return next
    })
    const closedAnchors = Object.keys(anchors).filter(key => !previewKeys.has(key))
    if (closedAnchors.length) setAnchors(previous => { const next = { ...previous }; for (const key of closedAnchors) delete next[key]; return next })
  })
  function openMarkdownPath(path: string, anchor?: string) {
    selectFile(path)
    if (sourcePreviewType(path) === 'markdown' && openProjectId) {
      previews.show(path)
      if (anchor) setAnchors(previous => { const key = previewKey(openProjectId, 'markdown', path); return { ...previous, [key]: { anchor, request: (previous[key]?.request ?? 0) + 1 } } })
    }
  }

  const knownSourceLanguage = active && resolveCodeLanguage(undefined, active) !== 'text'
  const statusFile = !isRaster && !previews.active && !activeDiagram && !activeDiffTab && !maximized &&
    (file.text !== undefined || (!content && knownSourceLanguage && (!root || root.ok))) ? active : undefined

  function toggleFilePreview(event: KeyboardEvent<HTMLElement>) {
    if (activeDiagram || activeDiffTab || !previewKind || !active) return
    if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || !event.ctrlKey || !event.shiftKey ||
        event.metaKey || event.altKey || event.key.toLowerCase() !== 'v') return
    event.preventDefault()
    event.stopPropagation()
    if (previews.active?.kind === 'markdown') {
      previews.deselect()
      requestAnimationFrame(() => workspaceLayout.current?.querySelector<HTMLButtonElement>(
        '[aria-label="Open files"] [data-tab-id][aria-pressed="true"]',
      )?.focus({ preventScroll: true }))
    } else if (!previews.active) {
      previews.show(active, true)
    }
  }
  const pendingSource = <div className={styles.sourceLoading} data-source-loading role="status" aria-label="Opening file" />
  const hasOpenFiles = tabs.length > 0 || diagramTabs.length > 0 || visibleDiffTabs.length > 0
  function selectEditorTab(id: string) {
    setEditorFocusRequest(undefined)
    if ((id.startsWith('git-diff:') || id.startsWith('chat-diff:'))) {
      setActiveDiagram(undefined); previews.deselect(); activateDiff(id); if (!enabled) onOpenChatDiffPanel(); return
    }
    setActiveDiff(undefined)
    if (!enabled) onSelectChatTool('file')
    if (id.startsWith('diagram-preview:')) {
      setTabHighlight(undefined); pendingTabReveal.current = undefined
      setActiveDiagram(id.slice('diagram-preview:'.length)); return
    }
    setActiveDiagram(undefined)
    const preview = previews.tabs.find(tab => filePreviewTabId(tab) === id)
    if (!preview) {
      selectFile(id)
      if (openProjectId && !rasterMediaType(id)) setEditorFocusRequest({ projectId: openProjectId, path: id })
      return
    }
    selection.select(preview.source)
    if (preview.source !== active) openFile(preview.source)
    previews.show(preview.source)
  }
  const diffTabItems = visibleDiffTabs.map(tab => {
              const path = tab.kind === 'git' ? tab.request.path : tab.file.filename
              const label = path.split('/').at(-1) ?? path
              const labelKind = tab.kind === 'chat' ? (tab.proposed ? 'proposed' : 'chat') : tab.request.kind === 'commit' ? tab.request.commit.slice(0, 7) : tab.request.kind
              const history = tab.kind === 'git' && tab.request.kind === 'commit' ? tab.historyLabel : undefined
              const beforeName = history?.beforePath.split('/').at(-1)
              const comparison = history ? `${beforeName} (${history.beforeCommit?.slice(0, 7) ?? 'Empty'}) ↔ ${label} (${labelKind})` : tab.kind === 'chat' && tab.proposed ? label + ' (proposed)' : label
              const fullComparison = history && tab.kind === 'git' && tab.request.kind === 'commit'
                ? `${history.beforePath} (${history.beforeCommit?.slice(0, 7) ?? 'Empty'}) ↔ ${path} (${tab.request.commit.slice(0, 7)})`
                : undefined
              return { id: tab.id, label: comparison, accessibleLabel: label + ' (' + labelKind + ' diff)',
                labelClassName: tab.kind === 'git' && tab.request.kind !== 'commit' ? gitLabelClass(path) : undefined,
                tooltip: fullComparison ?? (tab.kind === 'git' ? projectAbsolutePath(project, path) : path) + ' (' + labelKind + ' diff)', icon: <FileDiff size={14} aria-hidden="true" /> }
            })
  const selectedEditorTab = !enabled && chatTool === 'source' ? 'chat-source-control' : !enabled && (chatTool === 'explorer' || chatTool === 'search') ? 'chat-' + chatTool : !enabled && !fileSurfaceVisible && !chatDiffOpen ? undefined : activeDiffTab?.id ?? (activeDiagram ? 'diagram-preview:' + activeDiagram : previews.active ? filePreviewTabId(previews.active) : active)
  function selectNextAfterClose(closed: string[]) {
    if (!selectedEditorTab || !closed.includes(selectedEditorTab)) return
    const order = [...tabs.flatMap(id => {
      const preview = previews.tabs.find(tab => tab.source === id)
      return preview ? [id, filePreviewTabId(preview)] : [id]
    }), ...diagramTabs.map(tab => 'diagram-preview:' + tab.id), ...visibleDiffTabs.map(tab => tab.id)]
    const index = order.indexOf(selectedEditorTab)
    const next = order.slice(index + 1).find(id => !closed.includes(id)) ?? order.slice(0, index).reverse().find(id => !closed.includes(id))
    if (next) selectEditorTab(next)
    else if (!enabled) onSelectChatTool(chatNavigationTabs.at(-1) ?? (chatSourceOpen ? 'source' : null))
  }
  function closeEditorTab(id: string) {
    if ((id.startsWith('git-diff:') || id.startsWith('chat-diff:'))) {
      setDiffTabs(current => current.filter(tab => tab.id !== id))
      diffStates.current.delete(id)
      setDiffBytes(current => { const next = { ...current }; delete next[id]; return next })
      setActiveDiff(current => current === id ? undefined : current)
      selectNextAfterClose([id])
      if (!enabled && chatDiffOpen && visibleDiffTabs.length === 1 && tabs.length === 0) onCloseChatDiffPanel()
      return
    }
    if (id.startsWith('diagram-preview:')) { closeDiagram(id.slice('diagram-preview:'.length)); selectNextAfterClose([id]); return }
    const preview = previews.tabs.find(tab => filePreviewTabId(tab) === id)
    if (preview) { previews.close(preview.source); selectNextAfterClose([id]) }
    else void file.close(id)
  }
  const handledRevert = useRef<string|undefined>(undefined)
  useLayoutEffect(()=>{
    if(!revertedDiffs||handledRevert.current===revertedDiffs.id)return
    handledRevert.current=revertedDiffs.id
    const removed=new Set(diffTabs.filter(tab=>tab.kind==='chat'&&!tab.proposed&&
      revertedDiffs.runIds.some(runId=>tab.callId.startsWith(runId+':'))).map(tab=>tab.id))
    if(!removed.size)return
    setDiffTabs(previous=>previous.filter(tab=>!removed.has(tab.id)))
    for(const id of removed)diffStates.current.delete(id)
    setDiffBytes(previous=>{
      const next={...previous}
      for(const id of removed)delete next[id]
      return next
    })
    setActiveDiff(previous=>previous&&removed.has(previous)?undefined:previous)
    if(visibleDiffTabs.some(tab=>removed.has(tab.id))){
      selectNextAfterClose([...removed])
      if(!enabled&&chatDiffOpen&&tabs.length===0&&visibleDiffTabs.every(tab=>removed.has(tab.id)))onCloseChatDiffPanel()
    }
  },[revertedDiffs])
  // File tabs are checked even when retained in another view/project; historical
  // Git/AI diff tabs deliberately opened after a deletion remain inspectable.
  const probeEntries: OpenFileProbe[] = [
    ...projectTabs.flatMap(session => session.tabs.map(path => ({
      projectId: session.projectId, path, key: JSON.stringify(['file', session.projectId, path]),
    }))),
    ...diffTabs.flatMap(tab => tab.projectId ? [{
      projectId: tab.projectId, path: diffFilePath(tab), key: tab.id, retainUntilPresent: true,
    }] : []),
  ]
  const reconcileMissingFiles = useOpenFileReconciliation(diffProjectId, probeEntries,
    id => renameLockRef.current?.projectId === id || !!renameLockRef.current?.targets?.some(target=>target.projectId===id),
    (id, missing) => {
      // A draft may have appeared during the metadata probe. Never remove its
      // source tab or preview; the save conflict remains visible to the user.
      const clean = missing.filter(entry => !file.hasProjectDraft(id, [entry.path]))
      const removedFiles = new Set(clean.filter(entry => !entry.retainUntilPresent).map(entry => entry.path))
      const removedDiffs = new Set(clean.filter(entry => entry.retainUntilPresent).map(entry => entry.key))
      if (!removedFiles.size && !removedDiffs.size) return
      if (removedFiles.size) {
        const removedPreviews = previews.allTabs.filter(tab => tab.projectId === id && removedFiles.has(tab.source))
        previews.closeProjectPaths(id, removedFiles)
        invalidateDocuments(id, [...removedFiles])
        onChangeProjectTabs(id, session => {
          const remaining = session.tabs.filter(path => !removedFiles.has(path))
          if (remaining.length === session.tabs.length) return session
          const activeIndex = session.active ? session.tabs.indexOf(session.active) : -1
          const next = session.tabs.slice(activeIndex + 1).find(path => !removedFiles.has(path)) ??
            session.tabs.slice(0, Math.max(0, activeIndex)).reverse().find(path => !removedFiles.has(path))
          return { ...session, tabs: remaining, active: session.active && removedFiles.has(session.active) ? next ?? null : session.active }
        })
        if (openProjectId === id) {
          for (const path of removedFiles) selection.replace(path)
          selectNextAfterClose([...removedFiles, ...removedPreviews.map(filePreviewTabId), ...removedDiffs])
        }
        setRasterPages(previous => {
          const next = new Map(previous)
          for (const path of removedFiles) next.delete(JSON.stringify([id,path]))
          return next.size === previous.size ? previous : next
        })
      }
      if (removedDiffs.size) {
        setDiffTabs(previous => previous.filter(tab => !removedDiffs.has(tab.id)))
        for (const tab of removedDiffs) diffStates.current.delete(tab)
        setDiffBytes(previous => {
          const next = { ...previous }
          for (const tab of removedDiffs) delete next[tab]
          return next
        })
        setActiveDiff(previous => previous && removedDiffs.has(previous) ? undefined : previous)
        if (diffProjectId === id) {
          if (!removedFiles.size || openProjectId !== id) selectNextAfterClose([...removedDiffs])
          if (!enabled && chatDiffOpen && tabs.every(path => removedFiles.has(path)) && visibleDiffTabs.every(tab => removedDiffs.has(tab.id))) onCloseChatDiffPanel()
        }
      }
    },
  )
  useLayoutEffect(() => { checkMissingFiles.current = reconcileMissingFiles }, [reconcileMissingFiles])
  // A lock's release can unblock a probe invalidated by an in-flight rename.
  useEffect(() => { if (!renameLock && diffProjectId) reconcileMissingFiles(diffProjectId) }, [renameLock, diffProjectId, reconcileMissingFiles])

  const navigationPanels = (enabled || chatSideOpen) && <>
          {(enabled || chatNavigationTabs.includes('explorer')) && <SidebarTab key="explorer" active={section === 'explorer'}>
            <ExplorerFileActions key={project?.id} projectId={root?.ok ? project?.id : undefined} projectName={project?.name} projectRoot={project?.rootPath}
              gitStatus={gitLabels}
              expandFolder={expandFolder} onOpen={selectFile} onSelect={selection.select} onClearSelection={selection.clear} selectedNodes={selection.selectedNodes} selectionCleared={selection.selectionCleared}
              onTreeKeyDown={selection.onKeyDown}
              getRowClass={(id, isDropTarget) => selection.selectedIds.has(id) && !isDropTarget
                ? [styles.explorerRow, styles.explorerSelected,
                  tabHighlight?.projectId === openProjectId && tabHighlight?.path === id ? styles.explorerTabHighlight : ''].join(' ')
                : styles.explorerRow}
              onMoved={(source, destination, folder) => {
                setRecentEntries(previous => previous.filter(entry => entry.projectId !== openProjectId ||
                  (entry.relative !== source && !(folder && entry.relative.startsWith(source + '/')))))
                previews.close(source, folder); selection.replace(source, destination, folder); fileMoved(source, destination, folder)
              }}
              entryLoaded={(parent, name) => {
                const listing = directories[parent]
                return !!listing?.ok && listing.value.entries.some(entry => entry.name === name)
              }}
              onCreated={(id, folder) => {
                selection.select(id)
                if (!folder && openProjectId && !rasterMediaType(id)) setEditorFocusRequest({ projectId: openProjectId, path: id })
                entryCreated(id, folder)
                if (!folder && !enabled) onSelectChatTool('file')
                if (openProjectId) {
                  const parent = id.slice(0, Math.max(0, id.lastIndexOf('/')))
                  setRecentEntries(previous => [{ projectId: openProjectId, parent, relative: id, folder },
                    ...previous.filter(entry => entry.projectId !== openProjectId || entry.relative !== id)].slice(0, 32))
                  refreshExplorerGit(true)
                }
              }}
              onImported={invalidateDirectories}
              onRemoved={(id,folder) => {
                setRecentEntries(previous => previous.filter(entry => entry.projectId !== openProjectId || (entry.relative !== id && !(folder && entry.relative.startsWith(id+'/')))))
                previews.close(id,folder); selection.replace(id,undefined,folder); fileRecycled(id,folder)
                if (openProjectId) checkMissingFiles.current(openProjectId)
              }} hasDraft={file.isDirty}
              onRestored={id => { fileRestored(id); refreshExplorerGit(true) }}
              lockRename={lockRename} lockPaths={lockPaths} renamePending={Boolean(renameLock)}>
            {(getRowProps, draft) => <FileExplorer className={styles.explorerTree} data-workspace-fade-tree data-empty-project={!!root?.ok && root.value.entries.length === 0 && !root.value.limited && !draft || undefined} navigationRef={explorerNavigation} virtualRowHeight={32} aria-label="Project files" aria-busy={explorerStarting || undefined} heading={null} nodes={explorerStarting ? [] : insertCreationRow(tree, draft)} expanded={expanded} selected={selection.selected} selectedIds={selection.selectedIds}
              onToggleFolder={selectFolder} onSelectFile={id => id.startsWith(morePrefix) ? loadMore(id.slice(morePrefix.length)) : selectFile(id)}
              getRowProps={node => node.id.startsWith(morePrefix) ? { className: styles.explorerRow, onKeyDown: event => selection.onKeyDown(event, node.id) } : { ...getRowProps(node), onClick: event => selection.onModifierClick(event,node.id) }}
              empty={explorerStarting ? (
                <div className={styles.explorerSkeleton} data-explorer-skeleton aria-hidden="true">
                  <ChevronRight size={14} data-open={expanded.includes('')} />
                  <span />
                </div>
              ) : (
                <div className={styles.emptyNavigation}>
                  {project ? (
                    root && !root.ok ? (
                      <EmptyState size="compact" icon={<FolderOpen size={24} />} title="Folder unavailable"
                        description={root.message} action={<div className={styles.explorerRecovery}>
                          <Button size="sm" onClick={retry}>Retry</Button>
                          <Button size="sm" variant="ghost" onClick={onAddProject}>Add project</Button>
                        </div>} />
                    ) : null
                  ) : (
                    <EmptyState size="compact" icon={<Layers size={24} />}
                      title={hasProjects ? 'No project selected' : 'No projects yet'}
                      description={hasProjects ? 'Choose a project to browse its files.' : 'Add a project to start browsing files.'}
                      action={hasProjects
                        ? <Button size="sm" onClick={onProjects}>Choose project</Button>
                        : <Button size="sm" onClick={onAddProject}>Add project</Button>} />
                  )}
                </div>
              )}
            />}
            </ExplorerFileActions>
          </SidebarTab>}
          {(enabled || chatNavigationTabs.includes('search')) && <SidebarTab key="search" active={section === 'search'}>
            <WorkspaceSearchPanel projectId={openProjectId} onOpen={openSearchMatch} onReplace={applyProjectReplace} />
          </SidebarTab>}
  </>
  const documentTabItems = [...tabs.flatMap(id => {
              const shown = rasterMediaType(id) ? rasterPath(id) : id
              const label = shown.split('/').at(-1)!
              const sourceTab = { id, label, labelClassName: gitLabelClass(shown), tooltip: projectAbsolutePath(project, shown), icon: <WorkspaceFileIcon filename={label} /> }
              const preview = previews.tabs.find(tab => tab.source === id)
              if (!preview) return [sourceTab]
              const previewLabel = preview.path.split('/').at(-1) ?? preview.path
              return [sourceTab, {
                id: filePreviewTabId(preview), label: previewLabel, accessibleLabel: previewLabel + ' (Preview)',
                labelClassName: gitLabelClass(preview.path),
                tooltip: projectAbsolutePath(project, preview.path), icon: <Eye size={14} className={styles.svgPreviewTabIcon} aria-hidden="true" />,
              }]
            }), ...diagramTabs.map(({ id, label }) => ({
              id: 'diagram-preview:' + id, label, accessibleLabel: label + ' (Diagram preview)',
              icon: <Eye size={14} className={styles.svgPreviewTabIcon} aria-hidden="true" />,
            })), ...diffTabItems]
  const documentContent = fileSurfaceVisible && <>
          {breadcrumbPath && !activeDiagram && <div className={styles.filePath} data-editor-breadcrumb>
              <div className={styles.breadcrumbs} aria-label="Current file path">
                {breadcrumbPath.split('/').map((part, index, parts) => {
                  const relative = parts.slice(0, index + 1).join('/')
                  return <span key={relative} className={styles.breadcrumbPart}>
                    {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
                    <Tooltip content={projectAbsolutePath(project, relative)} side="bottom" className={styles.breadcrumbTip}>
                      <button type="button" className={styles.breadcrumbLabel}
                        onClick={() => revealBreadcrumb(relative, index < parts.length - 1)}>{part}</button>
                    </Tooltip>
                  </span>
                })}
              </div>
              {activeDiffTab && <button type="button" className={styles.gitFoldToggle} onClick={() => setDiffTabs(tabs =>
                tabs.map(tab => tab.id === activeDiffTab.id ? { ...tab, hideUnchanged: !foldDiffContext } : tab))}>
                {foldDiffContext ? 'Show unchanged lines' : 'Hide unchanged lines'}
              </button>}
            </div>}
          {active ? <div className={styles.fileBody} hidden={Boolean(isRaster || previews.active || activeDiagram || activeDiffTab)}>
            {file.error && <div className={styles.documentIssue} role="alert">
              <span>{file.error}</span>
              {!file.conflict && <Button size="sm" variant="ghost" onClick={file.retrySave}>Retry save</Button>}
              <Button size="sm" variant="ghost" onClick={() => { if (openProjectId) setConfirmReload({ projectId: openProjectId, relative: active }) }}>Reload from disk</Button>
            </div>}
            {!file.error && file.readOnlyReason && <p className={styles.documentIssue} role="status">{file.readOnlyReason}</p>}
            {isRaster ? null              : sourceVisible && file.text !== undefined ? <>
                <div className={styles.sourcePane}>
                  <WorkspaceCodeEditor key={project?.id + ':' + active + (largePreview ? ':large-preview' : '')} value={file.text} filename={active}
                    onEditorMount={editor => {
                      setSearchEditor({ projectId: openProjectId, path: active, editor })
                      editor.onDidDispose(() => setSearchEditor(previous => previous?.editor === editor ? undefined : previous))
                    }}
                    syntaxHighlighting={!largePreview} modelRetention={!largePreview && previewId ? editorModels.forDocument(previewId) : undefined} loadingFallback={pendingSource}
                    readOnly={Boolean(file.readOnlyReason) || renamingActive} onValueChange={value => {
                      if (!renameLockRef.current || !fileLocked(active, renameLockRef.current)) file.edit(value)
                    }} wordWrap={!largePreview && wordWrap} showToolbar={false}
                    showStatusBar={false}
                    background="var(--workspace-document-surface)" height="100%" className={styles.codeEditor} />
                </div>
              </> : !sourceVisible ? null : root && !root.ok ? <div className={styles.editorEmpty}>{root.message}</div> :
                !content ? pendingSource :
                !content.ok ? <div className={styles.editorEmpty}>{content.message}</div> : null}
          </div> : !activeDiagram && !activeDiffTab && <div className={styles.editorEmpty}><EmptyState title="No file open" description="Select a file from Explorer to view it." icon={<Code size={28} />} /></div>}
          {previews.active && largePreview && !activeDiagram && !activeDiffTab && !maximized && <div className={styles.editorEmpty}>Large files are available in the source tab as plain text.</div>}
          {previewError && !activeDiagram && !activeDiffTab && <div className={styles.editorEmpty} role="alert">{previewError}</div>}
  </>

  const chatNavigationTabItems = chatNavigationTabs.map(tool => ({
    id: 'chat-' + tool, label: tool === 'explorer' ? 'Explorer' : 'Search',
    accessibleLabel: tool === 'explorer' ? 'Explorer tab' : 'Search tab',
    tooltip: tool === 'explorer' ? 'Explorer' : 'Search',
    icon: tool === 'explorer' ? <Files size={14} /> : <Search size={14} />,
  }))
  function selectChatPanelTab(id: string) {
    if (id === 'chat-source-control') onOpenChatSourcePanel()
    else if (id === 'chat-explorer' || id === 'chat-search') openChatNavigation(id === 'chat-explorer' ? 'explorer' : 'search')
    else selectEditorTab(id)
  }
  function closeChatPanelTab(id: string) {
    if (id === 'chat-source-control') {
      sourceStates.current.delete(sourceKey)
      onCloseChatSourceTab(visibleDiffTabs.length > 0)
      if (chatTool === 'source' && chatNavigationTabs.length) onSelectChatTool(chatNavigationTabs.at(-1)!)
      else if (chatTool === 'source' && !visibleDiffTabs.length && tabs.length) onSelectChatTool('file')
      return
    }
    if (id === 'chat-explorer' || id === 'chat-search') {
      const tool = id === 'chat-explorer' ? 'explorer' : 'search'
      const remaining = chatNavigationTabs.filter(tab => tab !== tool)
      setChatNavigationTabs(remaining)
      if (chatTool === tool) onSelectChatTool(remaining.at(-1) ?? (chatSourceOpen ? 'source' : visibleDiffTabs.length ? 'diff' : tabs.length ? 'file' : null))
      return
    }
    closeEditorTab(id)
  }
  const terminalLabel = terminalVisible ? 'Hide terminal' : 'Open terminal'
  const terminalToggle = <Tooltip content={terminalLabel} side="bottom">
    <IconButton label="Terminal" size="sm" variant="ghost" aria-pressed={terminalVisible}
      onClick={terminals.toggle}><Terminal size={17} /></IconButton>
  </Tooltip>
  const openAiChat = <Tooltip content="Open AI chat" side="bottom">
    <IconButton label="Open AI chat" size="sm" variant="ghost"
      onClick={() => onLayoutChange({ editorChatOpen: true })}><PanelRight size={17} /></IconButton>
  </Tooltip>
  const reopenChat = !chatOpen && !terminalSide && <div className={hasOpenFiles ? styles.collapsedChatActions : styles.emptyEditorChatAction}>
    {terminalToggle}{openAiChat}
  </div>
  const sideTerminalActions = terminalSide ? <>{terminalToggle}{enabled ? openAiChat : chatViewActions}</> : undefined

  const editorActions = <>
    <IconButton label="New chat" title="New chat" size="sm" variant="ghost" onClick={onNewChat}><SquarePen size={17} /></IconButton>
    <IconButton label="Chat history" title="Chat history" size="sm" variant="ghost" aria-haspopup="dialog" onClick={onHistory}><History size={17} /></IconButton>
    {terminalToggle}
    <IconButton label="Collapse AI chat" title="Collapse AI chat" size="sm" variant="ghost" onClick={() => onLayoutChange({ editorChatOpen: false })}><PanelRight size={17} /></IconButton>
  </>

  return (<div className={enabled ? styles.editorFrame : styles.chatFrame}>
    <div ref={workspaceLayout} className={enabled ? styles.editorLayout : styles.chatLayout}
      data-chat-open={chatOpen} data-navigation-open={Boolean(section)}
      data-terminal-open={terminalVisible} data-terminal-dock={terminalSide ? 'side' : 'bottom'} data-terminal-maximized={maximized} data-chat-side-open={chatSideOpen}
      style={{ '--editor-sidebar-width': sidebarWidth + 'px', '--editor-chat-width': chatWidth === null ? '36%' : chatWidth + 'px',
        '--terminal-height': resize.height + 'px', '--chat-side-width': chatSideWidth === undefined ? 'min(37%, 340px)' : chatSideWidth + 'px' } as CSSProperties}>
      {enabled && <>
        <ActivityBar aria-label="Workspace activity" items={sections} value={section} onValueChange={next => {
          if (next === null || next === 'explorer' || next === 'search' || next === 'source-control') onLayoutChange({ editorSection: next })
        }}
          actions={[
            { id: 'projects', label: 'Projects', icon: <Layers size={20} />, onClick: onProjects },
            { id: 'settings', label: 'Settings', icon: <Settings size={20} />, onClick: onSettings },
          ]} />
        <div key={openProjectId} ref={sidebar} id={sidebarId} className={styles.navigation} hidden={!section}>
          {navigationPanels}
          <SidebarTab active={section === 'source-control'}>
            <SourceControlPanel projectId={openProjectId ?? undefined} gitTaskModel={gitTaskModel} reader={gitReader} quietInitialRead
              hasDraft={hasGitDraft} onFilesChanged={refreshAfterGit} onOpenDiff={openGitDiff}
              onBranchRead={acceptBranch} />
          </SidebarTab>
        </div>
        <SidebarResizeHandle panel={sidebar} controlsId={sidebarId} minWidth={180} disabled={!section}
          previewTarget={workspaceLayout} previewProperty="--editor-sidebar-preview-width"
          onResize={width => onLayoutChange({ editorSidebarWidth: Math.round(width) })} />
        <main className={styles.editor} data-workspace-editor data-empty={!hasOpenFiles} hidden={maximized}
          onKeyDownCapture={toggleFilePreview} onFocusCapture={event => {
            if (active && sourceVisible && event.target instanceof Element && event.target.closest('[data-code-editor] .monaco-editor')) {
              highlightTabFile(active)
            }
          }} onBlurCapture={event => {
            if (event.target instanceof Element && event.target.closest('[data-code-editor] .monaco-editor') &&
                (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('[data-code-editor] .monaco-editor'))) {
              pendingTabReveal.current = undefined
              setTabHighlight(undefined)
            }
          }}>
          {hasOpenFiles ? <header className={styles.editorHeader}>
            <EditorTabs tabs={documentTabItems}
              value={selectedEditorTab}
              onValueChange={selectEditorTab} onClose={closeEditorTab} />
            {reopenChat}
          </header> : reopenChat}
          {documentContent}
          <div ref={editorVisualSlot} className={styles.visualDeckSlot} hidden={!selectedDiff && !activePreviewKey && !selectedDiagram} />
        </main>
        <SidebarResizeHandle key={terminalSide ? 'terminal:' + (terminalProject ?? 'prompt') : 'chat'}
          panel={terminalSide ? terminalSlotRef : chatPanel} controlsId={terminalSide ? terminalSlotId : chatId} minWidth={280}
          disabled={!(chatOpen || terminalSide) || (terminalSide && maximized)} reverse label={terminalSide ? 'Resize terminal side panel' : 'Resize AI chat'}
          previewTarget={workspaceLayout} previewProperty="--editor-chat-preview-width"
          onResize={width => onLayoutChange({ editorChatWidth: Math.round(width) })} />
      </>}
      {!enabled && <div className={styles.chatWorkspaceHeader} hidden={terminalSide && maximized}>{renderHeader(!chatSideOpen && !terminalSide ? <>{terminalToggle}{chatViewActions}</> : undefined)}</div>}
      <section ref={chatPanel} id={chatId} className={enabled ? styles.chatPanel : styles.chatContent}
        hidden={enabled ? !chatOpen : maximized} data-editor-chat={enabled} aria-label="AI conversation">
        {enabled && renderHeader(editorActions)}
        <DiagramTabHost.Provider value={enabled ? diagramHost : null}>
          <ChatDiffTabHost.Provider value={openChatDiff}>
            <ChatFolderRevealHost.Provider value={enabled || chatSideOpen ? revealApprovalFolder : null}>{children}</ChatFolderRevealHost.Provider>
          </ChatDiffTabHost.Provider>
        </DiagramTabHost.Provider>
      </section>
      {(chatSideOpen || retainedDiffs.length > 0 || chatSourceOpen || (!enabled && terminalSide)) && <>
        <SidebarResizeHandle key={!enabled && terminalSide ? 'terminal:' + (terminalProject ?? 'prompt') : 'workspace'}
          panel={!enabled && terminalSide ? terminalSlotRef : chatSideRef} controlsId={!enabled && terminalSide ? terminalSlotId : chatSideId} minWidth={260}
          disabled={!(chatSideOpen || (!enabled && terminalSide)) || (!enabled && terminalSide && maximized)} reverse label={!enabled && terminalSide ? 'Resize terminal side panel' : 'Resize Chat side panel'}
          previewTarget={workspaceLayout} previewProperty="--chat-side-preview-width"
          onResize={width => setChatSideWidth(Math.round(width))} />
        <div className={styles.chatSidePane} ref={chatSideRef} id={chatSideId} hidden={!chatSideOpen}>
          <ChatWorkspacePanel gitTaskModel={gitTaskModel} tool={!enabled ? chatTool : null} sourceOpen={retainedSource.some(entry => entry.key === sourceKey)} sourceState={sourceState} projectId={diffProjectId ?? undefined}
            hasDraft={hasGitDraft} onFilesChanged={refreshAfterGit} onOpenDiff={openGitDiff} reader={gitReader}
            tabs={!enabled && chatSideOpen && <div className={styles.editorHeader + ' ' + styles.chatDiffTabs}>
              <EditorTabs tabs={[...(chatSourceOpen ? [{ id: 'chat-source-control', label: 'Source Control', accessibleLabel: 'Source Control tab', tooltip: 'Source Control', icon: <GitBranch size={14} aria-hidden="true" /> }] : []), ...chatNavigationTabItems, ...documentTabItems]}
                value={selectedEditorTab}
                onValueChange={selectChatPanelTab}
                onClose={closeChatPanelTab} />
              <div className={styles.chatSideActions}>
                <DropdownMenu label="Open panels" className={styles.chatPanelMenu} align="end" iconOnly triggerContent={<Plus size={17} />}
                  triggerProps={{ size: 'sm', variant: 'ghost' }} items={[
                    { id: 'explorer', label: 'Explorer', icon: <Files size={16} />, onSelect: () => openChatNavigation('explorer') },
                    { id: 'search', label: 'Search', icon: <Search size={16} />, onSelect: () => openChatNavigation('search') },
                    { id: 'source', label: 'Source Control', icon: <GitBranch size={16} />, onSelect: onOpenChatSourcePanel },
                    { id: 'terminal', label: terminalVisible ? 'Hide terminal' : 'Terminal', icon: <Terminal size={16} />, onSelect: terminals.toggle },
                  ]} />
                <div className={styles.chatSideCollapse} data-compact-hover>{chatViewActions}</div>
              </div>
            </div>}
            navigationContent={!enabled && chatSideOpen && <div key={openProjectId} className={styles.chatNavigation} hidden={section !== 'explorer' && section !== 'search'}>{navigationPanels}</div>}
            fileContent={!enabled && fileSurfaceVisible && <div className={styles.chatFileContent} data-workspace-editor onKeyDownCapture={toggleFilePreview}>
              {documentContent}
              <div ref={chatVisualSlot} className={styles.visualDeckSlot} hidden={!activePreviewKey && !selectedDiagram} />
            </div>}
            diffContent={(!fileSurfaceVisible || enabled) && retainedDiffs.length > 0 ? <>
        {chatDiffOpen && activeDiffTab && <div className={styles.chatDiffPath}>
          <span title={diffPath}>{diffPath}</span>
          <button type="button" className={styles.gitFoldToggle} onClick={() => setDiffTabs(tabs => tabs.map(tab =>
            tab.id === activeDiffTab.id ? { ...tab, hideUnchanged: !foldDiffContext } : tab))}>
            {foldDiffContext ? 'Show unchanged lines' : 'Hide unchanged lines'}
          </button>
        </div>}
        <div ref={chatVisualSlot} className={styles.visualDeckSlot} hidden={enabled || !selectedDiff} />
      </> : undefined} />
        </div>
      </>}
      {terminals.decks.map(deck => {
        const current = terminalProject === deck.project.id && deck.visible
        return <div key={deck.project.id} ref={current ? terminalSlotRef : undefined} id={current ? terminalSlotId : undefined} className={styles.terminalSlot} hidden={!current}>
          <TerminalPanel deck={deck} terminals={terminals} visible={current} maximized={current && maximized} sideDocked={current && terminalSide} sideActions={current ? sideTerminalActions : undefined}
            resize={resize} hasProjects={hasProjects} onChoose={onProjects} onAdd={onAddProject} onToggleMaximize={toggleMaximize} />
        </div>
      })}
      {terminals.promptOpen && <div ref={terminalVisible ? terminalSlotRef : undefined} id={terminalVisible ? terminalSlotId : undefined} className={styles.terminalSlot} hidden={!terminalVisible}>
        <TerminalPanel terminals={terminals} visible={terminalVisible} maximized={false} sideDocked={terminalSide} sideActions={sideTerminalActions} resize={resize}
          hasProjects={hasProjects} onChoose={onProjects} onAdd={onAddProject} onToggleMaximize={toggleMaximize} />
      </div>}
    </div>
    <div ref={visualParking} hidden />
    {createPortal(<div className={styles.visualDeckHost} onKeyDownCapture={toggleFilePreview}>
          {diffTabs.filter(tab => retainedDiffs.some(entry => entry.key === tab.id)).map(tab => {
            const selected = tab.id === selectedDiff?.id
            return <div key={tab.id} className={styles.warmDiffPane} data-warm-diff={tab.id} hidden={!selected}>
              {tab.kind === 'git'
                ? <GitFileDiff projectId={tab.projectId} request={tab.request} inTab selected={selected}
                    hideUnchanged={tab.hideUnchanged ?? true} viewState={diffStateFor(tab.id)} onCacheBytes={bytes => reportDiffBytes(tab.id, bytes)} />
                : tab.file instanceof ChatDiffSnapshot ? <SnapshotChatDiffTab snapshot={tab.file} selected={selected} hideUnchanged={tab.hideUnchanged ?? true} viewState={diffStateFor(tab.id)} onCacheBytes={bytes => reportDiffBytes(tab.id, bytes)} />
                : <ChatDiffTab file={tab.file} selected={selected} hideUnchanged={tab.hideUnchanged ?? true} viewState={diffStateFor(tab.id)} onCacheBytes={bytes => reportDiffBytes(tab.id, bytes)} />}
            </div>
          })}
          {retainedPreviews.map(({ key, value }) => {
            const selected = key === activePreviewKey
            const tracksExplorer = selected && value.kind !== 'markdown' && !covered
            return <div key={key} className={styles.warmDiffPane} hidden={!selected} data-warm-preview={key}
              onFocusCapture={event => {
                if (tracksExplorer && (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))) {
                  highlightTabFile(value.path)
                }
              }} onBlurCapture={event => {
                if (tracksExplorer && (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))) {
                  pendingTabReveal.current = undefined
                  setTabHighlight(undefined)
                }
              }}>
              {value.kind === 'markdown' ? <DiagramTabHost.Provider value={diagramHost}><WorkspaceFilePreview text={value.text ?? ''} projectId={value.projectId} source={value.source}
                active={selected} scrollState={markdownStateFor(key)} onOpenPath={openMarkdownPath} anchor={anchors[key]?.anchor} anchorRequest={anchors[key]?.request} onCacheBytes={bytes => { const total=64 * 1024 + (value.text?.length ?? 0) * 16 + bytes; setPreviewWeights(previous => previous[key] === total ? previous : { ...previous, [key]: total }) }} /></DiagramTabHost.Provider>
                : value.kind === 'svg' ? <WorkspaceAssetPreview kind="svg" projectId={value.projectId} source={value.source} path={value.path}
                    sourceText={value.text} active={selected} viewState={assetStateFor(key)} onSelect={path => { previews.page(path); if (tracksExplorer) highlightTabFile(path) }}
                    onCacheBytes={bytes => setPreviewWeights(previous => previous[key] === bytes ? previous : { ...previous, [key]: bytes })} />
                : <WorkspaceAssetPreview kind="raster" projectId={value.projectId} source={value.source} path={value.path}
                    image={value.image} active={selected} viewState={assetStateFor(key)} onSelect={path => { setRasterPage(value.source, path); if (tracksExplorer) highlightTabFile(path) }}
                    onCacheBytes={bytes => setPreviewWeights(previous => previous[key] === bytes ? previous : { ...previous, [key]: bytes })} />}
            </div>
          })}
          {retainedDiagrams.map(({ key, value }) => <div key={key} className={styles.warmDiffPane} hidden={key !== selectedDiagram?.id} data-warm-diagram={key}>
            <WorkspaceDiagramPreview entries={value.entries} state={value.state} active={key === selectedDiagram?.id} />
          </div>)}
    </div>, visualHost)}
    {enabled && <footer className={styles.workspaceStatus} aria-label="Editor status">
      <NotificationCenter />
      {branchName && <Tooltip content="Switch branch" side="top" className={styles.statusTooltip}>
        <button type="button" className={styles.gitBranch} aria-label={'Git branch: ' + branchName}
          aria-haspopup="dialog" onClick={() => { if (openProjectId) setBranchPicker(openProjectId) }}>
          <GitBranch size={13} aria-hidden="true" /><span className={styles.statusLabel}>{branchName}</span>
        </button>
      </Tooltip>}
      {onManageUsage && <Tooltip content="Open ChatGPT usage in your browser" side="top" className={styles.statusTooltip + ' ' + styles.manageUsage}>
        <button type="button" className={styles.gitBranch} onClick={onManageUsage}>
          <ExternalLink size={13} aria-hidden="true" /><span className={styles.statusLabel}>Manage usage</span>
        </button>
      </Tooltip>}
      <EditorDocumentStatus filename={statusFile}
        editor={statusFile && searchEditor?.projectId === openProjectId && searchEditor?.path === statusFile ? searchEditor.editor : undefined}
        retained={statusFile && previewId ? editorModels.position(previewId) : undefined} />
    </footer>}
      {enabled && branchPicker && branchPicker === openProjectId && <BranchPickerDialog key={branchPicker} projectId={branchPicker}
        onSwitch={switchGitBranch} onClose={() => setBranchPicker(undefined)} />}
      {confirmReload?.projectId === openProjectId && confirmReload?.relative === active && <Dialog open role="alertdialog" title="Discard local file edits?" size="sm" hideClose
        description="This reloads the current file from disk and discards your unsaved changes."
        onOpenChange={open => { if (!open) setConfirmReload(undefined) }}
        actions={<><Button autoFocus onClick={() => setConfirmReload(undefined)}>Keep my edits</Button>
          <Button variant="primary" onClick={() => { file.reloadDiscardingDraft(); setConfirmReload(undefined) }}>Discard and reload</Button></>} />}
      {file.closeBlocked && <Dialog open role="alertdialog" title="Unsaved file edits" size="sm" hideClose
        description="Keep TideCode open and finish saving or resolve your unsaved file edits before closing."
        onOpenChange={open => { if (!open) file.dismissCloseWarning() }}
        actions={<Button autoFocus onClick={file.dismissCloseWarning}>Keep TideCode open</Button>} />}
  </div>)
}
