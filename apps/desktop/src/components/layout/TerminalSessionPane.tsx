import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import { markdownWebUrl } from '../../shared/markdownLinks'
import { workspaceNotifications } from '../../shared/notifications'
import { terminalLimits, type TerminalPhase } from '../../shared/terminalWorkspace'
import { listenToTerminal } from './terminalUpdateRouter'
import '@xterm/xterm/css/xterm.css'
import styles from './TerminalPanel.module.css'

interface TerminalSessionPaneProps {
  id: string
  tabId: string
  projectId: string
  visible: boolean
  focusOnShow: boolean
  focusRequest: number
  onPhase: (phase: TerminalPhase) => void
}

type Status = { phase: 'starting' | 'running' } | { phase: 'ended' | 'error'; message: string }
const maxQueuedInput = 64 * 1024

function terminalTheme() {
  const dark = document.documentElement.dataset.theme === 'dark'
  return {
    // Keep the emulator and its surrounding panel on the AI chat surface.
    background: getComputedStyle(document.documentElement).getPropertyValue('--ss-bg').trim(),
    foreground: dark ? '#e9e9ea' : '#202221',
    cursor: dark ? '#e9e9ea' : '#202221',
    selectionBackground: dark ? '#35504a' : '#d6e9df',
    // xterm enables its overview ruler when a custom scrollbar width is set.
    overviewRulerBorder: '#00000000',
  }
}

