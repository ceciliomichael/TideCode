import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronRight,
  GitBranch, LocateFixed, Minus, Plus, RefreshCw, Undo2, Upload, X,
} from 'lucide-react'
import { WorkspaceFileIcon } from '../layout/WorkspaceFileIcon'
import { Button, IconButton } from '../ui/components/button/Button'
import { Textarea } from '../ui/components/input/Input'
import { DropdownMenu } from '../ui/components/dropdown-menu/DropdownMenu'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { Dialog } from '../ui/components/dialog/Dialog'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import emptyStyles from '../../shared/ScalableEmptyState.module.css'
import { GitFileDiff } from './GitFileDiff'
import { graphRows, laneWidth } from './sourceControlGraph'
import type { AiTaskModelSelection } from '../../shared/ai'
import type { GitAction, GitActionResult, GitCommit, GitDiffRequest, GitDiscardReview, GitFile } from '../../shared/projectGit'
import type { WorkspaceResult } from '../../shared/projectWorkspace'
import type { ProjectGitReader } from './projectGitReader'
import { useProjectGit } from './useProjectGit'
import { workspaceNotifications } from '../../shared/notifications'
import { useNotificationMessage } from '../../hooks/useNotificationMessage'
import { SourceControlLaneContinuation, SourceControlSwimlanes } from './SourceControlSwimlanes'
import { CommitDialog, CommitResultDialog } from './CommitDialog'
import styles from './SourceControlPanel.module.css'
import commitStyles from './CommitDialog.module.css'

