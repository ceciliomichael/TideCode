import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Ellipsis, Search, X } from 'lucide-react'
import { Input } from '../ui/components/input/Input'
import { workspaceNotifications } from '../../shared/notifications'
import { Button, IconButton } from '../ui/components/button/Button'
import { Dialog } from '../ui/components/dialog/Dialog'
import { Popover } from '../ui/components/popover/Popover'
import { ButtonGroup } from '../ui/components/button-group/ButtonGroup'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import { Skeleton } from '../ui/components/skeleton/Skeleton'
import chatSidebar from '../sidebar/ChatSidebar.module.css'
import compactField from '../../shared/CompactField.module.css'
import { Toggle } from '../ui/components/toggle/Toggle'
import { VscCaseSensitive, VscWholeWord, VscRegex, VscReplace, VscReplaceAll, VscPreserveCase } from '../ui/components/find-replace/internal/findReplaceIcons'
import find from '../ui/components/find-replace/FindReplace.module.css'
import type { ProjectReplaceOutcome, ProjectReplaceRequest, ProjectSearchMatch, ProjectSearchResults, WorkspaceResult } from '../../shared/projectWorkspace'
import { WorkspaceSearchResultsList } from './WorkspaceSearchResultsList'
import styles from './WorkspaceSearchPanel.module.css'

interface SearchProps {
  projectId: string | null
  onOpen: (match: ProjectSearchMatch) => void
  onReplace: (request: ProjectReplaceRequest, paths: string[]) => Promise<WorkspaceResult<ProjectReplaceOutcome>>
}

function SearchOverflow({ label, children, active }: { label: string; children: ReactNode; active: boolean }) {
  return <Popover label={label} iconOnly align="end" panelWidth={168}
    className={styles.optionsOverflow} data-filters-active={active}
    triggerProps={{ size: 'sm', variant: 'ghost', className: styles.overflowTrigger }}
    triggerContent={<Ellipsis size={16} />}>
    <ButtonGroup className={find.actions + ' ' + styles.overflowControls} label={label}>{children}</ButtonGroup>
  </Popover>
}

