import type { ReactNode } from 'react'
import { InlineEditableTitle } from './InlineEditableTitle'
import styles from './ChatHeader.module.css'

export function ChatHeader({ title, onRenameTitle, actions }: { title: string; onRenameTitle?: (title: string) => void; actions?: ReactNode }) {
  return (
    <header className={styles.header}>
      {onRenameTitle ? (
        <InlineEditableTitle value={title} onSave={onRenameTitle} />
      ) : (
        <h1>{title}</h1>
      )}
      {actions && <div className={styles.actions} data-compact-hover>{actions}</div>}
    </header>
  )
}
