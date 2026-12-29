import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PanelLeft, SquarePen } from 'lucide-react'
import { IconButton } from '../ui/components/button/Button'
import { Sidebar, SidebarDrawer } from '../ui/components/sidebar/Sidebar'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { defaultWorkspaceLayout, minimumChatSidebarWidth, type WorkspaceLayout } from '../../shared/workspaceState'
import { SidebarResizeHandle } from './SidebarResizeHandle'
import styles from './WorkspaceShell.module.css'

const SIDEBAR_PADDING = 16
const MOBILE_BREAKPOINT = 768

interface WorkspaceShellProps {
  compact?: boolean
  sidebar: ReactNode
  onNewChat?: () => void
  sidebarTitle?: string
  children: ReactNode
  layout?: WorkspaceLayout
  onLayoutChange?: (patch: Partial<WorkspaceLayout>) => void
}

export function WorkspaceShell({
  compact = false, sidebar, onNewChat, sidebarTitle = 'Chats', children,
  layout = defaultWorkspaceLayout, onLayoutChange,
}: WorkspaceShellProps) {
  const body = useRef<HTMLDivElement>(null)
  const split = useRef<HTMLDivElement>(null)
  const sidebarPanel = useRef<HTMLDivElement>(null)
  const sidebarId = useId()
  const [mobile, setMobile] = useState(() => window.matchMedia(`(width < ${MOBILE_BREAKPOINT}px)`).matches)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [sidebarTransitioning, setSidebarTransitioning] = useState(false)

  useLayoutEffect(() => {
    const query = window.matchMedia(`(width < ${MOBILE_BREAKPOINT}px)`)
    function change() {
      setSidebarTransitioning(false)
      setMobile(query.matches)
      if (!query.matches) setMobileOpen(false)
    }
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])

  const desktopOpen = layout.chatSidebarOpen
  const preferredWidth = layout.chatSidebarWidth
  const minimumWidth = compact ? 220 : minimumChatSidebarWidth
  const sidebarOpen = !compact && !mobile && desktopOpen
  const toggleLabel = (mobile ? mobileOpen : desktopOpen) ? 'Collapse sidebar' : 'Open sidebar'

  useLayoutEffect(() => {
    const transitions = split.current?.getAnimations().filter(
      (animation) => animation instanceof CSSTransition && animation.transitionProperty === 'grid-template-columns',
    ) ?? []
    setSidebarTransitioning(transitions.length > 0)
    if (!transitions.length) return

    let active = true
    const cancel = () => setSidebarTransitioning(false)
    window.addEventListener('resize', cancel, { once: true })
    void Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
      window.removeEventListener('resize', cancel)
      if (active) setSidebarTransitioning(false)
    })
    return () => {
      active = false
      window.removeEventListener('resize', cancel)
    }
  }, [sidebarOpen])

  function toggleSidebar() {
    if (mobile) {
      setMobileOpen((open) => !open)
    } else {
      setSidebarTransitioning(true)
      onLayoutChange?.({ chatSidebarOpen: !desktopOpen })
    }
  }

  function newChat() {
    onNewChat?.()
    setMobileOpen(false)
  }

  const sidebarProps = {
    label: sidebarTitle + ' sidebar',
    variant: 'inset' as const,
    background: 'transparent',
    border: false,
    padding: SIDEBAR_PADDING,
    itemGap: 4,
    tileSize: 36,
    iconSize: 16,
    itemRadius: 10,
    className: styles.sidebar,
  }

  return (
    <div className={styles.shell}>
      <div className={styles.titlebar}>
        <span
          className={styles.wordmark}
          role="img"
          aria-label="TideCode"
          style={{
            maskImage: 'url("' + import.meta.env.BASE_URL + 'assets/tidecode-wordmark.svg")',
            WebkitMaskImage: 'url("' + import.meta.env.BASE_URL + 'assets/tidecode-wordmark.svg")',
          }}
        />
      </div>

      <div
        ref={body}
        className={styles.body}
        data-editor-layout={compact}
        data-sidebar-open={sidebarOpen}
        data-sidebar-transitioning={sidebarTransitioning}
        data-new-chat={Boolean(onNewChat)}
        style={{
          '--preferred-sidebar-width': (compact ? Math.min(preferredWidth, 260) : preferredWidth) + 'px',
          '--minimum-sidebar-width': minimumWidth + 'px',
          '--sidebar-max-base': defaultWorkspaceLayout.chatSidebarWidth + 'px',
          '--toolbar-inset': (SIDEBAR_PADDING + 1) + 'px',
        } as CSSProperties}
      >
        <div
          className={styles.controls}
          data-compact-hover
          hidden={compact}
        >
          <Tooltip content={toggleLabel} side="bottom">
            <IconButton
              label={toggleLabel}
              variant="ghost"
              aria-expanded={mobile ? mobileOpen : desktopOpen}
              onClick={toggleSidebar}
            >
              <PanelLeft size={16} />
            </IconButton>
          </Tooltip>
          {onNewChat && <div className={styles.newChat}>
            <Tooltip content="New chat" side="bottom">
              <IconButton label="New chat" variant="ghost" onClick={newChat}>
                <SquarePen size={16} />
              </IconButton>
            </Tooltip>
          </div>}
        </div>

        <div ref={split} className={styles.split} data-workspace-split="">
          <div
            ref={sidebarPanel}
            id={sidebarId}
            className={styles.sidebarPanel}
            data-sidebar-panel=""
            inert={!sidebarOpen}
            aria-hidden={!sidebarOpen}
          >
            {!mobile && !compact && (
              <Sidebar {...sidebarProps} width="var(--workspace-sidebar-width)">
                {sidebar}
              </Sidebar>
            )}
          </div>
          <SidebarResizeHandle
            panel={sidebarPanel}
            controlsId={sidebarId}
            minWidth={minimumWidth}
            maxBaseWidth={defaultWorkspaceLayout.chatSidebarWidth}
            disabled={!sidebarOpen || sidebarTransitioning}
            previewTarget={body}
            previewProperty="--workspace-sidebar-preview-width"
            onResize={width => onLayoutChange?.({ chatSidebarWidth: Math.round(width) })}
          />
          <div className={styles.workspace} data-workspace-panel="">
            {children}
          </div>
        </div>

        {mobile && !compact && (
          <SidebarDrawer
            title={sidebarTitle}
            open={mobileOpen}
            onOpenChange={setMobileOpen}
            sidebarProps={{ ...sidebarProps, width: 'min(352px, 88vw)' }}
          >
            {sidebar}
          </SidebarDrawer>
        )}
      </div>
    </div>
  )
}
