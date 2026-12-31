import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Maximize, Minimize, Plus, X } from 'lucide-react'
import { Button, IconButton } from '../ui/components/button/Button'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import type { TerminalPhase } from '../../shared/terminalWorkspace'
import styles from './TerminalPanel.module.css'

const localDragType = 'application/x-tidecode-terminal-tab'

interface TabButtonState {
  id: string
  number: number
  phase: TerminalPhase
}

interface TerminalTabStripProps {
  ids: string
  tabs: TabButtonState[]
  active: string | null
  starting: boolean
  maximized: boolean
  sideActions?: ReactNode
  onToggleMaximize: () => void
  onHide: () => void
  onAdd: () => void
  onSelect: (id: string, focusTerminal: boolean) => void
  onClose: (id: string, focusTerminal: boolean) => void
  onReorder: (source: string, destination: string, after: boolean) => void
}

export function TerminalTabStrip({
  ids, tabs, active, starting, maximized, sideActions, onToggleMaximize, onHide, onAdd, onSelect, onClose, onReorder,
}: TerminalTabStripProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const drag = useRef<string | null>(null)
  const [moving, setMoving] = useState<string>()
  const [destination, setDestination] = useState<{ id: string; after: boolean }>()
  const maximizeLabel = maximized ? 'Restore terminal' : 'Maximize terminal'

  useLayoutEffect(() => {
    if (active) buttons.current.get(active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, tabs])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    function wheel(event: WheelEvent) {
      if (!element || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1
      const before = element.scrollLeft
      element.scrollLeft += event.deltaY * units
      if (before !== element.scrollLeft) event.preventDefault()
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])

  function keydown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const tab = tabs[index]
    let next: TabButtonState | undefined
    switch (event.key) {
      case 'ArrowLeft': next = tabs[(index - 1 + tabs.length) % tabs.length]; break
      case 'ArrowRight': next = tabs[(index + 1) % tabs.length]; break
      case 'Home': next = tabs[0]; break
      case 'End': next = tabs.at(-1); break
      case 'Delete': {
        event.preventDefault()
        const neighbor = tabs[index + 1] ?? tabs[index - 1]
        if (neighbor) buttons.current.get(neighbor.id)?.focus()
        onClose(tab.id, false)
        return
      }
      default: return
    }
    if (!next) return
    event.preventDefault()
    onSelect(next.id, false)
    buttons.current.get(next.id)?.focus()
  }

  function afterMiddle(event: DragEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientX >= rect.left + rect.width / 2
  }

  function clearDrag() {
    drag.current = null
    setMoving(undefined)
    setDestination(undefined)
  }

  return (
    <header className={styles.tabHeader}>
      <div ref={scroller} className={styles.tabStrip} role="tablist" aria-label="Terminal tabs">
        {tabs.map((tab, index) => {
          const selected = tab.id === active
          const label = 'Terminal ' + tab.number
          return <div className={styles.tab} key={tab.id} role="presentation" draggable
            data-terminal-tab={tab.id} data-selected={selected} data-moving={moving === tab.id || undefined}
            data-drop={destination?.id === tab.id ? destination.after ? 'after' : 'before' : undefined}
            onDragStart={event => {
              drag.current = tab.id
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData(localDragType, tab.id)
              setMoving(tab.id)
            }}
            onDragOver={event => {
              if (!drag.current || drag.current === tab.id) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              const after = afterMiddle(event)
              setDestination(previous => previous?.id === tab.id && previous.after === after ? previous : { id: tab.id, after })
            }}
            onDragLeave={event => {
              if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
              setDestination(previous => previous?.id === tab.id ? undefined : previous)
            }}
            onDrop={event => {
              const source = drag.current
              if (!source || event.dataTransfer.getData(localDragType) !== source) return
              event.preventDefault()
              onReorder(source, tab.id, afterMiddle(event))
              clearDrag()
            }}
            onDragEnd={clearDrag}
            onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
            onAuxClick={event => { if (event.button === 1) onClose(tab.id, true) }}>
            <Button ref={element => { if (element) buttons.current.set(tab.id, element); else buttons.current.delete(tab.id) }}
              variant="ghost" size="sm" className={styles.tabLabel} id={ids + '-tab-' + tab.id}
              role="tab" tabIndex={selected ? 0 : -1} aria-selected={selected} aria-controls={ids + '-pane-' + tab.id}
              aria-label={label} aria-busy={tab.phase === 'starting' || undefined}
              onClick={() => onSelect(tab.id, true)} onKeyDown={event => keydown(event, index)}>
              <span className={styles.tabTitle}>{label}</span>
            </Button>
            <div className={styles.closeCell} data-terminal-close-cell="">
              <Tooltip content={'Close ' + label} side="bottom">
                <IconButton label={'Close ' + label} tabIndex={-1} size="sm" variant="ghost" className={styles.tabClose}
                  onClick={() => onClose(tab.id, true)}><X size={14} /></IconButton>
              </Tooltip>
            </div>
          </div>
        })}
      </div>
      <div className={styles.tabActions}>
        <Tooltip content={starting ? 'Starting terminal' : 'New terminal tab'} side="bottom">
          <IconButton label="New terminal tab" size="sm" variant="ghost" className={styles.tabAction} disabled={starting}
            onClick={onAdd}><Plus size={14} /></IconButton>
        </Tooltip>
        <Tooltip content={maximizeLabel} side="bottom">
          <IconButton label={maximizeLabel} aria-pressed={maximized} size="sm" variant="ghost" className={styles.tabAction}
            onClick={onToggleMaximize}>{maximized ? <Minimize size={16} /> : <Maximize size={16} />}</IconButton>
        </Tooltip>
        {sideActions ? <div className={styles.sideActions} data-compact-hover>{sideActions}</div> : <Tooltip content="Hide terminal panel" side="bottom">
          <IconButton label="Hide terminal panel" size="sm" variant="ghost" className={styles.tabAction}
            onClick={onHide}><X size={16} /></IconButton>
        </Tooltip>}
      </div>
    </header>
  )
}
