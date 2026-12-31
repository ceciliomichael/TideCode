import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { Textarea } from '../ui/components/input/Input'
import { createPortal } from 'react-dom'
import { Folder } from 'lucide-react'
import type { ProjectMentionEntry } from '../../shared/projectWorkspace'
import type { ChatAttachment } from '../../shared/chatHistory'
import { useMentionAnchor } from './useMentionAnchor'
import { AttachmentHoverPreview, canPreviewMention } from './AttachmentHoverPreview'
import { WorkspaceFileIcon } from '../layout/WorkspaceFileIcon'
import { chooseMention, insertBoundMentions, isAttachmentPath, mentionTrigger, nativeDraftEdit, type ComposerDraft } from '../../shared/composerMentions'
import { endExplorerMentionDrag, readExplorerMentionDrag } from '../../shared/explorerDrag'
import styles from './ChatComposer.module.css'
import highlight from './MentionHighlights.module.css'

type Props = {
  label?: string
  inline?: boolean
  field: RefObject<HTMLTextAreaElement | null>; projectId?: string; threadId?: string; attachmentRevision?: string; draft: ComposerDraft
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  onOpenChange: (open: boolean) => void
  onChange: (next: ComposerDraft) => void; onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
}
type Results = { key: string; entries: ProjectMentionEntry[]; limited?: boolean; error?: string }

