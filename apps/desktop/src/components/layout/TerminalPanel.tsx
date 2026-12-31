import { useId, type ReactNode } from 'react'
import { Terminal as TerminalIcon, X } from 'lucide-react'
import type { TerminalDeck, useTerminalDecks } from '../../hooks/useTerminalDecks'
import { Button, IconButton } from '../ui/components/button/Button'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { TerminalResizeHandle, type TerminalHeightControls } from './TerminalResizeHandle'
import { TerminalSessionPane } from './TerminalSessionPane'
import { TerminalTabStrip } from './TerminalTabStrip'
import styles from './TerminalPanel.module.css'

interface TerminalPanelProps {
  deck?: TerminalDeck
  terminals: ReturnType<typeof useTerminalDecks>
  visible: boolean
  maximized: boolean
  sideDocked: boolean
  sideActions?: ReactNode
  resize: TerminalHeightControls
  hasProjects: boolean
  onChoose: () => void
  onAdd: () => void
  onToggleMaximize: () => void
}

export function TerminalPanel({
  deck, terminals, visible, maximized, sideDocked, sideActions, resize, hasProjects, onChoose, onAdd, onToggleMaximize,
}: TerminalPanelProps) {
  const ids = useId()
  const panelId = ids + '-terminal'
  return (
    <section className={styles.panel} id={panelId} hidden={!visible} data-maximized={maximized} data-dock={sideDocked ? 'side' : 'bottom'} aria-label="Terminal"
      onKeyDown={event => {
        if (maximized && event.key === 'Escape' && event.target instanceof HTMLElement && event.target.closest('header')) {
          event.preventDefault()
          onToggleMaximize()
        }
      }}>
      {deck ? <>
        {visible && !maximized && !sideDocked && <TerminalResizeHandle controlsId={panelId} {...resize} />}
        <TerminalTabStrip ids={ids} tabs={deck.tabs} active={deck.active} starting={terminals.starting}
          maximized={maximized} sideActions={sideActions} onToggleMaximize={onToggleMaximize} onHide={() => terminals.hide(deck.project.id)} onAdd={() => terminals.add(deck.project.id)}
          onSelect={(id, focusTerminal) => terminals.select(deck.project.id, id, focusTerminal)}
          onClose={(id, focusTerminal) => terminals.close(deck.project.id, id, focusTerminal)}
          onReorder={(source, destination, after) => terminals.reorder(deck.project.id, source, destination, after)} />
        {deck.tabs.map(tab => <TerminalSessionPane key={tab.id} id={ids + '-pane-' + tab.id} tabId={ids + '-tab-' + tab.id}
          projectId={deck.project.id} visible={visible && deck.active === tab.id}
          focusOnShow={deck.focusOnShow} focusRequest={deck.focusRequest}
          onPhase={next => terminals.markPhase(deck.project.id, tab.id, next)} />)}
        {!deck.tabs.length && <div className={styles.empty}>
          <EmptyState size="compact" title="No terminal sessions" description="Start a terminal in this project."
            action={<Button size="sm" disabled={terminals.starting} onClick={() => terminals.add(deck.project.id)}>New terminal</Button>} />
        </div>}
      </> : <>
        <header className={styles.header}>
          <span className={styles.title}><TerminalIcon size={16} /> Terminal</span>
          {sideActions ? <div className={styles.promptSideActions} data-compact-hover>{sideActions}</div> : <Tooltip content="Hide terminal panel" side="bottom">
            <IconButton label="Hide terminal panel" size="sm" variant="ghost" className={styles.tabAction}
              onClick={terminals.closePrompt}><X size={16} /></IconButton>
          </Tooltip>}
        </header>
        <div className={styles.empty}>
          {window.tidecodeTerminal ? <EmptyState size="compact" title="No project selected"
            description="Choose a project to start a terminal in its folder."
            action={<Button size="sm" onClick={hasProjects ? onChoose : onAdd}>{hasProjects ? 'Choose project' : 'Add project'}</Button>} />
            : <p>Open TideCode Desktop to use Terminal.</p>}
        </div>
      </>}
    </section>
  )
}
