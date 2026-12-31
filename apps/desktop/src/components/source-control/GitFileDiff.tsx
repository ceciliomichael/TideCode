import { useEffect, useRef, useState } from 'react'
import type { editor as Monaco } from 'monaco-editor'
import type { GitDiff, GitDiffRequest } from '../../shared/projectGit'
import type { WorkspaceResult } from '../../shared/projectWorkspace'
import { DiffViewer } from '../ui/components/diff-viewer/DiffViewer'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './SourceControlPanel.module.css'

const foldControl = '.diff-hidden-lines .default-control'
const foldLabel = '.diff-hidden-lines .content-row > span'
const foldAction = 'Show unchanged region'

export function GitFileDiff({ projectId, request, inTab = false, hideUnchanged = true, selected = true, viewState, onCacheBytes }: {
  projectId: string
  request: GitDiffRequest
  inTab?: boolean
  hideUnchanged?: boolean
  selected?: boolean
  viewState?: { current?: Monaco.IDiffEditorViewState | null }
  onCacheBytes?: (bytes: number) => void
}) {
  const [diff, setDiff] = useState<WorkspaceResult<GitDiff>>()
  const [maxHeight, setMaxHeight] = useState(480)
  const [foldHint, setFoldHint] = useState<Element>()
  const surface = useRef<HTMLElement>(null)
  const loadedCommit = useRef<string | undefined>(undefined)
  const report = useRef(onCacheBytes)
  report.current = onCacheBytes
  useEffect(() => {
    const commitKey = request.kind === 'commit' ? JSON.stringify([projectId, request]) : undefined
    if (!selected || (commitKey && loadedCommit.current === commitKey)) return
    let current = true
    const bridge = window.tidecodeProjects
    const remember = (result: WorkspaceResult<GitDiff>) => {
      if (!current) return
      if (result.ok) {
        if (commitKey) loadedCommit.current = commitKey
        report.current?.(512 * 1024 + (result.value.before.length + result.value.after.length) * 16)
      }
      setDiff(previous => previous?.ok && result.ok &&
        previous.value.before === result.value.before && previous.value.after === result.value.after ? previous : result)
    }
    if (bridge) void bridge.gitDiff(projectId, request).then(remember,
      () => remember({ ok: false, message: 'Could not load this diff.' }))
    return () => { current = false }
  }, [projectId, request, selected])
  useEffect(() => {
    const body = surface.current
    if (!inTab || !body || !selected) return
    const measure = () => { if (body.clientHeight > 0) setMaxHeight(Math.max(100, body.clientHeight)) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [inTab, selected])
  useEffect(() => {
    const body = surface.current
    if (!body || !hideUnchanged || !diff?.ok || !selected) return
    // Monaco recreates these controls as folded regions enter the viewport.
    // Strip native titles as soon as they render, not after the pointer arrives.
    const prepare = () => {
      for (const control of body.querySelectorAll(foldControl + '[title]')) {
        control.setAttribute('aria-label', foldAction)
        control.removeAttribute('title')
      }
      for (const label of body.querySelectorAll(foldLabel + '[title]')) label.removeAttribute('title')
    }
    prepare()
    const observer = new MutationObserver(records => {
      if (records.some(record => record.addedNodes.length > 0)) prepare()
    })
    observer.observe(body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [diff, hideUnchanged, selected])
  return <section ref={surface} aria-label="Git file diff" data-editor-git-diff={inTab && selected || undefined} aria-busy={!diff} className={inTab ? styles.editorDiff : undefined}
    onPointerMove={event => {
      const control = event.pointerType !== 'touch' && event.target instanceof Element
        ? event.target.closest(foldControl + ', ' + foldLabel) : null
      if (!control || !event.currentTarget.contains(control)) {
        setFoldHint(undefined)
        return
      }

      setFoldHint(control)
    }}
    onPointerDown={() => setFoldHint(undefined)}
    onPointerLeave={() => setFoldHint(undefined)}
    onScrollCapture={() => setFoldHint(undefined)}>
    {diff?.ok ? <DiffViewer filename={request.path} oldContent={diff.value.before} newContent={diff.value.after}
      layout="stacked" mode={inTab ? 'inline' : 'compact'} hideUnchangedRegions={hideUnchanged} maxHeight={maxHeight}
      showHeader={false} copy={false} loadingFallback={null} viewState={viewState} />
      : diff && <p className={styles.clean} role="alert">{diff.message}</p>}
    {hideUnchanged && foldHint?.isConnected && <Tooltip target={foldHint} content={foldHint.matches(foldControl) ? foldAction : "Double-click to unfold"} side="right" />}
  </section>
}
