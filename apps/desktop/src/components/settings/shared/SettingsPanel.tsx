import type { ReactNode } from 'react'
import { Card } from '../../ui/components/card/Card'
import styles from './SettingsPanel.module.css'

export function SettingsPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={[styles.panel, className].filter(Boolean).join(' ')}>{children}</div>
}

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      {title && <h2>{title}</h2>}
      <Card variant="outline" className={styles.group}>{children}</Card>
    </section>
  )
}

export function SettingsRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.copy}>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      <div className={styles.control}>{children}</div>
    </div>
  )
}