export function FileMentionInput({ field, projectId, threadId, attachmentRevision, draft, onChange, onKeyDown, onPaste, onOpenChange, label = 'Message', inline = false }: Props) {
  const menuId = useId()
  const backdrop = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const rowList = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)
  const [hoveredImage, setHoveredImage] = useState<{ path: string; target: HTMLElement } | null>(null)
  const [composing, setComposing] = useState(false)
  const [caret, setCaret] = useState(-1)
  const [dismissed, dismiss] = useState<string | null>(null)
  const [results, setResults] = useState<Results | null>(null)
  const [attachments, setAttachments] = useState<{ threadId: string; revision?: string; entries: ChatAttachment[]; error?: string } | null>(null)
  const [active, setActive] = useState(0)
  const [keyboardNavigation, setKeyboardNavigation] = useState(false)
  const targetCaret = useRef<number | null>(null)
  const trigger = focused && !composing && caret >= 0 ? mentionTrigger(draft, caret) : null
  const query = trigger?.query
  const queryKey = trigger && JSON.stringify([projectId, threadId, trigger.start, query])
  const visible = !!queryKey && queryKey !== dismissed
  const matches = results?.key === queryKey ? results : null
  const attachmentMatches = attachments?.threadId === threadId && attachments?.revision === attachmentRevision ? attachments : null
  const attachmentQuery = query?.trim().toLocaleLowerCase() ?? ''
  const imagePaths = attachmentMatches?.entries.filter(item =>
    !attachmentQuery || item.name.toLocaleLowerCase().includes(attachmentQuery) ||
    item.path.toLocaleLowerCase().replace(/^@/, '').includes(attachmentQuery.replace(/^@/, '')))
    .sort((a, b) => Number(b.name.toLocaleLowerCase().startsWith(attachmentQuery)) - Number(a.name.toLocaleLowerCase().startsWith(attachmentQuery)))
    .slice(0, 64) ?? []
  // Attachments are chat-scoped and independent from a workspace project.
  const paths = [...imagePaths, ...(matches?.entries ?? []).filter(item => !isAttachmentPath(item.path))]
  const index = Math.min(active, Math.max(0, (paths?.length ?? 0) - 1))
  const hasMarks = !composing && draft.mentions.length > 0
  const showMirror = hasMarks || visible
  useLayoutEffect(() => { onOpenChange(visible) }, [visible, onOpenChange])

  useEffect(() => {
    const bridge = window.tidecodeChatHistory
    if (!visible || !threadId || !bridge?.listAttachments) return
    let live = true
    void bridge.listAttachments(threadId).then(result => {
      if (!live) return
      setAttachments(result.ok ? { threadId, revision: attachmentRevision, entries: result.value } :
        { threadId, revision: attachmentRevision, entries: [], error: result.message })
    }).catch(() => { if (live) setAttachments({ threadId, revision: attachmentRevision, entries: [], error: 'Could not find chat attachments.' }) })
    return () => { live = false }
  }, [visible, threadId, attachmentRevision])

  useEffect(() => {
    const bridge = window.tidecodeProjects
    if (!visible || !queryKey || query === undefined || !projectId || !bridge) return
    let live = true, started = false
    const request = crypto.randomUUID()
    const timer = window.setTimeout(() => {
      started = true
      void bridge.findMentionFiles(projectId, request, query).then(result => {
        if (live) setResults(result.ok ? { key: queryKey, ...result.value } : { key: queryKey, entries: [], error: result.message })
      }).catch(() => { if (live) setResults({ key: queryKey, entries: [], error: 'Could not find project items.' }) })
    }, query ? 70 : 0)
    return () => { live = false; clearTimeout(timer); if (started) void bridge.cancelMentionFiles(request).catch(() => {}) }
  }, [visible, queryKey, query, projectId])

  // The overlay's text width is the actual native content viewport, including
  // any scrollbar reservation. Only pay for measuring while it paints marks.
  useLayoutEffect(() => {
    const input = field.current, layer = backdrop.current
    if (!showMirror || !input || !layer) return
    const sync = () => {
      layer.style.width = input.clientWidth + 'px'
      layer.style.height = input.clientHeight + 'px'
      layer.scrollTop = input.scrollTop
      layer.scrollLeft = input.scrollLeft
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(input)
    input.addEventListener('scroll', sync, { passive: true })
    return () => { observer.disconnect(); input.removeEventListener('scroll', sync) }
  }, [field, showMirror])
  useLayoutEffect(() => {
    const input = field.current
    if (targetCaret.current !== null && input) {
      const next = targetCaret.current
      targetCaret.current = null
      input.setSelectionRange(next, next)
    }
    if (input && backdrop.current) backdrop.current.scrollTop = input.scrollTop
  }, [draft.text, field])
  useMentionAnchor(field, marker, menu, visible && trigger ? JSON.stringify([projectId,threadId,trigger.start]) : null, query, inline)
  useEffect(() => {
    const list = rowList.current, row = list?.children[index]
    if (!visible || !paths?.length || !list || !row) return
    const bounds = list.getBoundingClientRect(), selected = row.getBoundingClientRect()
    if (selected.top < bounds.top) list.scrollTop += selected.top - bounds.top
    else if (selected.bottom > bounds.bottom) list.scrollTop += selected.bottom - bounds.bottom
  }, [visible, paths, index])

  useLayoutEffect(() => { setHoveredImage(null) }, [draft.text, threadId, projectId])
  function previewImage(event: PointerEvent<HTMLTextAreaElement>) {
    if (event.pointerType === 'touch' || !backdrop.current) return
    const target = Array.from(backdrop.current.querySelectorAll<HTMLElement>('mark[data-image-path]')).find(mark =>
      Array.from(mark.getClientRects()).some(rect => event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom))
    const path = target?.dataset.imagePath
    setHoveredImage(previous => previous?.target === target ? previous : target && path ? { target, path } : null)
  }

  function dragOver(event: DragEvent<HTMLTextAreaElement>) {
    if (!readExplorerMentionDrag(event.dataTransfer, projectId, 'over')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }
  function dropMentions(event: DragEvent<HTMLTextAreaElement>) {
    if (!readExplorerMentionDrag(event.dataTransfer, projectId, 'over')) return
    event.preventDefault()
    event.stopPropagation()
    const nativePaths = event.dataTransfer.files.length ? window.tidecodeProjects?.getDroppedPaths?.(Array.from(event.dataTransfer.files)) ?? [] : []
    const entries = readExplorerMentionDrag(event.dataTransfer, projectId, 'drop', nativePaths)
    endExplorerMentionDrag()
    if (!entries?.length) return
    const input = event.currentTarget
    // Keep adjacent text and any already bound token intact. Inserting at the
    // current native composer caret makes this the same as an attachment pick.
    const next = insertBoundMentions(draft, input.selectionEnd, entries)
    targetCaret.current = next.caret
    dismiss(queryKey)
    setActive(0)
    setCaret(next.caret)
    input.focus({ preventScroll: true })
    onChange(next.draft)
  }

  function syncSelection() {
    const input = field.current
    if (input) {
      setFocused(document.activeElement === input)
      setCaret(input.selectionStart === input.selectionEnd ? input.selectionStart : -1)
    }
  }
  function select(entry: ProjectMentionEntry) {
    if (!trigger || !field.current) return
    const next = chooseMention(draft, trigger.start, caret, entry.path, entry.kind)
    targetCaret.current = next.caret
    dismiss(queryKey)
    setActive(0)
    setCaret(next.caret)
    field.current.focus({ preventScroll: true })
    onChange(next.draft)
  }
  function keyboard(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || composing) return
    const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    if (visible && plain) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(queryKey); return }
      if (paths?.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        setKeyboardNavigation(true)
        setActive((index + (event.key === 'ArrowDown' ? 1 : -1) + paths.length) % paths.length)
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && paths?.length) {
        event.preventDefault(); select(paths[index]); return
      }
      if (event.key === 'Enter' && ((projectId && !matches) || (threadId && window.tidecodeChatHistory?.listAttachments && !attachmentMatches))) { event.preventDefault(); return }
    }
    const input = event.currentTarget
    if (plain && input.selectionStart === input.selectionEnd) {
      const pos = input.selectionStart
      const backward = event.key === 'ArrowLeft' || event.key === 'Backspace'
      const forward = event.key === 'ArrowRight' || event.key === 'Delete'
      const item = draft.mentions.find(m => backward ? pos > m.start && pos <= m.end : forward && pos >= m.start && pos < m.end)
      if (item && (backward || forward)) {
        if (event.key === 'Backspace' || event.key === 'Delete') {
          // Let the native deletion execute, including its edit/undo event.
          input.setSelectionRange(item.start, item.end)
        } else {
          event.preventDefault()
          const next = backward ? item.start : item.end
          input.setSelectionRange(next, next)
          syncSelection()
        }
        return
      }
    }
    onKeyDown(event)
  }
  const plain = (start: number, end: number) => {
    if (!visible || !trigger || trigger.start < start || caret > end) return draft.text.slice(start, end)
    return <>{draft.text.slice(start, trigger.start)}<span ref={marker} data-mention-trigger>{draft.text.slice(trigger.start, caret)}</span>{draft.text.slice(caret, end)}</>
  }
  let previous = 0
  return <div className={styles.mentionField}>
    {showMirror && <div ref={backdrop} aria-hidden="true" data-paint={hasMarks} className={styles.mentionBackdrop}>
      {draft.mentions.map(item => {
        const before = plain(previous, item.start)
        previous = item.end
        return <Fragment key={item.start}>{before}<mark className={highlight.mark} data-kind={item.kind} data-attachment-path={isAttachmentPath(item.path) ? item.path : undefined} data-image-path={canPreviewMention(item.path, item.kind, threadId, projectId) ? item.path : undefined}>{item.label}</mark></Fragment>
      })}{plain(previous, draft.text.length)}{'\u200b'}
    </div>}
    <Textarea ref={field} className={styles.prompt} variant="ghost" rows={1} aria-label={label}
      placeholder="Type a message..." value={draft.text} data-has-file-mentions={hasMarks || undefined}
      role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={visible ? menuId : undefined}
      aria-describedby={hasMarks ? menuId + '-files' : undefined}
      aria-activedescendant={visible && paths?.length ? menuId + '-' + index : undefined}
      onFocus={() => { setFocused(true); syncSelection() }} onBlur={() => { setFocused(false); setActive(0); setKeyboardNavigation(false) }}
      onCompositionStart={() => setComposing(true)} onCompositionEnd={() => { setComposing(false); syncSelection() }}
      onSelect={syncSelection} onKeyDown={keyboard} onPaste={onPaste} onDragOver={dragOver} onDrop={dropMentions}
      onPointerMove={previewImage} onPointerLeave={() => setHoveredImage(null)}
      onChange={event => {
        const { value, selectionStart } = event.currentTarget
        // A hidden/restored Electron surface may have DOM focus without a
        // focusin notification. The input event proves which field is active.
        setFocused(document.activeElement === event.currentTarget)
        setCaret(selectionStart); setActive(0); setKeyboardNavigation(true); dismiss(null)
        onChange(nativeDraftEdit(draft, value, selectionStart))
      }} />
    {hoveredImage && <AttachmentHoverPreview key={hoveredImage.path} threadId={threadId} projectId={projectId} path={hoveredImage.path} target={hoveredImage.target} />}
    {hasMarks && <span id={menuId + '-files'} hidden>Referenced items: {draft.mentions.map(item => (item.kind === 'directory' ? 'Folder: ' : 'File: ') + item.path).join(', ')}</span>}
    {visible && createPortal(<div ref={menu} className={styles.mentionMenu} data-mention-picker>
      <div className={styles.mentionHeading}>{threadId ? projectId ? 'Files, folders and attachments' : 'Chat attachments' : 'Files and folders'}</div>
      <div id={menuId} role="listbox" aria-label="Mention project item" ref={rowList} className={styles.mentionRows}
        data-navigation={keyboardNavigation ? "keyboard" : "pointer"} onPointerMove={event => { if (event.pointerType === "mouse") setKeyboardNavigation(false) }}>
        {paths?.map((entry, i) => <div role="option" key={entry.path} id={menuId + '-' + i} aria-selected={i === index}
          className={styles.mentionRow} onPointerMove={event => { if (event.pointerType === 'mouse') setActive(i) }} onMouseDown={event => event.preventDefault()}
          onClick={() => select(entry)} aria-label={(isAttachmentPath(entry.path) ? 'Attachment: ' : entry.kind === 'directory' ? 'Folder: ' : 'File: ') + entry.path}>
          {entry.kind === 'directory' ? <Folder size={14} aria-hidden="true" /> : <WorkspaceFileIcon filename={entry.path.split('/').at(-1)!} />}
          <span>{entry.path.split('/').at(-1)}</span><small>{entry.path}</small>
        </div>)}
      </div>
      {!paths.length && <div className={styles.mentionStatus} role="status">{
        (threadId && window.tidecodeChatHistory?.listAttachments && !attachmentMatches) || (projectId && !matches) ? 'Finding items.' :
          attachmentMatches?.error ?? matches?.error ??
          (!projectId ? threadId ? 'No matching chat attachments.' : 'Choose a project to mention files or folders.' :
            matches?.limited ? 'Narrow the search with a folder path.' : threadId ? 'No matching files, folders or attachments.' : 'No matching files or folders.')}</div>}
      {!!paths?.length && matches?.limited && <div className={styles.mentionStatus}>Use a folder path to narrow the search.</div>}
    </div>, document.body)}
  </div>
}