const statusNames = { A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', U: 'Conflicted' }

function Action({ label, onClick, children, disabled, className, wideHint, side }: {
  label: string; onClick: () => void; children: ReactNode; disabled?: boolean; className?: string; wideHint?: boolean; side?: 'top' | 'bottom' | 'left' | 'right'
}) {
  return <Tooltip content={label} side={side ?? (wideHint ? 'right' : 'left')}
    className={[className, wideHint && styles.actionHint].filter(Boolean).join(' ')}>
    <IconButton label={label} size="sm" variant="ghost" className={styles.iconButton} disabled={disabled} onClick={onClick}>
      {children}
    </IconButton>
  </Tooltip>
}

function FileRow({ file, open, actions }: { file: GitFile; open: () => void; actions?: ReactNode }) {
  const lastSlash = file.path.lastIndexOf('/')
  const name = file.path.slice(lastSlash + 1)
  return <div className={styles.fileRow}>
    <Tooltip content={file.path + ' · ' + statusNames[file.status]} className={styles.fileHint} side="right">
      <button type="button" className={styles.fileSelect} aria-label={'Preview ' + file.path} onClick={open}>
        <WorkspaceFileIcon filename={name} />
        <span className={styles.fileName}>{name}</span>
        {lastSlash >= 0 && <span className={styles.folder}>{file.path.slice(0, lastSlash)}</span>}
      </button>
    </Tooltip>
    {actions && <div className={styles.fileActions}>{actions}</div>}
    <span className={styles.fileStatus} data-status={file.status} aria-label={statusNames[file.status]}>{file.status}</span>
  </div>
}

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

function CommitHistoryTooltip({ commit, fileCount }: { commit: GitCommit; fileCount?: number }) {
  const days = Math.floor((Date.now() - Date.parse(commit.authoredAt)) / 86_400_000)
  const notes = commit.body?.split(/\r?\n/).map(line => line.trim().replace(/^[-*]\s+/, '')).filter(Boolean).slice(0, 5)
  return <div className={styles.commitTooltip}>
    <div className={styles.commitTipAuthor}>
      <strong>{commit.author}</strong>
      <span>{days > 0 ? relativeTime.format(-days, 'day') : 'Today'}</span>
    </div>
    <div className={styles.commitTipBody}>
      <strong className={styles.commitTipSubject}>{commit.subject}</strong>
      {!!notes?.length && <ul>{notes.map((line, index) => <li key={index}>{line}</li>)}</ul>}
      {fileCount !== undefined && <p className={styles.commitTipStats}>{fileCount} {fileCount === 1 ? 'file changed' : 'files changed'}</p>}
    </div>
    <div className={styles.commitTipHash}>{commit.id.slice(0, 12)}</div>
  </div>
}

export interface HistoryDiffLabel {
  beforePath: string
  beforeCommit?: string
}

export interface SourceControlViewState {
  message?: string; changesOpen?: boolean; historyOpen?: boolean; stagedOpen?: boolean; unstagedOpen?: boolean
  expanded?: string[]; selected?: string; split?: number; changesTop?: number; historyTop?: number
}

interface Props {
  viewState?: SourceControlViewState
  reader?: ProjectGitReader
  quietInitialRead?: boolean
  alwaysShowChanges?: boolean
  projectId?: string
  gitTaskModel?: AiTaskModelSelection | null
  hasDraft?: (paths?: readonly string[]) => boolean
  onFilesChanged?: (paths?: string[]) => void
  onBranchRead?: (id: string, name: string | null) => void
  onOpenDiff?: (request: GitDiffRequest, historyLabel?: HistoryDiffLabel) => void
  onClose?: () => void
}

function syncStickySection(list: HTMLDivElement | null) {
  if (!list) return
  const starts = Array.from(list.querySelectorAll<HTMLElement>('[data-git-section-start]'))
  const top = list.getBoundingClientRect().top
  let active = starts[0]
  for (const start of starts) if (start.getBoundingClientRect().top <= top + 1) active = start
  const key = active?.dataset.gitSectionStart
  if (key && list.dataset.stickySection !== key) list.dataset.stickySection = key
  else if (!key) list.removeAttribute('data-sticky-section')
}

export function SourceControlPanel({ projectId, gitTaskModel, viewState, reader, quietInitialRead, alwaysShowChanges = false, hasDraft, onFilesChanged, onBranchRead, onOpenDiff, onClose }: Props) {
  const baseId = useId()
  const [changesExpanded, setChangesOpen] = useState(viewState?.changesOpen ?? true)
  const changesOpen = alwaysShowChanges || changesExpanded
  const [historyOpen, setHistoryOpen] = useState(viewState?.historyOpen ?? true)
  const [stagedOpen, setStagedOpen] = useState(viewState?.stagedOpen ?? true)
  const [unstagedOpen, setUnstagedOpen] = useState(viewState?.unstagedOpen ?? true)
  const { snapshot, error, busy: gitBusy, refresh, run } = useProjectGit(projectId, onBranchRead, reader)
  const repo = snapshot?.kind === 'repository' ? snapshot : undefined
  const [message, setMessage] = useState(viewState?.message ?? '')
  const [notice, setNotice] = useState('')
  useNotificationMessage('Source Control', error, 'error', projectId)
  useNotificationMessage('Source Control', notice, 'error', projectId)
  const [generating, setGenerating] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [stoppingSync, setStoppingSync] = useState(false)
  const sync = useRef<{ id: string; projectId: string } | undefined>(undefined)
  const [syncResult, setSyncResult] = useState<GitActionResult>()
  const commitPending = useRef(false)
  const generation = useRef<{ id: string; cancelled: boolean } | undefined>(undefined)
  const hasDraftRef = useRef(hasDraft)
  hasDraftRef.current = hasDraft
  const busy = gitBusy || generating || committing || syncing
  useEffect(() => () => {
    // Activity hides/unmounts this panel on project or view navigation.
    // Do not finish a remote-assisted commit in a now-abandoned panel.
    const task = generation.current
    if (!task) return
    task.cancelled = true
    generation.current = undefined
    void window.tidecodeAi?.cancelGitMessage(task.id).catch(() => undefined)
    setGenerating(false)
    setNotice('')
  }, [projectId])
  useEffect(() => {
    setSyncing(false)
    setStoppingSync(false)
    setSyncResult(undefined)
    return () => {
      const task = sync.current
      if (!task) return
      sync.current = undefined
      void window.tidecodeProjects?.cancelGitSync(task.projectId, task.id).catch(() => undefined)
    }
  }, [projectId])
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [commitResult, setCommitResult] = useState<GitActionResult>()
  const [preview, setPreview] = useState<GitDiffRequest>()
  const [discard, setDiscard] = useState<GitDiscardReview>()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(viewState?.expanded ?? []))
  const [selected, setSelected] = useState<string | undefined>(viewState?.selected)
  const [commitFiles, setCommitFiles] = useState<Record<string, WorkspaceResult<GitFile[]>>>({})
  const [split, setSplit] = useState(viewState?.split ?? 50)
  const body = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLButtonElement>(null)
  const changesList = useRef<HTMLDivElement>(null)
  const historyList = useRef<HTMLDivElement>(null)
  const restoredScroll = useRef(false)
  useLayoutEffect(() => {
    if (!viewState) return
    Object.assign(viewState, { message, changesOpen: changesExpanded, historyOpen, stagedOpen, unstagedOpen, expanded: [...expanded], selected, split })
  }, [viewState, message, changesExpanded, historyOpen, stagedOpen, unstagedOpen, expanded, selected, split])
  useLayoutEffect(() => {
    if (restoredScroll.current || !repo || !viewState) return
    if (changesList.current) changesList.current.scrollTop = viewState.changesTop ?? 0
    if (historyList.current) historyList.current.scrollTop = viewState.historyTop ?? 0
    restoredScroll.current = true
  }, [repo, viewState])
  const initialCommitFiles = useRef(commitFiles)
  initialCommitFiles.current = commitFiles
  useEffect(() => {
    if (!projectId) return
    let current = true
    for (const id of expanded) if (!initialCommitFiles.current[id]?.ok) {
      const remember = (result: WorkspaceResult<GitFile[]>) => { if (current) setCommitFiles(previous => ({ ...previous, [id]: result })) }
      void window.tidecodeProjects?.gitCommitFiles(projectId, id).then(remember,
        () => remember({ ok: false, message: 'Could not load the commit details.' }))
    }
    return () => { current = false }
  }, [expanded, projectId])
  const rows = useMemo(() => graphRows(repo?.history ?? []), [repo?.history])
  const stagedFiles = repo?.staged ?? []
  const unstagedFiles = repo?.unstaged ?? []
  const clean = !!repo && !repo.limited && !error && !stagedFiles.length && !unstagedFiles.length
  useLayoutEffect(() => { syncStickySection(changesList.current) },
    [stagedFiles.length, unstagedFiles.length, stagedOpen, unstagedOpen, changesOpen, repo])

  function openDiff(request: GitDiffRequest, historyLabel?: HistoryDiffLabel) {
    if (onOpenDiff) onOpenDiff(request, historyLabel)
    else setPreview(request)
  }

  async function execute(action: GitAction) {
    if (gitBusy || generation.current || commitPending.current || sync.current) return
    const affected = 'paths' in action ? action.paths : action.kind === 'commit' ? stagedFiles.map(file => file.path) : undefined
    if ((action.kind === 'pull' || action.kind === 'commit' || action.kind === 'stage' || action.kind === 'discard') &&
        hasDraftRef.current?.(action.kind === 'pull' || (action.kind === 'commit' && action.branch) ? undefined : affected)) {
      setNotice('Save or resolve the open editor changes before continuing.')
      return
    }
    setNotice('')
    const committingNow = action.kind === 'commit'
    if (committingNow) {
      // Keep the draft and staged snapshot visible until Git confirms success.
      commitPending.current = true
      setCommitting(true)
    }
    try {
      const result = await run(action)
      setNotice(result.ok ? '' : result.message)
      if (!result.ok) return
      if (action.kind === 'commit' || action.kind === 'pull' || action.kind === 'push' || action.kind === 'fetch' || action.kind === 'discard') {
        workspaceNotifications.publish({ source: 'Source Control',
          severity: result.value.commitDetails?.pushStatus === 'failed' ? 'warning' : 'success',
          message: result.value.message, scope: projectId, context: repo?.branch })
      }
      if (committingNow && result.value.committed) {
        setMessage('')
        if (viewState) viewState.message = ''
        setAdvancedOpen(false)
        setCommitResult(result.value)
      }
      if (action.kind === 'pull' || action.kind === 'discard') onFilesChanged?.(affected)
    } catch {
      setNotice('Could not complete this Git action.')
    } finally {
      if (committingNow) {
        commitPending.current = false
        setCommitting(false)
      }
    }
  }

  function toggleStage(targets: GitFile[], stage: boolean) {
    if (!repo) return
    void execute({ kind: stage ? 'stage' : 'unstage', paths: targets.map(file => file.path), version: repo.version })
  }

  async function reviewDiscard(files: GitFile[]) {
    const paths = files.filter(file => file.status !== 'U').map(file => file.path)
    if (!projectId || !paths.length || busy) return
    if (hasDraft?.(paths)) { setNotice('Save or resolve the open editor changes before discarding.'); return }
    try {
      const result = await window.tidecodeProjects?.prepareGitDiscard(projectId, paths)
      if (result?.ok) setDiscard(result.value)
      else setNotice(result?.message ?? 'Could not review those changes.')
    } catch { setNotice('Could not review those changes.') }
  }

  function openCommit(id: string, open: boolean) {
    setSelected(id)
    setExpanded(previous => {
      const next = new Set(previous)
      if (open) next.delete(id)
      else next.add(id)
      return next
    })

  }

  function fileSection(isStaged: boolean) {
    const listed = isStaged ? stagedFiles : unstagedFiles
    const open = isStaged ? stagedOpen : unstagedOpen
    const toggle = isStaged ? setStagedOpen : setUnstagedOpen
    const label = isStaged ? 'Staged Changes' : 'Changes'
    const listId = baseId + (isStaged ? '-staged' : '-unstaged')
    const bulkLabel = isStaged ? 'Unstage all' : 'Stage all'
    if (!listed.length) return null
    const key = isStaged ? 'staged' : 'unstaged'
    return <section className={styles.fileSection}>
      <div data-git-section-start={key} aria-hidden="true" />
      <div className={styles.fileHeader} data-git-file-header={key}
        data-section-divider={!isStaged && stagedOpen && stagedFiles.length > 0 || undefined}>
        <button type="button" className={styles.fileHeading} aria-controls={listId}
          aria-expanded={open} onClick={() => toggle(!open)}>
          <span className={styles.sectionName}>{label}</span> <span className={styles.count} data-multiple-digits={listed.length >= 10}><span>{listed.length}</span></span>
          <span className={styles.fileChevron} aria-hidden="true">
            <ChevronDown size={13} className={styles.chevron} data-open={open} />
          </span>
        </button>
        <button type="button" className={styles.textAction} disabled={busy || repo?.limited} onClick={() => toggleStage(listed, !isStaged)}>{bulkLabel}</button>
        {!isStaged && <button type="button" className={styles.textAction} disabled={busy || repo?.limited || listed.every(file => file.status === 'U')}
          onClick={() => void reviewDiscard(listed)}>Discard all</button>}
      </div>
      <div id={listId} hidden={!open}>
        {listed.map(file => <FileRow key={file.path} file={file} open={() => openDiff({ kind: isStaged ? 'staged' : 'unstaged', path: file.path })} actions={
          <>
            {!isStaged && <Action label={'Discard ' + file.path} wideHint disabled={busy || file.status === 'U'} onClick={() => void reviewDiscard([file])}><Undo2 size={13} /></Action>}
            <Action label={(isStaged ? 'Unstage ' : 'Stage ') + file.path} wideHint disabled={busy} onClick={() => toggleStage([file], !isStaged)}>
              {isStaged ? <Minus size={14} /> : <Plus size={14} />}
            </Action>
          </>
        } />)}
      </div>
    </section>
  }

  const showSync = clean && !!repo?.upstream && (repo.ahead > 0 || repo.behind > 0)
  async function syncChanges() {
    if (!showSync || !repo || !projectId || busy || sync.current) return
    if (hasDraftRef.current?.()) { setNotice('Save or resolve the open editor changes before synchronizing.'); return }
    const task = { id: crypto.randomUUID(), projectId }
    sync.current = task
    setSyncing(true)
    setStoppingSync(false)
    setNotice('')
    try {
      const result = await run({ kind: 'sync', id: task.id, branch: repo.branch, upstream: repo.upstream, version: repo.version })
      if (sync.current !== task) return
      if (!result.ok) { setNotice(result.message); return }
      if (result.value.syncDetails?.pulled) onFilesChanged?.()
      setSyncResult(result.value)
      workspaceNotifications.publish({ source: 'Source Control', severity: result.value.syncDetails?.stopped ? 'info' : 'success',
        message: result.value.message, scope: projectId, context: repo.branch })
    } catch {
      if (sync.current === task) setNotice('Could not synchronize this branch.')
    } finally {
      if (sync.current === task) {
        sync.current = undefined
        setSyncing(false)
        setStoppingSync(false)
      }
    }
  }
  function stopSync() {
    const task = sync.current
    if (!task || stoppingSync) return
    setStoppingSync(true)
    void window.tidecodeProjects?.cancelGitSync(task.projectId, task.id).catch(() => {
      if (sync.current === task) setStoppingSync(false)
    })
  }
  const canCommit = !!repo && !repo.limited && stagedFiles.length > 0 && !unstagedFiles.some(file => file.status === 'U')
  const canGenerate = !!gitTaskModel && !!projectId && !!window.tidecodeAi
  const messagePlaceholder = canGenerate ? 'Commit message (leave blank to generate)' : 'Commit message'
  function stopGeneration() {
    const task = generation.current
    if (!task || task.cancelled) return
    task.cancelled = true
    setNotice('')
    void window.tidecodeAi?.cancelGitMessage(task.id).catch(() => undefined)
  }
  const commit = async (step: import('../../shared/projectGit').GitCommitStep = 'commit', draft = message, branch = '') => {
    if (!repo || !canCommit || busy || generation.current) return
    const action = { kind: 'commit' as const, branch, step, version: repo.version }
    if (draft.trim()) { await execute({ ...action, message: draft }); return }
    const bridge = window.tidecodeAi
    if (!gitTaskModel || !projectId || !bridge) { setNotice('Configure a Git model in Settings to generate commit messages.'); return }
    if (hasDraftRef.current?.(branch ? undefined : stagedFiles.map(file => file.path))) {
      setNotice('Save or resolve the open editor changes before continuing.')
      return
    }
    const task = { id: crypto.randomUUID(), cancelled: false }
    generation.current = task
    setGenerating(true)
    setNotice('')
    try {
      const result = await bridge.generateGitMessage({ id: task.id, projectId, version: repo.version, branch: repo.branch, selection: gitTaskModel })
      if (generation.current !== task) return
      generation.current = undefined
      if (task.cancelled) { setGenerating(false); setNotice(''); return }
      if (!result.ok) { setGenerating(false); setNotice(result.message); void refresh(true); return }
      // The exact reviewed index and starting branch must still match. The Git
      // backend independently checks both again before the chosen write action.
      // Keep the Stop presentation until Git and its authoritative refresh finish.
      // Actual commit publication is no longer cancellable, so disable Stop then.
      try { await execute({ ...action, message: result.value.message, expectedBranch: repo.branch }) }
      finally { setGenerating(false) }
    } catch {
      if (generation.current !== task) return
      generation.current = undefined
      setGenerating(false)
      setNotice(task.cancelled ? '' : 'Could not generate the commit message.')
    }
  }
  const checking = Boolean(projectId && !snapshot && !error)
  const unavailable = error || (!projectId ? 'Choose a project to use Source Control.' :
    snapshot?.kind === 'git-unavailable' ? 'Git was not found. Install Git and refresh.' :
      snapshot?.kind === 'not-repository' ? 'This folder is not a Git repository. Open a repository root.' : quietInitialRead ? '' : 'Checking for Git…')
  // Only a confirmed empty/unavailable repository replaces the panel chrome.
  // Keep the existing prewarmed draft surface during the initial status read.
  if (!repo && !checking) {
    const title = !projectId ? 'No project open' : error ? 'Source Control unavailable'
      : snapshot?.kind === 'git-unavailable' ? 'Git unavailable' : 'No Git repository'
    return <section className={styles.panel} aria-label="Source Control">
      <div className={emptyStyles.centered} data-source-empty role="status">
        <EmptyState size="compact" icon={<GitBranch size={20} />} title={title}
          description={unavailable || 'Open a Git repository to view changes and history.'}
          action={projectId && (error || snapshot?.kind === 'git-unavailable')
            ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh(true)}>Retry</Button> : undefined} />
      </div>
    </section>
  }
  return <section className={styles.panel} aria-label="Source Control" aria-busy={checking || undefined}>
    <div ref={body} className={styles.body}>
      <section className={styles.changes} data-open={changesOpen} aria-label="Working changes">
        {!alwaysShowChanges && <div className={styles.changesHeading}>
          <button type="button" className={styles.sectionToggle} aria-expanded={changesOpen} aria-controls={baseId + '-changes'}
            onClick={() => setChangesOpen(!changesOpen)}>Changes
            <ChevronDown size={13} className={styles.chevron} data-open={changesOpen} />
          </button>
          {onClose && <Action label="Close Source Control panel" onClick={onClose}><X size={16} /></Action>}
        </div>}
        <div id={baseId + '-changes'} className={styles.changeContent} data-attached={alwaysShowChanges || undefined} hidden={!changesOpen}>
          {repo || (quietInitialRead && checking) ? <><div className={styles.commit}>
            <Textarea variant="outline" className={commitStyles.commitField} rows={3} aria-label="Commit message"
              placeholder={messagePlaceholder} disabled={busy} value={message} onValueChange={setMessage} />
            <div className={styles.commitActions} data-committing={committing}>
              {showSync || syncing ? <Button size="sm" variant={syncing ? 'destructive' : 'primary'} className={styles.syncButton}
                aria-label={syncing ? (stoppingSync ? 'Stopping synchronization' : 'Stop synchronization') : 'Sync Changes'}
                aria-description={syncing ? undefined : `${repo?.behind ?? 0} incoming commits, ${repo?.ahead ?? 0} outgoing commits`}
                title={syncing ? 'Stop before the next Git step. Completed steps are kept.' : 'Sync with ' + repo?.upstream}
                data-syncing={syncing || undefined}
                disabled={syncing ? stoppingSync : busy} onClick={() => syncing ? stopSync() : void syncChanges()}>
                {syncing ? (stoppingSync ? 'Stopping…' : 'Stop') : <>Sync Changes
                  {!!repo?.behind && <span className={styles.syncCount} aria-label={`${repo.behind} incoming commits`}><ArrowDownToLine size={12} />{repo.behind}</span>}
                  {!!repo?.ahead && <span className={styles.syncCount} aria-label={`${repo.ahead} outgoing commits`}><ArrowUpToLine size={12} />{repo.ahead}</span>}
                </>}
              </Button> : <div className={styles.split} data-generating={generating}>
                <Button size="sm" variant={generating ? "destructive" : "primary"} disabled={generating ? committing : (busy || !canCommit || (!message.trim() && !canGenerate))} onClick={() => generating ? stopGeneration() : void commit()}>{generating ? 'Stop' : 'Commit'}</Button>
                {!generating && <DropdownMenu label="Commit actions" align="end" iconOnly className={styles.commitMenu} disabled={busy || !canCommit || (!message.trim() && !canGenerate)}
                  triggerProps={{ size: 'sm', variant: 'primary' }}
                  triggerContent={<ChevronDown size={13} />}
                  items={[
                    { id: 'commit', label: 'Commit', onSelect: () => commit() },
                    ...(repo?.canPush ? [{ id: 'push', label: 'Commit and push', onSelect: () => commit('push') }] : []),
                  ]} />}
              </div>}
              <Button size="sm" variant="primary" disabled={busy || !canCommit} onClick={() => { setNotice(''); setAdvancedOpen(true) }}>Advanced</Button>
            </div>
          </div>
          {repo && <div ref={changesList} onScroll={event => { if (viewState) viewState.changesTop = event.currentTarget.scrollTop; syncStickySection(event.currentTarget) }} className={styles.files} data-workspace-edge-fade data-clean={clean}>
            {fileSection(true)}
            {fileSection(false)}
            {repo.limited && <p className={styles.clean}>This large changes list is partial. Commit and bulk actions are disabled.</p>}
          </div>}</> : unavailable && <p className={styles.clean} role="status">{unavailable}</p>}
        </div>
      </section>
      {changesOpen && historyOpen && <div role="separator" aria-label="Resize History section" aria-orientation="horizontal"
        className={styles.resize} tabIndex={0} aria-valuemin={25} aria-valuemax={75} aria-valuenow={split}
        onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          const rect = body.current?.getBoundingClientRect()
          if (rect?.height) setSplit(Math.round(Math.max(25, Math.min(75, (rect.bottom - event.clientY) * 100 / rect.height))))
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          setSplit(previous => Math.max(25, Math.min(75, previous + (event.key === 'ArrowUp' ? 5 : -5))))
        }} />}
      <section className={styles.history} data-open={historyOpen} aria-label="History"
        style={changesOpen && historyOpen ? { flex: '0 1 ' + split + '%' } : undefined}>
        <div className={styles.historyHeader}>
          <button type="button" className={styles.sectionToggle} aria-expanded={historyOpen} aria-controls={baseId + '-history'}
            onClick={() => setHistoryOpen(!historyOpen)}><span className={styles.sectionName}>History</span>
            <ChevronDown size={13} className={styles.chevron} data-open={historyOpen} />
          </button>
          <div className={styles.historyActions}>
            <Action side="top" label="Fetch all remotes" disabled={busy || !repo?.hasRemote} onClick={() => void execute({ kind: 'fetch' })}><Upload size={13} /></Action>
            <Action side="top" label={repo?.upstream ? 'Pull latest changes from ' + repo.upstream : 'Pull latest changes'} disabled={busy || !repo?.upstream} onClick={() => void execute({ kind: 'pull' })}><ArrowDownToLine size={13} /></Action>
            <Action side="top" label={repo?.upstream ? 'Push current branch to ' + repo.upstream : 'Push current branch'} disabled={busy || !repo?.canPush} onClick={() => void execute({ kind: 'push' })}><ArrowUpToLine size={13} /></Action>
            <Action side="top" label="Refresh source control" disabled={busy || !projectId} onClick={() => { setNotice(''); void refresh(true) }}><RefreshCw size={13} /></Action>
            <Action side="top" label="Go to HEAD commit" disabled={!repo?.head} onClick={() => {
              setHistoryOpen(true)
              setSelected(repo?.head)
              requestAnimationFrame(() => head.current?.scrollIntoView({ block: 'nearest' }))
            }}><LocateFixed size={13} /></Action>
          </div>
        </div>
        <div ref={historyList} onScroll={event => { if (viewState) viewState.historyTop = event.currentTarget.scrollTop }} id={baseId + '-history'} className={styles.historyList} data-workspace-edge-fade hidden={!historyOpen}>
          {repo && !rows.length && <p className={styles.clean}>No commits yet.</p>}
          {rows.map(row => {
            const { commit, outgoing } = row
            const open = expanded.has(commit.id)
            const details = commitFiles[commit.id]
            return <div key={commit.id}>
              <Tooltip content={<CommitHistoryTooltip commit={commit} fileCount={details?.ok ? details.value.length : undefined} />} side="right" className={styles.historyHint}>
                <button ref={row.head ? head : undefined} type="button" className={styles.historyRow}
                  data-source-commit={commit.id} data-head={row.head || undefined} data-selected={selected === commit.id || undefined}
                  aria-expanded={open} onClick={() => openCommit(commit.id, open)}>
                  <SourceControlSwimlanes row={row} />
                  <span className={styles.subject}>{commit.subject}</span>
                  {open ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                </button>
              </Tooltip>
              {open && <div className={styles.details} aria-busy={!details} style={{ '--history-file-indent': Math.max(24, outgoing.length * laneWidth + 20) + 'px' } as CSSProperties}>
                <span className={styles.continuation}><SourceControlLaneContinuation lanes={outgoing} /></span>
                {details?.ok ? details.value.map(file => <FileRow key={file.path} file={file}
                  open={() => openDiff({ kind: 'commit', commit: commit.id, path: file.path }, {
                    beforePath: file.previousPath ?? file.path, beforeCommit: commit.parents[0],
                  })} />)
                  : details && <p className={styles.clean} role="alert">{details.message}</p>}
              </div>}
            </div>
          })}
        </div>
      </section>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
    </div>
    <Dialog open={!!preview} onOpenChange={open => { if (!open) setPreview(undefined) }} title={preview?.path ?? 'File diff'} size="lg">
      {preview && projectId && <GitFileDiff key={JSON.stringify(preview)} projectId={projectId} request={preview} />}
    </Dialog>
    {advancedOpen && <CommitDialog fileCount={canCommit ? stagedFiles.length : 0} message={message} busy={busy}
      canGenerate={canGenerate} generating={generating} committing={committing} onStop={stopGeneration}
      canPush={!!repo?.hasRemote} canOpenPullRequest={!!repo?.canOpenPullRequest} notice={notice}
      onClose={() => { if (!busy) setAdvancedOpen(false) }} onCommit={commit} />}
    {commitResult && <CommitResultDialog result={commitResult} onClose={() => setCommitResult(undefined)} />}
    {syncResult?.syncDetails && <Dialog open title={syncResult.syncDetails.stopped ? 'Sync stopped' : 'Sync successful'} description={syncResult.message} className={commitStyles.resultDialog}
      data-sync-result hideClose onOpenChange={open => { if (!open) setSyncResult(undefined) }}
      actions={<Button size="sm" variant="primary" autoFocus onClick={() => setSyncResult(undefined)}>Done</Button>}>
      <dl className={commitStyles.receipt}>
        <dt>Branch</dt><dd>{syncResult.syncDetails.branch}</dd>
        <dt>Upstream</dt><dd>{syncResult.syncDetails.upstream}</dd>
        <dt>Incoming commits</dt><dd>{syncResult.syncDetails.pulled}</dd>
        <dt>Outgoing commits</dt><dd>{syncResult.syncDetails.pushed}</dd>
      </dl>
    </Dialog>}
    <Dialog open={!!discard} onOpenChange={open => { if (!open) setDiscard(undefined) }} title="Discard working changes?" size="sm" role="alertdialog" hideClose
      description={discard ? 'This discards working changes in ' + discard.paths.length +
        (discard.paths.length === 1 ? ' file.' : ' files.') + ' Staged changes stay intact. Untracked files go to the Recycle Bin.' : undefined}
      actions={<><Button variant="ghost" autoFocus onClick={() => setDiscard(undefined)}>Cancel</Button>
        <Button variant="destructive" className={styles.discardConfirm} disabled={!discard || busy} onClick={() => {
          if (!discard) return
          void execute({ kind: 'discard', ...discard })
          setDiscard(undefined)
        }}>Discard</Button></>} />
  </section>
}