export function TerminalSessionPane({ id, tabId, projectId, visible, focusOnShow, focusRequest, onPhase }: TerminalSessionPaneProps) {
  const host = useRef<HTMLDivElement>(null)
  const terminal = useRef<Terminal>(null)
  const watchLayout = useRef<((shown: boolean) => void) | null>(null)
  const [status, setStatus] = useState<Status>({ phase: 'starting' })
  const [inputIssue, setInputIssue] = useState<string>()
  const focusIfVisible = useEffectEvent(() => { if (visible && focusOnShow) terminal.current?.focus() })
  const acceptsInput = useEffectEvent(() => visible)
  const showStatus = useEffectEvent((next: Status) => {
    setStatus(next)
    onPhase(next.phase)
    if (next.phase === 'error') workspaceNotifications.publish({
      source: 'Terminal', severity: 'error', message: next.message, scope: projectId,
    })
  })

  useEffect(() => {
    if (visible && focusOnShow) terminal.current?.focus()
  }, [visible, focusOnShow, focusRequest])

  useEffect(() => { watchLayout.current?.(visible) }, [visible])

  useEffect(() => {
    if (!projectId || !host.current) return
    const bridge = window.tidecodeTerminal
    if (!bridge) return
    const element = host.current
    const requestId = crypto.randomUUID()
    let live = true
    let session: string | undefined
    let opening = false
    let busy = false
    let queuedInput = ''
    let animation = 0
    let stopUpdates: (() => void) | undefined
    let terminalCleanup: (() => void) | undefined

    async function connect() {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/addon-web-links'),
      ])
      if (!bridge || !projectId || !live) return
      const scrollbarSize = parseFloat(getComputedStyle(element).getPropertyValue('--ss-scrollbar-size')) || 4
      function openLink(event: MouseEvent, value: string) {
        const modifier = event.ctrlKey || (/Mac/.test(navigator.platform) && event.metaKey)
        if (!modifier || event.button !== 0 || !live || !acceptsInput() || emulator.hasSelection()) return
        const url = markdownWebUrl(value)
        // Electron's guarded new-window handler routes HTTP(S) to the OS browser.
        if (url) window.open(url, '_blank', 'noopener,noreferrer')
      }
      const emulator = new Terminal({
        overviewRuler: { width: scrollbarSize, showTopBorder: false, showBottomBorder: false },
        scrollback: 1000,
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: 13,
        cursorBlink: true,
        theme: terminalTheme(),
        linkHandler: { activate: openLink },
      })
      const fit = new FitAddon()
      emulator.loadAddon(fit)
      emulator.loadAddon(new WebLinksAddon(openLink))
      emulator.open(element)
      terminal.current = emulator

      function reportInputIssue(message: string) {
        if (!live) return
        setInputIssue(message)
        workspaceNotifications.publish({ source: 'Terminal', severity: 'warning', message, scope: projectId })
      }

      async function sendInput() {
        if (!bridge || !session || busy) return
        busy = true
        try {
          while (live && session && queuedInput && acceptsInput()) {
            let end = Math.min(queuedInput.length, terminalLimits.maxInput)
            const last = queuedInput.charCodeAt(end - 1)
            if (end < queuedInput.length && last >= 0xd800 && last <= 0xdbff) end--
            const batch = queuedInput.slice(0, end)
            queuedInput = queuedInput.slice(end)
            const result = await bridge.input(projectId, session, batch)
            if (!result.ok) {
              queuedInput = ''
              reportInputIssue(result.message)
              break
            }
          }
        } catch {
          queuedInput = ''
          reportInputIssue('Terminal input could not be sent.')
        } finally {
          if (!acceptsInput()) queuedInput = ''
          busy = false
        }
      }

      const input = emulator.onData(data => {
        if (!session || !live || !acceptsInput()) return
        if (data.length + queuedInput.length > maxQueuedInput) {
          reportInputIssue('That paste was too large. Send it in smaller pieces.')
          return
        }
        setInputIssue(undefined)
        queuedInput += data
        void sendInput()
      })

      function fitTerminal() {
        animation = 0
        if (!bridge || !live || !element.clientWidth || !element.clientHeight) return
        const geometry = fit.proposeDimensions()
        if (!geometry) return
        const columns = Math.max(terminalLimits.minColumns, Math.min(terminalLimits.maxColumns, geometry.cols))
        const rows = Math.max(terminalLimits.minRows, Math.min(terminalLimits.maxRows, geometry.rows))
        const changed = columns !== emulator.cols || rows !== emulator.rows
        if (changed) emulator.resize(columns, rows)
        if (session && changed) void bridge.resize(projectId, session, { columns, rows }).catch(() => undefined)
      }
      function scheduleFit() { if (!animation) animation = window.requestAnimationFrame(fitTerminal) }
      const observer = new ResizeObserver(scheduleFit)
      let currentTheme = document.documentElement.dataset.theme
      function syncTheme() {
        if (currentTheme !== document.documentElement.dataset.theme) {
          currentTheme = document.documentElement.dataset.theme
          emulator.options.theme = terminalTheme()
        }
      }
      const themeObserver = new MutationObserver(syncTheme)
      watchLayout.current = shown => {
        if (shown) {
          syncTheme()
          observer.observe(element)
          themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
        } else {
          observer.disconnect()
          themeObserver.disconnect()
          if (animation) window.cancelAnimationFrame(animation)
          animation = 0
        }
      }
      watchLayout.current(acceptsInput())
      terminalCleanup = () => {
        input.dispose()
        stopUpdates?.()
        watchLayout.current = null
        observer.disconnect()
        themeObserver.disconnect()
        if (animation) window.cancelAnimationFrame(animation)
        terminal.current = null
        emulator.dispose()
      }

      fitTerminal()
      opening = true
      const openedSize = { columns: emulator.cols, rows: emulator.rows }
      const result = await bridge.open(projectId, openedSize, requestId)
      if (!live) return
      if (!result.ok) {
        showStatus({ phase: 'error', message: result.message })
        return
      }
      session = result.value
      stopUpdates = listenToTerminal(bridge, projectId, session, update => {
        if (update.type === 'output') {
          const { sessionId, sequence } = update
          emulator.write(update.data, () => {
            if (live && session === sessionId) void bridge.acknowledge(projectId, sessionId, sequence).catch(() => undefined)
          })
        } else {
          stopUpdates?.()
          session = undefined
          queuedInput = ''
          emulator.options.disableStdin = true
          if (update.type === 'exit' && update.code !== 0) workspaceNotifications.publish({
            source: 'Terminal', severity: 'warning', message: 'Terminal exited (' + update.code + ').', scope: projectId,
          })
          showStatus(update.type === 'exit'
            ? { phase: 'ended', message: 'Terminal exited (' + update.code + ').' }
            : { phase: 'error', message: update.message })
        }
      })
      // fitTerminal couldn't notify the PTY if its dimensions changed during open().
      if (openedSize.columns !== emulator.cols || openedSize.rows !== emulator.rows) {
        void bridge.resize(projectId, session, { columns: emulator.cols, rows: emulator.rows }).catch(() => undefined)
      }
      const started = await bridge.ready(projectId, session)
      if (!live || session !== result.value) return
      if (!started.ok) {
        stopUpdates()
        showStatus({ phase: 'error', message: started.message })
        await bridge.end(projectId, requestId)
        session = undefined
        return
      }
      showStatus({ phase: 'running' })
      focusIfVisible()
    }

    void connect().catch(() => {
      stopUpdates?.()
      if (opening) void bridge.end(projectId, requestId).catch(() => undefined)
      session = undefined
      if (live) showStatus({ phase: 'error', message: 'The local terminal could not start.' })
    })
    return () => {
      live = false
      if (opening) void bridge.end(projectId, requestId).catch(() => undefined)
      terminalCleanup?.()
    }
  }, [projectId])

  return (
    <div className={styles.sessionPane} role="tabpanel" id={id} aria-labelledby={tabId} aria-busy={status.phase === 'starting' || undefined} hidden={!visible}>
      <div ref={host} className={styles.emulator} aria-label="Terminal session" />
      {(status.phase === 'ended' || status.phase === 'error') && <div className={styles.status}>
        <span role={status.phase === 'error' ? 'alert' : 'status'}>{status.message}</span>
      </div>}
      {inputIssue && status.phase === 'running' && <p className={styles.status} role="status">{inputIssue}</p>}
    </div>
  )
}
