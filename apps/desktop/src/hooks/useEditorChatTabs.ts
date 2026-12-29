import { useCallback, useRef, useState } from 'react'
import { blankComposer, prependRecoveredDraft, type ComposerDraft } from '../shared/composerMentions'
import type { ChatApprovalState } from '../components/chat/ChatMessages'
import type { EditorChatTabSnapshot } from '../shared/workspaceState'
import type { ChatScrollState } from '../components/chat/useChatFollowScroll'

export interface EditorChatDeck {
  tabs: string[]
  active: string
}

interface EditorChatDraft extends ComposerDraft {
  title: string
}

const emptyDraft: EditorChatDraft = { ...blankComposer, title: '' }

function activate(deck: EditorChatDeck | undefined, id: string): EditorChatDeck {
  if (deck?.active === id) return deck
  return {
    tabs: deck?.tabs.includes(id) ? deck.tabs : [...(deck?.tabs ?? []), id],
    active: id,
  }
}

export function restoreEditorChatDecks(snapshots: EditorChatTabSnapshot[], threads: {id: string; projectId: string}[]) {
  const known = new Map(threads.map(thread => [thread.id, thread.projectId]))
  const decks: Record<string, EditorChatDeck> = {}
  for (const snapshot of snapshots) {
    const tabs = snapshot.tabs.filter(tab => known.has(tab.id) ? known.get(tab.id) === snapshot.projectId : tab.draft).map(tab => tab.id)
    if (tabs.length) decks[snapshot.projectId] = { tabs, active: tabs.includes(snapshot.active) ? snapshot.active : tabs[0] }
  }
  return decks
}
/** Persist deck identities; draft text, scroll and approvals remain session-only. */
export function useEditorChatTabs() {
  const [decks, setDecks] = useState<Record<string, EditorChatDeck>>({})
  const [drafts, setDrafts] = useState<Record<string, EditorChatDraft>>({})
  const scroll = useRef(new Map<string, ChatScrollState>())
  const approvals = useRef(new Map<string, ChatApprovalState>())

  const restore = useCallback((saved: Record<string, EditorChatDeck>) => {
    setDecks(current => {
      const next = { ...saved }
      for (const [project, deck] of Object.entries(current)) {
        next[project] = { tabs: [...new Set([...(saved[project]?.tabs ?? []), ...deck.tabs])], active: deck.active }
      }
      return next
    })
  }, [])

  const forget = useCallback((id: string) => {
    setDecks(current => {
      const next = { ...current }
      for (const [project, deck] of Object.entries(current)) {
        if (!deck.tabs.includes(id)) continue
        const tabs = deck.tabs.filter(tab => tab !== id)
        if (tabs.length) next[project] = { tabs, active: deck.active === id ? tabs[0] : deck.active }
        else delete next[project]
      }
      return next
    })
  }, [])

  const open = useCallback((project: string, id: string) => {
    setDecks(previous => {
      const next = activate(previous[project], id)
      return next === previous[project] ? previous : { ...previous, [project]: next }
    })
  }, [])

  // Bootstrap exactly once per project, even when StrictMode replays effects.
  const ensure = useCallback((project: string) => {
    const id = crypto.randomUUID()
    setDecks(previous => previous[project] ? previous : { ...previous, [project]: { tabs: [id], active: id } })
  }, [])

  function close(project: string, id: string) {
    const deck = decks[project]
    if (!deck?.tabs.includes(id)) return deck?.active
    const index = deck.tabs.indexOf(id)
    const tabs = deck.tabs.filter(tab => tab !== id)
    const active = deck.active !== id ? deck.active : tabs[index] ?? tabs[index - 1]
    setDecks(previous => {
      const next = { ...previous }
      if (active) next[project] = { tabs, active }
      else delete next[project]
      return next
    })
    setDrafts(previous => {
      if (!previous[id]) return previous
      const rest = { ...previous }; delete rest[id]
      return rest
    })
    scroll.current.delete(id)
    approvals.current.delete(id)
    return active
  }

  const updateDraft = useCallback((id: string, patch: Partial<EditorChatDraft>) => {
    setDrafts(previous => {
      const next = { ...(previous[id] ?? emptyDraft), ...patch }
      if (next.text === previous[id]?.text && next.title === previous[id]?.title && next.mentions === previous[id]?.mentions) return previous
      if (!next.text && !next.title) {
        if (!previous[id]) return previous
        const rest = { ...previous }; delete rest[id]
        return rest
      }
      return { ...previous, [id]: next }
    })
  }, [])

  const clearSentDraft = useCallback((id:string, sent:ComposerDraft) => {
    setDrafts(previous => {
      const current=previous[id]
      if(!current||current.text!==sent.text||current.mentions!==sent.mentions)return previous
      if(current.title)return {...previous,[id]:{...blankComposer,title:current.title}}
      const next={...previous};delete next[id];return next
    })
  }, [])

  function scrollFor(id: string) {
    let saved = scroll.current.get(id)
    if (!saved) {
      saved = { top: 0, following: true }
      scroll.current.set(id, saved)
    }
    return saved
  }

  const recoverDraft = useCallback((id: string, original: ComposerDraft, title: string) => {
    setDrafts(previous => {
      const current = previous[id] ?? emptyDraft
      return { ...previous, [id]: { title: current.title || title, ...prependRecoveredDraft(original, current) } }
    })
  }, [])

  function approvalFor(id: string) {
    let saved = approvals.current.get(id)
    if (!saved) {
      saved = {}
      approvals.current.set(id, saved)
    }
    return saved
  }

  return { decks, restore, forget, open, ensure, close, draftFor: (id: string) => drafts[id] ?? emptyDraft, updateDraft, clearSentDraft, recoverDraft, scrollFor, approvalFor }
}
