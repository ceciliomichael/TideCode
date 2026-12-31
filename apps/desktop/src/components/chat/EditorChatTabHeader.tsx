import { LoaderCircle, MessageSquareText } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { EditorTabs, type EditorTab } from '../ui/components/editor-tabs/EditorTabs'
import { Dialog } from '../ui/components/dialog/Dialog'
import { Button } from '../ui/components/button/Button'
import { Input } from '../ui/components/input/Input'
import styles from './EditorChatTabHeader.module.css'

interface ChatTabHeaderProps {
  tabs: (EditorTab & { runningUntil?: number })[]
  active?: string
  actions: ReactNode
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onRename: (id: string, title: string) => void
}

export function EditorChatTabHeader({ tabs, active, actions, onSelect, onClose, onRename }: ChatTabHeaderProps) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [, refresh] = useState(0)
  const now = Date.now()
  const next = Math.min(...tabs.map(tab => tab.runningUntil ?? 0).filter(end => end > now))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => refresh(previous => previous + 1), Math.max(0, next - Date.now()) + 1)
    return () => window.clearTimeout(timer)
  }, [next])
  function beginRename(target: EventTarget | null) {
    const id = target instanceof HTMLElement ? target.closest<HTMLButtonElement>('[data-tab-id]')?.dataset.tabId : undefined
    const tab = tabs.find(item => item.id === id)
    if (tab) setEditing({ id: tab.id, text: tab.label })
  }
  function finishRename() {
    if (editing?.text.trim()) onRename(editing.id, editing.text.trim())
    setEditing(null)
  }

  return <header className={styles.header}>
    <EditorTabs aria-label="Open chats" className={styles.strip}
      tabs={tabs.map(({ runningUntil, ...tab }) => ({
        ...tab, tooltip: tab.label, labelClassName: styles.label,
        icon: (runningUntil ?? 0) > now
          ? <LoaderCircle size={14} className={styles.spinner} data-chat-tab-running aria-hidden="true" />
          : <MessageSquareText size={14} />,
      }))}
      value={active} onValueChange={onSelect} onClose={onClose}
      onDoubleClick={event => beginRename(event.target)}
      onKeyDown={event => {
        if (event.key !== 'F2') return
        event.preventDefault()
        beginRename(event.target)
      }} />
    <div className={styles.actions} data-compact-hover>{actions}</div>
    {editing && <Dialog open title="Rename thread" size="sm" hideClose onOpenChange={open => { if (!open) setEditing(null) }}
      actions={<>
        <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
        <Button variant="primary" onClick={finishRename} disabled={!editing.text.trim()}>Rename</Button>
      </>}>
      <Input autoFocus aria-label="Thread title" value={editing.text} onValueChange={text => setEditing({ id: editing.id, text })}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); finishRename() } }} />
    </Dialog>}
  </header>
}