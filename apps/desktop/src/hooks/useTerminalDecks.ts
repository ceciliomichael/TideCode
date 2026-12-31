import { useState } from 'react'
import type { WorkspaceProject } from '../shared/projectWorkspace'
import type { TerminalPhase } from '../shared/terminalWorkspace'

interface TerminalTab {
  id: string
  number: number
  phase: TerminalPhase
}

export interface TerminalDeck {
  project: WorkspaceProject
  visible: boolean
  tabs: TerminalTab[]
  active: string | null
  focusOnShow: boolean
  focusRequest: number
}

function waiting(decks: TerminalDeck[]) {
  return decks.some(deck => deck.tabs.some(tab => tab.phase === 'starting'))
}

function makeTab(id: string, number: number): TerminalTab {
  return { id, number, phase: 'starting' }
}

export function useTerminalDecks(project: WorkspaceProject | undefined) {
  const [decks, setDecks] = useState<TerminalDeck[]>([])
  const [promptOpen, setPromptOpen] = useState(false)
  const desktop = Boolean(window.tidecodeTerminal)
  if (project && desktop && promptOpen) setPromptOpen(false)
  const selected = decks.find(deck => deck.project.id === project?.id)
  const visible = selected?.visible ?? ((!project || !desktop) && promptOpen)

  function update(projectId: string, change: (deck: TerminalDeck, all: TerminalDeck[]) => TerminalDeck | null) {
    setDecks(previous => previous.flatMap(deck => {
      if (deck.project.id !== projectId) return [deck]
      const next = change(deck, previous)
      return next ? [next] : []
    }))
  }

  function toggle() {
    if (!project || !desktop) {
      setPromptOpen(open => !open)
      return
    }
    const id = crypto.randomUUID()
    setDecks(previous => {
      const group = previous.find(deck => deck.project.id === project.id)
      if (group) return previous.map(deck => deck === group ? { ...deck, visible: !deck.visible } : deck)
      // An explicit open can start the first tab. A project switch itself never does.
      const tabs = waiting(previous) ? [] : [makeTab(id, 1)]
      return [...previous, { project, visible: true, tabs, active: tabs[0]?.id ?? null, focusOnShow: true, focusRequest: 0 }]
    })
  }

  function hide(projectId: string) {
    update(projectId, deck => deck.visible ? { ...deck, visible: false } : deck)
  }

  function add(projectId: string) {
    const id = crypto.randomUUID()
    update(projectId, (deck, all) => {
      if (waiting(all)) return deck
      const taken = new Set(deck.tabs.map(tab => tab.number))
      let number = 1
      while (taken.has(number)) number++
      return { ...deck, tabs: [...deck.tabs, makeTab(id, number)], active: id, focusOnShow: true }
    })
  }

  function select(projectId: string, id: string, focusTerminal: boolean) {
    update(projectId, deck => ({ ...deck, active: id, focusOnShow: focusTerminal,
      focusRequest: deck.focusRequest + Number(focusTerminal) }))
  }

  function close(projectId: string, id: string, focusTerminal: boolean) {
    update(projectId, deck => {
      const index = deck.tabs.findIndex(tab => tab.id === id)
      if (index < 0) return deck
      const tabs = deck.tabs.filter(tab => tab.id !== id)
      if (!tabs.length) return null
      const active = deck.active === id ? (tabs[index] ?? tabs[index - 1]).id : deck.active
      return { ...deck, tabs, active, focusOnShow: focusTerminal, focusRequest: deck.focusRequest + Number(focusTerminal) }
    })
  }

  function reorder(projectId: string, source: string, destination: string, after: boolean) {
    if (source === destination) return
    update(projectId, deck => {
      const tab = deck.tabs.find(item => item.id === source)
      if (!tab) return deck
      const tabs = deck.tabs.filter(item => item !== tab)
      const position = tabs.findIndex(item => item.id === destination)
      if (position < 0) return deck
      tabs.splice(position + (after ? 1 : 0), 0, tab)
      return { ...deck, tabs }
    })
  }

  function markPhase(projectId: string, id: string, phase: TerminalPhase) {
    update(projectId, deck => ({ ...deck, tabs: deck.tabs.map(tab => tab.id === id ? { ...tab, phase } : tab) }))
  }

  return { decks, visible, promptOpen, closePrompt: () => setPromptOpen(false), starting: waiting(decks),
    toggle, hide, add, select, close, reorder, markPhase }
}
