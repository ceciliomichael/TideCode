import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import type { ProjectSearchMatch } from '../../shared/projectWorkspace'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import styles from './WorkspaceSearchPanel.module.css'

const groupHeight = 30
const matchHeight = 28
const overscan = 224

interface ResultsProps {
  groups: ReadonlyMap<string, ProjectSearchMatch[]>
  current?: ProjectSearchMatch
  busy: boolean
  searching: boolean
  onOpen: (match: ProjectSearchMatch) => void
}

// Mount only the viewport's tooltip/icon instances on long result lists. All
// matches remain available to the guarded Replace All snapshot.
export const WorkspaceSearchResultsList = memo(function WorkspaceSearchResultsList({ groups, current, busy, searching, onOpen }: ResultsProps) {
  const list = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<number | undefined>(undefined)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [viewport, setViewport] = useState({ top: 0, height: 480 })
  const { layout, rowOffsets, height } = useMemo(() => {
    let height = 0
    const rowOffsets: number[] = []
    const layout = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([path, matches]) => {
      const open = !collapsed.has(path)
      const top = height
      const row = rowOffsets.length
      rowOffsets.push(height)
      height += groupHeight
      if (open) for (let i = 0; i < matches.length; i++) { rowOffsets.push(height); height += matchHeight }
      return { path, matches, open, top, bottom: height, row }
    })
    return { layout, rowOffsets, height }
  }, [groups, collapsed])
  const virtual = rowOffsets.length > 128

  useLayoutEffect(() => { pendingFocus.current = undefined }, [groups])

  const measure = useCallback(() => {
    const element = list.current
    if (!element) return
    const top = element.scrollTop, height = element.clientHeight
    setViewport(previous => previous.top === top && previous.height === height ? previous : { top, height })
  }, [])

  useLayoutEffect(() => {
    const element = list.current
    if (!virtual || !element) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [virtual, height, measure])

  useLayoutEffect(() => {
    const row = pendingFocus.current
    if (row === undefined) return
    const target = list.current?.querySelector<HTMLElement>('[data-search-row="' + row + '"]')
    if (target) { pendingFocus.current = undefined; target.focus({ preventScroll: true }) }
  })

  function navigateWindow(event: KeyboardEvent<HTMLDivElement>) {
    if (!virtual || event.key !== 'Tab' || !(event.target instanceof HTMLElement)) return
    const row = event.target.closest<HTMLElement>('[data-search-row]')
    const element = list.current
    if (!row || !element) return
    const next = Number(row.dataset.searchRow) + (event.shiftKey ? -1 : 1)
    if (next < 0 || next >= rowOffsets.length || element.querySelector('[data-search-row="' + next + '"]')) return
    if (busy || searching) return
    event.preventDefault()
    pendingFocus.current = next
    element.scrollTop = Math.max(0, rowOffsets[next] - groupHeight)
    measure()
  }

  const viewHeight = viewport.height || 480
  const viewTop = Math.min(viewport.top, Math.max(0, height - viewHeight))
  const start = virtual ? Math.max(0, viewTop - overscan) : 0
  const end = virtual ? viewTop + viewHeight + overscan : height
  const visible = virtual ? layout.filter(group => group.bottom > start && group.top < end) : layout

  return <div ref={list} className={styles.results} data-workspace-edge-fade data-virtualized={virtual || undefined} aria-busy={searching}
    onScroll={virtual ? measure : undefined} onKeyDown={navigateWindow}>
    {virtual && <div aria-hidden="true" style={{ height: visible[0]?.top ?? 0 }} />}
    {visible.map(({ path, matches, open, top, row }) => {
      const slash = path.lastIndexOf('/')
      const name = path.slice(slash + 1)
      const folder = slash < 0 ? '' : path.slice(0, slash)
      const first = open && virtual ? Math.max(0, Math.min(matches.length, Math.floor((start - top - groupHeight) / matchHeight))) : 0
      const last = open && virtual ? Math.max(first, Math.min(matches.length, Math.ceil((end - top - groupHeight) / matchHeight))) : matches.length
      return <details key={path} open={open} onToggle={event => {
        const nextOpen = event.currentTarget.open
        if (nextOpen === open) return
        setCollapsed(previous => {
          const next = new Set([...previous].filter(path => groups.has(path)))
          if (nextOpen) next.delete(path)
          else next.add(path)
          return next
        })
      }}>
        <summary className={styles.group} data-search-row={row}>
          <Tooltip className={styles.rowTooltip} side="right" content={<span className={styles.tooltipPath}>{path}</span>}>
            <span className={styles.groupContent} tabIndex={-1}>
              <ChevronDown size={14} className={styles.chevron} aria-hidden="true" />
              <WorkspaceFileIcon filename={name} />
              <span className={styles.name}>{name}</span>
              {folder && <span className={styles.folder}>{folder}</span>}
              <span className={styles.count}>{matches.length}</span>
            </span>
          </Tooltip>
        </summary>
        {open && <>
          {first > 0 && <div aria-hidden="true" style={{ height: first * matchHeight }} />}
          {matches.slice(first, last).map((match, index) => <Tooltip key={match.line + ':' + match.column} className={styles.rowTooltip + ' ' + styles.matchTooltip}
            side="right" align="start" content={<code className={styles.tooltipLine}>
              {(match.before + match.match + match.after).trimStart().split(/(\S{48,})/u)
                .map((part, index) => index % 2 ? <span key={index} className={styles.tooltipLongToken}>{part}</span> : part)}
            </code>}>
            <button type="button" className={styles.match} data-search-row={row + first + index + 1}
              aria-current={current === match || undefined} disabled={busy || searching} onClick={() => onOpen(match)}
              aria-label={path + ', line ' + match.line + ', column ' + match.column + ': ' + match.match}>
              <span className={styles.line}>{match.line}</span>
              <span className={styles.snippet}>{match.before}<mark>{match.match}</mark>{match.after}</span>
            </button>
          </Tooltip>)}
          {last < matches.length && <div aria-hidden="true" style={{ height: (matches.length - last) * matchHeight }} />}
        </>}
      </details>
    })}
    {virtual && <div aria-hidden="true" style={{ height: Math.max(0, height - (visible.at(-1)?.bottom ?? 0)) }} />}
  </div>
})
