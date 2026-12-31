import { useEffect, useRef } from 'react'
import { workspaceNotifications, type NotificationSeverity, type NotificationSource } from '../shared/notifications'

// Existing inline errors remain authoritative and actionable. Mirror a new
// visible message once, without repeating it when a retained panel reconnects.
export function useNotificationMessage(source: NotificationSource, message?: string, severity: NotificationSeverity = 'error', scope?: string, context?: string) {
  const last = useRef<string | undefined>(undefined)
  useEffect(() => {
    const key = message ? JSON.stringify([source, message, severity, scope, context]) : undefined
    if (last.current === key) return
    last.current = key
    if (message) workspaceNotifications.publish({ source, message, severity, scope, context })
  }, [source, message, severity, scope, context])
}
