import { Folder, Terminal } from 'lucide-react'
import { useCallback, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Button } from '../ui/components/button/Button'
import { Badge } from '../ui/components/badge/Badge'
import { WorkspaceFileIcon } from '../layout/WorkspaceFileIcon'
import styles from './ChatActivity.module.css'


export interface ChatApprovalHandle { collapse: () => void }
export interface ChatApprovalPresentation { seen: boolean; open: boolean }
export type ApprovalDecision = 'approved' | 'denied'
export type ApprovalChange = { kind: 'edit' | 'create' | 'delete' | 'inspect' | 'command' | 'mcp'; path: string; folder?: boolean; summary?:string; command?:string; onInspect?: () => void }
const changeStatuses = {
  edit: { letter: 'M', label: 'Modified' },
  create: { letter: 'A', label: 'Added' },
  delete: { letter: 'D', label: 'Deleted' },
  inspect:{letter:'R',label:'Inspection'},
  command:{letter:'T',label:'Terminal'},
  mcp:{letter:'M',label:'MCP'},
} as const

export function ChatApprovalDock({ ref, changes, onDecision, composerMenuOpen, presentation, initialOpen = false, real=false }: {
  ref?: Ref<ChatApprovalHandle>
  changes: ApprovalChange[]
  onDecision: (decision: ApprovalDecision) => void
  composerMenuOpen: boolean
  presentation?: ChatApprovalPresentation
  initialOpen?: boolean
  real?:boolean
}) {
  const [open, setOpen] = useState(() => !composerMenuOpen && (presentation?.seen ? presentation.open : initialOpen))
  const autoPending = useRef(!presentation?.seen && !initialOpen && !composerMenuOpen)
  const panel = useId()
  const dockRef = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const detailClip = useRef<HTMLDivElement>(null)
  const autoOpenDelay = useRef<number>(0)
  useLayoutEffect(() => {
    const button = trigger.current
    const dock = button?.parentElement
    const dot = button?.firstElementChild
    const label = button?.children[1]
    if (!button || !dock || !dot || !label) return
    const measure = () => {
      const style = getComputedStyle(button)
      const border = getComputedStyle(dock)
      const range = document.createRange()
      range.selectNodeContents(label)
      const width = range.getBoundingClientRect().width + dot.getBoundingClientRect().width +
        parseFloat(style.columnGap) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) +
        parseFloat(border.borderLeftWidth) + parseFloat(border.borderRightWidth)
      dock.style.setProperty('--approval-closed-width', Math.ceil(width * 100) / 100 + 'px')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(label)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const clip = detailClip.current
    const content = clip?.firstElementChild
    if (!clip || !content) return
    const measure = () => clip.style.setProperty('--approval-content-height', content.getBoundingClientRect().height + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  const setExpanded = useCallback((next: boolean) => {
    autoPending.current = false
    if (presentation) {
      presentation.seen = true
      presentation.open = next
    }
    setOpen(next)
  }, [presentation])
  const collapse = useCallback(() => {
    window.clearTimeout(autoOpenDelay.current)
    setExpanded(false)
  }, [setExpanded])
  useImperativeHandle(ref, () => ({ collapse }), [collapse])
  useLayoutEffect(() => {
    // Only a newly arrived approval gets the entrance animation. Reopening an
    // existing conversation restores the saved state in its first frame.
    if (presentation && !presentation.seen) {
      presentation.seen = true
      presentation.open = open
    }
    if (autoPending.current) autoOpenDelay.current = window.setTimeout(() => setExpanded(true), 220)
    const outsideClick = (event: Event) => {
      const dock = dockRef.current
      if (dock && !event.composedPath().includes(dock)) collapse()
    }
    // Only conversation/composer clicks dismiss. Header tabs and History
    // navigation are outside this surface, so each tab keeps its state.
    const chat = dockRef.current?.closest('main')
    chat?.addEventListener('click', outsideClick, true)
    return () => {
      chat?.removeEventListener('click', outsideClick, true)
      window.clearTimeout(autoOpenDelay.current)
    }
  }, [collapse, setExpanded, presentation])
  useLayoutEffect(() => {
    if (composerMenuOpen) collapse()
  }, [composerMenuOpen, collapse])
  function reveal() {
    if (composerMenuOpen) return
    window.clearTimeout(autoOpenDelay.current)
    setExpanded(true)
  }
  return <div ref={dockRef} className={styles.approvalDock} data-expanded={open} data-approval-dock
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return
      event.stopPropagation()
      trigger.current?.focus()
      collapse()
    }}>
    <Button ref={trigger} size="sm" variant="ghost" className={styles.approvalTrigger} aria-label="Approvals needed"
      aria-description={changes.length + ' proposed changes'} aria-expanded={open} aria-controls={panel}
      onClick={reveal}>
      <span className={styles.approvalDot} aria-hidden="true" />
      <span>Approvals needed</span>
      {open && <Badge tone="warning" className={styles.approvalCount} aria-hidden="true">{changes.length}</Badge>}
    </Button>
    <div id={panel} ref={detailClip} inert={!open} className={styles.approvalDetails}>
      <ChatApproval changes={changes} onDecision={onDecision} real={real} />
    </div>
  </div>
}

function ChatApproval({ changes, onDecision, real }: {
  changes: ApprovalChange[]
  onDecision: (decision: ApprovalDecision) => void
  real:boolean
}) {
  return <section className={styles.approval} aria-label={real?'Approval request':'Mock approval request'}>
    <ul className={styles.approvalChanges}>{changes.map(({ kind, path, folder, onInspect,summary,command }) => {
      if(kind==='mcp')return <li key={kind+path} className={styles.commandApproval}>
        <p>Call MCP function</p>
        <p><code>{path}</code></p>
        <pre>{command}</pre>
        <p>This server may access external systems. Its actions are outside workspace Revert.</p>
      </li>
      if(kind==='command')return <li key={kind+path} className={styles.commandApproval}>
        <p><Terminal size={14} /> {summary??'Run terminal command'}</p>
        <p>Working directory: <code>{path}</code></p>
        <pre>{command}</pre>
        <p>The terminal runs with your user permissions, outside workspace isolation and Revert.</p>
      </li>
      const status = changeStatuses[kind]
      const filename = path.replace(/[\\/]$/, '').split(/[\\/]/).at(-1) ?? path
      const contents = <>
        {folder ? <Folder size={14} aria-hidden="true" /> : <WorkspaceFileIcon filename={filename} />}
        <span className={styles.approvalPath}>{summary??path}{folder && !path.endsWith('/') ? '/' : ''}</span>
        <span className={styles.approvalStatus} data-status={status.letter} role="img" aria-label={status.label}>{status.letter}</span>
      </>
      return <li key={kind + path} data-change={kind} className={onInspect ? styles.approvalInteractive : styles.approvalRow}>
        {onInspect ? <button type="button" className={styles.approvalRow} data-approval-inspect
          aria-label={(folder ? 'Reveal folder ' : 'Preview proposed changes to ') + path} onClick={onInspect}>{contents}</button> : contents}
      </li>
    })}</ul>
    <div className={styles.approvalActions}>
      <Button size="sm" variant="ghost" onClick={() => onDecision('denied')}>Deny</Button>
      <Button size="sm" variant="primary" onClick={() => onDecision('approved')}>Approve</Button>
    </div>
  </section>
}