export function WorkspaceSearchPanel({ projectId, onOpen, onReplace }: SearchProps) {
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [regex, setRegex] = useState(false)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [replaceText, setReplaceText] = useState('')
  const [preserveCase, setPreserveCase] = useState(false)
  const [selected, setSelected] = useState<ProjectSearchMatch>()
  const [replaceNotice, setReplaceNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [confirmAll, setConfirmAll] = useState(false)
  const [refresh, setRefresh] = useState(0)
  // Activity re-connects effects when returning to Search. Keep completed
  // results and their guarded Replace request; retry only interrupted work.
  const settledSearch = useRef(false)
  const latestRequest = useRef<string | undefined>(undefined)
  const [result, setResult] = useState<WorkspaceResult<ProjectSearchResults>>()
  const input = useRef<HTMLInputElement>(null)
  const optionsBlock = useRef<HTMLDivElement>(null)
  const replaceToggle = useRef<HTMLButtonElement>(null)
  const [visibleOptions, setVisibleOptions] = useState({ search: 3, replace: 3 })
  const visibleRef = useRef(visibleOptions)
  useLayoutEffect(() => {
    const node = optionsBlock.current, toggle = replaceToggle.current
    if (!node || !toggle) return
    // 28px icon buttons with 2px internal gaps. Reserve one slot for overflow
    // only if all three controls do not fit; retain every remaining slot.
    const count = (width: number) => {
      const slots = Math.max(0, Math.floor((width + 2) / 30))
      return slots >= 3 ? 3 : Math.max(0, slots - 1)
    }
    let available = node.clientWidth, toggleWidth = toggle.getBoundingClientRect().width
    const apply = () => {
      const next = { search: count(available - 18 - toggleWidth), replace: count(available - 16) }
      if (visibleRef.current.search === next.search && visibleRef.current.replace === next.replace) return
      visibleRef.current = next
      setVisibleOptions(next)
    }
    apply()
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (entry.target === node) available = entry.contentRect.width
        else if (entry.target === toggle) toggleWidth = entry.borderBoxSize[0]?.inlineSize ?? toggleWidth
      }
      apply()
    })
    observer.observe(node)
    observer.observe(toggle)
    return () => observer.disconnect()
  }, [])
  const instance = useId()
  const generation = useRef(0)
  const term = query.trim() ? query : ''

  // Activity reconnects layout effects when this retained sidebar is shown again.
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const bridge = window.tidecodeProjects
    if (!projectId || !term || !bridge || settledSearch.current) return
    const epoch = ++generation.current
    const request = instance + ':' + epoch
    let active = true
    let pending = false
    const debounce = window.setTimeout(() => {
      pending = true
      void bridge.searchProject(projectId, request, term, { matchCase, wholeWord, regex }).then(
        value => {
          pending = false
          if (!active || epoch !== generation.current) return
          settledSearch.current = true
          latestRequest.current = value.ok ? request : undefined
          setResult(value)
        },
        () => {
          pending = false
          if (!active || epoch !== generation.current) return
          settledSearch.current = true
          setResult({ ok: false, message: 'Search is unavailable.' })
        },
      )
    }, 100)
    return () => {
      active = false
      window.clearTimeout(debounce)
      if (pending) void bridge.cancelSearch(request).catch(() => undefined)
    }
  }, [instance, matchCase, projectId, refresh, regex, term, wholeWord])

  const groups = useMemo(() => {
    const next = new Map<string, ProjectSearchMatch[]>()
    if (result?.ok) {
      for (const match of result.value.matches) {
        const group = next.get(match.path)
        if (group) group.push(match)
        else next.set(match.path, [match])
      }
    }
    return next
  }, [result])
  const searching = !!projectId && !!term && !settledSearch.current

  function invalidateSearch() {
    generation.current++
    settledSearch.current = false
    latestRequest.current = undefined
    setResult(undefined)
    setSelected(undefined)
  }

  function changeOption(setOption: (value: boolean) => void, value: boolean) {
    invalidateSearch()
    setReplaceNotice('')
    setOption(value)
  }
  function changeQuery(value: string) {
    if (value === query) return
    invalidateSearch()
    setQuery(value)
    setReplaceNotice('')
  }

  const current = !searching && result?.ok && selected && result.value.matches.includes(selected) ? selected : undefined
  const matchCount = result?.ok ? result.value.matches.length : 0
  const canReplaceAll = !searching && !!result?.ok && !result.value.limited && matchCount > 0

  const openMatch = useCallback((match: ProjectSearchMatch) => {
    if (searching || !latestRequest.current) return
    setSelected(match)
    onOpen(match)
  }, [searching, onOpen])

  async function replace(target: ProjectSearchMatch | 'all') {
    const searchRequest = latestRequest.current
    if (busyRef.current || !searchRequest || (target === 'all' ? !canReplaceAll : target !== current)) return
    const paths = target === 'all' ? [...groups.keys()] : [target.path]
    const selection = target === 'all' ? 'all' : { path: target.path, line: target.line, column: target.column }
    busyRef.current = true
    setBusy(true)
    setConfirmAll(false)
    setReplaceNotice('')
    try {
      const response = await onReplace({ searchRequest, target: selection, replacement: replaceText, preserveCase }, paths)
      if (!response.ok) {
        setReplaceNotice(response.message)
        workspaceNotifications.publish({ source: 'Files', severity: 'error', message: response.message, scope: projectId ?? undefined, context: 'Search and Replace' })
      } else {
        const { replaced, changed, skipped } = response.value
        const summary = replaced ? 'Replaced ' + replaced + (replaced === 1 ? ' match' : ' matches') +
          ' in ' + changed.length + (changed.length === 1 ? ' file.' : ' files.') : 'No files changed.'
        const first = skipped[0]
        const notice = summary + (first ? ' Skipped ' + skipped.length + (skipped.length === 1 ? ' file: ' : ' files. First: ') +
          first.path + ' — ' + first.reason : '')
        setReplaceNotice(notice)
        workspaceNotifications.publish({ source: 'Files', severity: first ? 'warning' : 'success', message: notice, scope: projectId ?? undefined, context: 'Search and Replace' })
      }
    } catch {
      setReplaceNotice('Could not verify all changes. Search again before retrying.')
      workspaceNotifications.publish({ source: 'Files', severity: 'error', message: 'Could not verify all changes. Search again before retrying.', scope: projectId ?? undefined, context: 'Search and Replace' })
    } finally {
      invalidateSearch()
      setRefresh(value => value + 1)
      busyRef.current = false
      setBusy(false)
    }
  }

  const filters = [
    { id: 'case', label: 'Match case', icon: <VscCaseSensitive />, pressed: matchCase, toggle: () => changeOption(setMatchCase, !matchCase) },
    { id: 'word', label: 'Match whole word', icon: <VscWholeWord />, pressed: wholeWord, toggle: () => changeOption(setWholeWord, !wholeWord) },
    { id: 'regex', label: 'Use regular expression', icon: <VscRegex />, pressed: regex, toggle: () => changeOption(setRegex, !regex) },
  ]
  const hiddenFilters = filters.slice(visibleOptions.search)
  function filterButton(filter: typeof filters[number], overflow = false) {
    return <Toggle key={filter.id} size="sm" iconOnly={!overflow} label={filter.label}
      className={overflow ? styles.overflowButton : undefined}
      title={overflow ? undefined : filter.label}
      pressed={filter.pressed} disabled={!projectId || busy} onPressedChange={filter.toggle}>
      {overflow ? filter.label : filter.icon}
    </Toggle>
  }
  function replacementButton(index: number, overflow = false) {
    const className = overflow ? styles.overflowButton : undefined
    if (index === 0) return <Toggle key="preserve" size="sm" iconOnly={!overflow} label="Preserve case"
      title={overflow ? undefined : 'Preserve case'}
      className={className} pressed={preserveCase} onPressedChange={setPreserveCase} disabled={!projectId || busy}>
      {overflow ? 'Preserve case' : <VscPreserveCase />}
    </Toggle>
    const label = index === 1 ? 'Replace current match' : 'Replace all matches'
    const icon = index === 1 ? <VscReplace /> : <VscReplaceAll />
    const disabled = index === 1 ? !current || busy : !canReplaceAll || busy
    const activate = () => {
      if (index === 1) { if (current) void replace(current) }
      else setConfirmAll(true)
    }
    return overflow ? <Button key={label} variant="ghost" size="sm" align="start" className={className}
      aria-label={label} disabled={disabled} onClick={activate}>{label}</Button>
      : <IconButton key={label} variant="ghost" size="sm" label={label}
        title={index === 1 && !current ? 'Select a match first' : index === 2 && result?.ok && result.value.limited ? 'Narrow the search before replacing all' : label}
        disabled={disabled} onClick={activate}>{icon}</IconButton>
  }
  const replacementIndices = [0, 1, 2]

  return <section className={styles.panel} aria-label="Workspace search">
    <header className={chatSidebar.header + ' ' + styles.searchForm} data-search-toolbar>
      <div className={styles.searchField}>
        <Input ref={input} variant="outline" className={compactField.field + ' ' + styles.query} type="text" placeholder="Search files"
          leadingIcon={<Search size={16} />} aria-label="Search project files"
          value={query} onValueChange={changeQuery} disabled={!projectId || busy}
          autoComplete="off" spellCheck={false} maxLength={256} onKeyDown={event => {
            if (event.key === 'Escape' && query) { event.preventDefault(); changeQuery('') }
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              const first = !searching && result?.ok ? result.value.matches[0] : undefined
              if (first) { event.preventDefault(); openMatch(first) }
            }
          }} />
        {query && <span className={styles.clearSlot}>
          <IconButton size="sm" variant="ghost" disabled={busy} label="Clear search" title="Clear search" className={styles.clear}
            onClick={() => { changeQuery(''); input.current?.focus() }}><X size={15} /></IconButton>
        </span>}
      </div>
      <div ref={optionsBlock} className={find.root + ' ' + styles.optionsBlock} data-size="sm">
        <div className={styles.toolbarRow}>
          <ButtonGroup className={find.actions} label="Replace options">
            <Toggle ref={replaceToggle} size="sm" pressed={replaceOpen} aria-controls={instance + '-replace'} aria-expanded={replaceOpen}
              onPressedChange={setReplaceOpen} disabled={busy} label={replaceOpen ? 'Hide replace' : 'Show replace'} className={styles.replaceToggle + ' ' + compactField.disclosure}
              leadingIcon={replaceOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}>Replace</Toggle>
          </ButtonGroup>
          <ButtonGroup className={find.actions + ' ' + styles.fitGroup} label="Search options">
            {filters.slice(0, visibleOptions.search).map(filter => filterButton(filter))}
            {!!hiddenFilters.length && <SearchOverflow label="More search options" active={hiddenFilters.some(filter => filter.pressed)}>
              {hiddenFilters.map(filter => filterButton(filter, true))}
            </SearchOverflow>}
          </ButtonGroup>
        </div>
        <div id={instance + '-replace'} className={styles.replaceArea} hidden={!replaceOpen}>
          <Input variant="outline" className={compactField.field} aria-label="Replace" placeholder="Replace"
            leadingIcon={<VscReplace />} value={replaceText} onValueChange={setReplaceText} autoComplete="off" spellCheck={false}
            maxLength={4096} disabled={!projectId || busy} onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && current) {
                event.preventDefault()
                void replace(current)
              }
            }} />
          <div className={styles.toolbarRow}>
            {visibleOptions.replace >= 1 && <ButtonGroup className={find.actions} label="Replacement options">
              {replacementButton(0)}
            </ButtonGroup>}
            <ButtonGroup className={find.actions + ' ' + styles.fitGroup + ' ' + styles.replacementOverflow} label="Replacement actions">
              {replacementIndices.slice(1, visibleOptions.replace).map(index => replacementButton(index))}
              {visibleOptions.replace < 3 && <SearchOverflow label="More replacement options" active={visibleOptions.replace === 0 && preserveCase}>
                {replacementIndices.slice(visibleOptions.replace).map(index => replacementButton(index, true))}
              </SearchOverflow>}
            </ButtonGroup>
          </div>
        </div>
      </div>
    </header>
    {(busy || replaceNotice) && <p className={styles.status} role="status" aria-label="Replacement status">
      {busy ? 'Replacing matches…' : replaceNotice}
    </p>}
    <Dialog open={confirmAll} onOpenChange={setConfirmAll} size="sm"
      title="Replace all matches?"
      description={'Replace ' + matchCount + (matchCount === 1 ? ' match' : ' matches') + ' in ' +
        groups.size + (groups.size === 1 ? ' file' : ' files') + '? Files that changed since the search will be skipped.'}
      actions={<>
        <Button autoFocus size="sm" variant="ghost" onClick={() => setConfirmAll(false)}>Cancel</Button>
        <Button size="sm" variant="primary" onClick={() => void replace('all')}>Replace all</Button>
      </>} />
    {searching ? <div data-search-skeleton role="status" aria-label="Searching project files" aria-busy="true" className={styles.resultsSkeleton}>
      <div className={styles.status + ' ' + styles.summaryLine}><Skeleton data-search-status-skeleton shape="text" className={styles.statusSkeleton} /></div>
      {[2, 1, 2].map((count, group) => <div key={group}>
        <div className={styles.skeletonGroup}>
          <Skeleton className={styles.skeletonIcon} />
          <Skeleton className={styles.skeletonIcon} />
          <Skeleton className={styles.skeletonName} />
          <Skeleton className={styles.skeletonFolder} />
          <Skeleton className={styles.skeletonCount} />
        </div>
        {Array.from({ length: count }, (_, match) => <div key={match} className={styles.skeletonMatch}>
          <Skeleton className={styles.skeletonLine} />
          <Skeleton className={styles.skeletonSnippet} style={{ width: match % 2 ? '66%' : '85%' }} />
        </div>)}
      </div>)}
    </div> : !groups.size ? <div className={styles.empty} data-search-empty role="status">
      <EmptyState size="compact" icon={<Search size={20} />}
        title={!projectId ? 'No project open' : !term ? 'Search project files'
          : result?.ok ? 'No matches found.' : 'Search unavailable'}
        description={!projectId ? 'Open a project to search its files.'
          : !term ? 'Enter text to find matches across the project.'
          : !result ? undefined
          : !result.ok ? result.message
          : result.value.limited ? 'Search limit reached. Try a more specific term.' : 'Try a different search term.'} />
    </div> : <>
    <div className={styles.status} role="status">
      <div className={styles.summaryLine}>{result?.ok && (result.value.matches.length + (result.value.matches.length === 1 ? ' match in ' : ' matches in ') +
        groups.size + (groups.size === 1 ? ' file' : ' files'))}</div>
      {result?.ok && result.value.limited && <div className={styles.limitNotice}>Search limit reached; try a more specific term.</div>}
    </div>
    <WorkspaceSearchResultsList groups={groups} current={current || undefined} busy={busy} searching={searching} onOpen={openMatch} />
    </>}
  </section>
}
