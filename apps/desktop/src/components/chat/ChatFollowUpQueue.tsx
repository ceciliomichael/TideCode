import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronRight, Clock, GripVertical, Play, Undo2 } from 'lucide-react'
import { Button, IconButton } from '../ui/components/button/Button'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './ChatFollowUpQueue.module.css'

export interface PendingFollowUp {
  id: string
  text: string
  behavior: 'queue' | 'steer'
}

interface ChatFollowUpQueueProps {
  messages: readonly PendingFollowUp[]
  paused?: boolean
  onRemove?: (id: string) => void
  onMove?: (id: string, beforeId: string | null) => void
  onResume?: () => void
}

export function ChatFollowUpQueue({ messages, paused, onRemove, onMove, onResume }: ChatFollowUpQueueProps) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const dragged = useRef<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null)
  if (!messages.length) return null

  function startDrag(event: DragEvent, id: string) {
    if (!onMove) return
    dragged.current = id
    setDraggedId(id)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }

  function clearDrag() {
    dragged.current = null
    setDraggedId(null)
    setDropTarget(null)
  }

  function dragOver(event: DragEvent, id: string) {
    if (!dragged.current || !onMove) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const row = event.currentTarget.getBoundingClientRect()
    setDropTarget({ id, after: event.clientY >= row.top + row.height / 2 })
  }

  function drop(event: DragEvent, index: number) {
    if (!dragged.current || !onMove) return
    event.preventDefault()
    const source = dragged.current
    const row = event.currentTarget.getBoundingClientRect()
    const beforeId = messages[index + (event.clientY >= row.top + row.height / 2 ? 1 : 0)]?.id ?? null
    if (source !== beforeId) onMove(source, beforeId)
    clearDrag()
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!onMove || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const id = messages[index].id
    let beforeId: string | null
    if (event.key === 'ArrowUp') {
      if (!index) return
      beforeId = messages[index - 1].id
    } else if (event.key === 'ArrowDown') {
      if (index === messages.length - 1) return
      beforeId = messages[index + 2]?.id ?? null
    } else if (event.key === 'Home') {
      beforeId = messages[0].id
    } else {
      beforeId = null
    }
    if (id !== beforeId) onMove(id, beforeId)
  }

  return (
    <section className={styles.queue} aria-label="Pending follow-ups" data-follow-up-queue>
      <div className={styles.header}>
        <Button variant="ghost" size="sm" align="start" className={styles.toggle}
          aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded(current => !current)}>
          <Clock size={14} className={styles.headerIcon} aria-hidden="true" />
          <span className={styles.heading}>Queued messages</span>
          <span className={styles.count} aria-live="polite">({messages.length})</span>
          {paused && <span className={styles.paused}>Paused</span>}
          {expanded ? <ChevronDown size={14} className={styles.chevron} aria-hidden="true" /> : <ChevronRight size={14} className={styles.chevron} aria-hidden="true" />}
        </Button>
        {paused && onResume && <Button variant="ghost" size="sm" className={styles.resume}
          leadingIcon={<Play size={13} />} onClick={onResume}>Resume</Button>}
      </div>
      <ol id={bodyId} className={styles.messages} hidden={!expanded}>
        {messages.map((message, index) => (
          <li key={message.id} className={styles.row} data-dragging={draggedId === message.id || undefined}
            data-drop={dropTarget?.id === message.id && draggedId !== message.id ? dropTarget.after ? 'after' : 'before' : undefined}
            onDragOver={event => dragOver(event, message.id)} onDrop={event => drop(event, index)}
            onDragLeave={event => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
                setDropTarget(current => current?.id === message.id ? null : current)
            }}>
            {onMove ? <Tooltip content="Drag or use arrow keys to reorder" side="top">
              <IconButton variant="ghost" size="sm" className={styles.grip}
                label={`Reorder queued message ${index + 1}`} draggable={messages.length > 1}
                onDragStart={event => startDrag(event, message.id)} onDragEnd={clearDrag}
                onKeyDown={event => moveWithKeyboard(event, index)}>
                <GripVertical size={13} aria-hidden="true" />
              </IconButton>
            </Tooltip> : <GripVertical size={13} className={styles.gripStatic} aria-hidden="true" />}
            <span className={styles.index} aria-hidden="true">{index + 1}.</span>
            <span className={styles.message}>{message.text}</span>
            {message.behavior === 'steer' && <span className={styles.mode}>Steer</span>}
            {onRemove && <Tooltip content="Remove queued message" side="top">
              <IconButton label={`Remove queued message ${index + 1}`} variant="ghost" size="sm" className={styles.remove}
                onClick={() => onRemove(message.id)}><Undo2 size={14} aria-hidden="true" /></IconButton>
            </Tooltip>}
          </li>
        ))}
      </ol>
    </section>
  )
}
