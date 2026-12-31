import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { workspaceNotifications, type NotificationSeverity } from '../../shared/notifications'
import { Popover } from '../ui/components/popover/Popover'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { Button, IconButton } from '../ui/components/button/Button'
import styles from './NotificationCenter.module.css'

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } satisfies Record<NotificationSeverity, typeof Info>
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })

export function NotificationCenter() {
  const entries = useSyncExternalStore(workspaceNotifications.subscribe, workspaceNotifications.getSnapshot)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const unread = entries.filter(entry => entry.unread).length
  useEffect(() => { if (open && unread) workspaceNotifications.markRead() }, [open, unread])
  const label = unread ? `Notifications (${unread} unread)` : 'Notifications'
  return <Tooltip content={label} side="top" disabled={open} className={styles.tooltip}>
  <Popover ref={root} tabIndex={-1} label={label} open={open} onOpenChange={setOpen} className={styles.root} side="top" align="start"
    panelWidth={360} triggerContent={<span className={styles.triggerContent}><Bell size={14} aria-hidden="true" />
      {unread > 0 && <span className={styles.badge} aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</span>}
    triggerProps={{ variant: 'ghost', size: 'sm', className: styles.trigger, 'aria-haspopup': 'dialog' }}>
    <section className={styles.center} aria-label="Notification center" role="dialog">
      <header className={styles.header}>
        <span>Notifications</span>
        <div className={styles.actions}>
          {entries.length > 0 && <Button variant="ghost" size="sm" className={styles.clear} onClick={workspaceNotifications.clear}>Clear all</Button>}
          <IconButton variant="ghost" size="sm" className={styles.close} label="Close notifications" onClick={() => { setOpen(false); root.current?.querySelector('button')?.focus() }}><X size={14} /></IconButton>
        </div>
      </header>
      {entries.length === 0 ? <div className={styles.empty}>No notifications</div> : <div className={styles.list} data-workspace-edge-fade>
        {entries.map(entry => {
          const Icon = icons[entry.severity]
          return <article className={styles.row} key={entry.id} data-severity={entry.severity} aria-label={entry.severity + ' notification'}>
            <Icon size={16} className={styles.severity} aria-hidden="true" />
            <div className={styles.body}>
              <div className={styles.message}>{entry.message}{entry.count > 1 && <span className={styles.repeat}> ×{entry.count}</span>}</div>
              <div className={styles.meta}>{entry.source}{entry.context ? ' · ' + entry.context : ''} · <time dateTime={new Date(entry.at).toISOString()}>{clock.format(entry.at)}</time></div>
            </div>
            <IconButton variant="ghost" size="sm" className={styles.close} label={'Dismiss notification: ' + entry.message} onClick={() => workspaceNotifications.dismiss(entry.id)}><X size={13} /></IconButton>
          </article>
        })}
      </div>}
    </section>
  </Popover>
  </Tooltip>
}
