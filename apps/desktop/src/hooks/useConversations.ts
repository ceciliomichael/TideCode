import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AiRunEvent, ApprovalMode } from '../shared/ai'
import type { ChatStartRequest, ChatThreadPatch } from '../shared/chatHistory'
import { advanceReasoning } from '../shared/reasoningTimeline'
import { blankComposer, type ComposerDraft } from '../shared/composerMentions'
import { restoreEditorChatDecks, useEditorChatTabs } from './useEditorChatTabs'
import type { EditorChatTabSnapshot } from '../shared/workspaceState'
import type { ChatMessage } from '../components/chat/ChatMessages'
import type { ApprovalDecision } from '../components/chat/ChatApproval'

export interface Conversation {
  id: string
  title: string
  projectId: string
  updatedAt: number
  messages: ChatMessage[]
  providerProfileId?: string
  pinned: boolean
  archived: boolean
  loaded?: boolean
}

export type ChatProject = import('../shared/projectWorkspace').WorkspaceProject

export const ALL_PROJECTS = 'all'
// Internal conversation bucket; it never appears in the project list.
export const UNASSIGNED_PROJECT = 'chats'
export const ARCHIVED_PROJECT = 'archived'

type EndState = 'withdrawn' | 'cancelled' | 'completed' | 'error' | 'missing'
interface TurnInFlight {
  threadId: string; draftKey: string; draft: ComposerDraft; projectId: string; newThread: boolean
  title: string; editor: boolean; waiting: Array<(end: EndState) => void>; buffered?: AiRunEvent[]
}

const emptyChatTabs: EditorChatTabSnapshot[] = []
export function useConversations(initialProjects: ChatProject[], initialProjectId: string | null, editorView = false, initialChatId?: string | null, initialChatTabs = emptyChatTabs, editorChatOpen = true, onLastTabClosed?: () => void, approvalMode:ApprovalMode='Manual') {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const history = window.tidecodeChatHistory
  const [historyReady, setHistoryReady] = useState(!history)
  const [historyError, setHistoryError] = useState<string>()
  const [retryVersion, retryHistory] = useState(0)
  const activeRuns = useRef(new Map<string, string>())
  const turns = useRef(new Map<string, TurnInFlight>())
  const [blankId, setBlankId] = useState<string>(() => crypto.randomUUID())
  // If Stop is acknowledged after leaving a first-turn draft, don't navigate
  // the user back. Recover it in the originating project's next blank chat.
  const recovered = useRef(new Map<string, string[]>())
  const [focusComposer, setFocusComposer] = useState(0)
  const accessed = useRef(new Map<string, number>())
  const [projects, setProjects] = useState(initialProjects)
  const [projectId, setProjectId] = useState(() =>
    initialProjectId && initialProjects.some(project => project.id === initialProjectId) ? initialProjectId : ALL_PROJECTS)
  const [activeId, setActiveId] = useState<string | null>(initialChatId ?? null)
  const branching = useRef(false)
  const branchLocation = useRef({activeId,editorView})
  useLayoutEffect(() => { branchLocation.current = {activeId,editorView} }, [activeId,editorView])
  const [draftVersion, setDraftVersion] = useState(0)
  const [chatDraftTitle, setChatDraftTitle] = useState('')
  const editorTabs = useEditorChatTabs()


  const active = conversations.find((conversation) => conversation.id === activeId)
  const historyLoading = !historyReady || active?.loaded === false
  useEffect(() => {
    if (!history || historyReady) return
    let live = true
    void history.list().then(result => {
      if (!live) return
      if (!result.ok) { setHistoryError(result.message); return }
      setConversations(result.value.map(thread => ({ ...thread, messages: [], loaded: false })))
      const restored = restoreEditorChatDecks(initialChatTabs, result.value)
      editorTabs.restore(restored)
      const saved = result.value.find(thread => thread.id === initialChatId)
      const location = branchLocation.current
      // Keep a selected archived thread read-only, including after restart.
      if (location.activeId === (initialChatId ?? null)) {
        const project = saved?.projectId ?? initialProjectId ?? UNASSIGNED_PROJECT
        setActiveId(saved?.id ?? (location.editorView ? restored[project]?.active ?? null : null))
        if (saved?.archived && !location.editorView) setProjectId(ARCHIVED_PROJECT)
      }
      setHistoryReady(true); setHistoryError(undefined)
    }).catch(() => { if (live) setHistoryError('Chat history could not be loaded.') })
    return () => { live = false }
  }, [history,historyReady,retryVersion,initialChatId,initialProjectId,initialChatTabs,editorTabs.restore])
  useEffect(() => {
    if (!history || !activeId || active?.loaded !== false) return
    let live = true
    void history.read(activeId).then(result => {
      if (!live) return
      if (!result.ok) { setHistoryError(result.message); return }
      accessed.current.set(activeId, Date.now())
      setConversations(previous => previous.map(thread => thread.id === activeId && thread.loaded === false ? { ...thread, messages: result.value.map(message => message.live?.status === 'running' && !activeRuns.current.has(activeId) ? { ...message, live: { ...message.live, status: 'cancelled' as const, finishedAt: Date.now() } } : message), loaded: true } : thread))
      setHistoryError(undefined)
    }).catch(() => { if (live) setHistoryError('Chat history could not be loaded.') })
    return () => { live = false }
  }, [history,activeId,active?.loaded,retryVersion])
  useEffect(() => {
    if (!activeId) return
    accessed.current.set(activeId,Date.now())
    return () => { accessed.current.set(activeId,Date.now()) }
  }, [activeId])
  // Keep warm histories for five minutes, but never evict the selected or running thread.
  useEffect(() => {
    if (!history) return
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 300_000
      setConversations(previous => {
        let changed = false
        const next = previous.map(thread => {
          if (thread.id === activeId || thread.loaded === false || activeRuns.current.has(thread.id) || (accessed.current.get(thread.id) ?? Date.now()) >= cutoff) return thread
          changed = true; accessed.current.delete(thread.id)
          return { ...thread, messages: [],loaded: false }
        })
        return changed ? next : previous
      })
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [activeId,history])

  // Chat sidebar filters are not workspaces. An open thread owns its Editor context.
  const currentProjectId = active?.projectId ?? (
    projectId === ALL_PROJECTS || projectId === ARCHIVED_PROJECT ? UNASSIGNED_PROJECT : projectId
  )

  const deck = editorTabs.decks[currentProjectId]
  const editorDraft = activeId ? editorTabs.draftFor(activeId) : { ...blankComposer, title: '' }
  const draftKey = editorView ? activeId ?? blankId : 'chat:' + (activeId ?? blankId)
  const draftTitle = editorView ? editorDraft.title : chatDraftTitle

  // Entering Editor from Chat opens the selected conversation, or restores
  // the project's last tab. Exiting with a blank tab keeps it in its deck.
  useLayoutEffect(() => {
    if (!historyReady) return
    if (!editorView) {
      if (activeId && !active) setActiveId(null)
      return
    }
    if (!editorChatOpen) return
    if (activeId && (active || deck?.tabs.includes(activeId))) {
      editorTabs.open(currentProjectId, activeId)
      return
    }
    if (!deck) {
      editorTabs.ensure(currentProjectId)
      return
    }
    setActiveId(deck.active)
  }, [editorView, editorChatOpen, activeId, active, currentProjectId, deck, editorTabs.open, editorTabs.ensure, historyReady, initialChatId])

  function setDraftTitle(title: string) {
    if (editorView && activeId) editorTabs.updateDraft(activeId, { title })
    else setChatDraftTitle(title)
  }

  function activateEditorTab(id: string, targetProjectId = currentProjectId) {
    editorTabs.open(targetProjectId, id)
    setProjectId(targetProjectId === UNASSIGNED_PROJECT ? ALL_PROJECTS : targetProjectId)
    setActiveId(id)
  }

  function closeEditorTab(id: string) {
    const next = editorTabs.close(currentProjectId, id)
    if ( activeId === id) setActiveId(next ?? null)
    if (!next) onLastTabClosed?.()
  }

  function switchProject(id: string) {
    if (id === currentProjectId) return
    const previous = editorTabs.decks[id]
    if (editorView && previous) {
      activateEditorTab(previous.active, id)
      return
    }
    const latest = conversations
      .filter(conversation => conversation.projectId === id && !conversation.archived)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (latest) {
      setProjectId(id)
      selectChat(latest.id)
    } else {
      newChat(id)
    }
  }

  function newChat(targetProjectId: string) {
    if (editorView) {
      activateEditorTab(crypto.randomUUID(), targetProjectId)
      setFocusComposer(value => value + 1)
      return
    }
    const bucket = targetProjectId === ALL_PROJECTS || targetProjectId === ARCHIVED_PROJECT ? UNASSIGNED_PROJECT : targetProjectId
    const queued = recovered.current.get(bucket)
    setBlankId(queued?.shift() ?? crypto.randomUUID())
    if (queued && !queued.length) recovered.current.delete(bucket)
    setProjectId(targetProjectId === UNASSIGNED_PROJECT ? ALL_PROJECTS : targetProjectId)
    setActiveId(null)
    setChatDraftTitle('')
    setDraftVersion((version) => version + 1)
  }

  function selectChat(id: string) {
    if (id === activeId) return
    if (editorView) {
      const conversation = conversations.find(item => item.id === id)
      if (conversation) activateEditorTab(id, conversation.projectId)
      else if (deck?.tabs.includes(id)) activateEditorTab(id)
      return
    }
    setActiveId(id)
    setChatDraftTitle('')
    setDraftVersion((version) => version + 1)
  }

  async function branchChat(id: string, turnId: string) {
    if (!history || branching.current) return
    branching.current = true
    try {
      const result = await history.branch(id,turnId)
      if (!result.ok) { setHistoryError(result.message); return }
      const thread = result.value
      setConversations(previous => [{...thread,messages:[],loaded:false},...previous])
      setHistoryError(undefined)
      // If the user navigated before the database finished, keep their new location.
      if (branchLocation.current.activeId !== id || branchLocation.current.editorView !== editorView) return
      if (editorView) activateEditorTab(thread.id,thread.projectId)
      else {
        setProjectId(thread.projectId === UNASSIGNED_PROJECT ? ALL_PROJECTS : thread.projectId)
        setActiveId(thread.id); setChatDraftTitle(''); setDraftVersion(version => version + 1)
      }
      setFocusComposer(value => value + 1)
    } catch { setHistoryError('Chat could not be branched. Please retry.') }
    finally { branching.current = false }
  }

  function rememberProject(project: ChatProject) {
    setProjects(previous => previous.some(item => item.id === project.id) ? previous : [...previous, project])
  }

  async function updateThread(id: string, patch: ChatThreadPatch) {
    if (!history) return false
    try {
      const result = await history.update(id,patch)
      if (!result.ok) { setHistoryError(result.message); return false }
      setConversations(previous => previous.map(thread => thread.id === id ? { ...thread,...result.value } : thread))
      setHistoryError(undefined); return true
    } catch { setHistoryError('Chat history could not be saved.'); return false }
  }
  function renameChat(id: string, title: string) {
    const name = title.trim().slice(0,500)
    if (name) void updateThread(id,{title:name})
  }
  function togglePin(id: string) {
    const thread = conversations.find(item => item.id === id)
    if (thread && !thread.archived) void updateThread(id,{pinned:!thread.pinned})
  }
  async function toggleArchive(id: string) {
    const thread = conversations.find(item => item.id === id)
    if (!thread || !await updateThread(id,{archived:!thread.archived})) return
    if (thread.archived && !editorView && projectId === ARCHIVED_PROJECT && activeId === id) setProjectId(thread.projectId === UNASSIGNED_PROJECT ? ALL_PROJECTS : thread.projectId)
    if (!thread.archived) {
      if (editorView && deck?.tabs.includes(id)) closeEditorTab(id)
      else if (activeId === id) { setActiveId(current => current === id ? null : current); setChatDraftTitle(''); setDraftVersion(version => version + 1) }
    }
  }
  async function deleteArchived(id: string) {
    if (!history || !conversations.some(item => item.id === id && item.archived) || activeRuns.current.has(id)) return false
    try {
      const result = await history.deleteArchived(id)
      if (!result.ok) { setHistoryError(result.message); return false }
      setConversations(previous => previous.filter(thread => thread.id !== id)); accessed.current.delete(id)
      if (editorView && deck?.tabs.includes(id)) closeEditorTab(id)
      else { editorTabs.forget(id); setActiveId(current => current === id ? null : current) }
      setHistoryError(undefined); return true
    } catch { setHistoryError('Chat history could not be deleted.'); return false }
  }
  function finish(id: string, run: TurnInFlight, state: EndState) {
    if (activeRuns.current.get(run.threadId) === id) activeRuns.current.delete(run.threadId)
    turns.current.delete(id)
    for (const resolve of run.waiting) resolve(state)
  }

  function restore(run: TurnInFlight, runId: string, threadRemoved: boolean) {
    editorTabs.recoverDraft(run.draftKey, run.draft, run.newThread ? run.title : '')
    setConversations(previous => threadRemoved ? previous.filter(thread => thread.id !== run.threadId) :
      previous.map(thread => thread.id !== run.threadId ? thread : {
        ...thread, messages: thread.messages.filter(message => message.turnId !== runId && message.live?.id !== runId),
      }))
    if (threadRemoved && !run.editor) {
      if (!editorView && activeId === run.threadId) {
        setBlankId(run.threadId); setActiveId(null); setChatDraftTitle(run.title)
      } else {
        const queue = recovered.current.get(run.projectId) ?? []
        if (!queue.includes(run.threadId)) recovered.current.set(run.projectId, [...queue, run.threadId])
      }
    }
    if (activeId === run.threadId && editorView === run.editor) setFocusComposer(version => version + 1)
  }

  function applyEvent(event: AiRunEvent) {
    const run = turns.current.get(event.id)
    if (!run || activeRuns.current.get(run.threadId) !== event.id) return
    if (run.buffered) { run.buffered.push(event); return }
    if (event.type === 'withdrawn') {
      if (event.threadId !== run.threadId) return
      restore(run, event.id, event.threadRemoved)
      finish(event.id, run, 'withdrawn')
      return
    }
    const now = event.at ?? Date.now()
    setConversations(previous => previous.map(conversation => conversation.id !== run.threadId ? conversation : ({ ...conversation, messages: conversation.messages.map(message => {
      if (message.live?.id !== event.id) return message
      const reasoningSegments=advanceReasoning(message.live.reasoningSegments??[],event,message.live.reasoning.length,message.live.toolReceipts?.length??0,now)
      if (event.type === 'text') return { ...message, text: message.text + event.delta, live: { ...message.live, firstTextAt: message.live.firstTextAt ?? now, reasoningSegments, activityPhase: event.delta.trim() ? 'text' : message.live.activityPhase } }
      if (event.type === 'reasoning') return { ...message, live: { ...message.live, reasoning: message.live.reasoning + event.delta, reasoningStartedAt: message.live.reasoningStartedAt ?? now, reasoningSegments, activityPhase: event.delta.trim() ? 'reasoning' : message.live.activityPhase } }
      if (event.type === 'working') return { ...message, live: { ...message.live, reasoningSegments, activityPhase: 'waiting' } }
      if (event.type === 'context') return { ...message, live: { ...message.live, contextEstimate: event.estimate } }
      if(event.type==='approval')return {...message,live:{...message.live,pendingApproval:event.proposal}}
      if(event.type==='approval-cleared')return {...message,live:{...message.live,pendingApproval:message.live.pendingApproval?.id===event.proposalId?undefined:message.live.pendingApproval}}
      if (event.type === 'tool') return { ...message, live: { ...message.live, reasoningSegments, activityPhase: 'waiting', toolReceipts: [...(message.live.toolReceipts ?? []), ...event.receipts] } }
      return { ...message, live: { ...message.live, status: event.type, reasoningSegments, pendingApproval:undefined, finishedAt: now, error: event.type === 'error' ? event.message : undefined, usage: event.type === 'completed' ? event.usage : undefined } }
    }) })))
    if (event.type !== 'text' && event.type !== 'reasoning' && event.type !== 'working' && event.type !== 'context' && event.type !== 'tool' && event.type !== 'approval' && event.type !== 'approval-cleared') finish(event.id, run, event.type)
  }
  const deliver = useRef(applyEvent)
  const restoreCurrent = useRef(restore)
  useLayoutEffect(() => { deliver.current = applyEvent; restoreCurrent.current = restore })
  useEffect(() => window.tidecodeAi?.onRunEvent(event => deliver.current(event)), [])

  /** Ordinary turns paint immediately; a replacement must not truncate the UI
   * until the single guarded SQLite transaction actually committed. */
  function start(text: string, original: ComposerDraft, profileId: string, model: string, effort?: string, replace?: ChatStartRequest['replace'], switchFromProfileId?: string): Promise<boolean> | undefined {
    const bridge = window.tidecodeAi
    if (!bridge || !historyReady || active?.loaded === false || !model || !text || active?.archived || (active?.providerProfileId && active.providerProfileId !== profileId && active.providerProfileId !== switchFromProfileId)) return
    const id = active?.id ?? (editorView ? activeId ?? blankId : blankId)
    if (activeRuns.current.has(id)) return
    if (replace && (!active || active.messages.at(-1)?.live?.id !== replace.expectedTailId ||
        !active.messages.some(message => message.role === 'user' && message.turnId === replace.turnId))) {
      setHistoryError('This conversation changed. Reopen the message to edit it.'); return
    }
    const now = Date.now(), runId = crypto.randomUUID()
    const draft: ComposerDraft = { text: original.text, mentions: original.mentions }
    const title = active?.title ?? (draftTitle.trim() || text.replace(/\s+/g, ' ').slice(0,100)).slice(0,500)
    const run: TurnInFlight = { threadId: id, projectId: currentProjectId, draftKey, draft, title: draftTitle, newThread: !active, editor: editorView, waiting: [], buffered: replace ? [] : undefined }
    const pair = (canonical: string): ChatMessage[] => [
      { role: 'user', turnId: runId, text: canonical, draft },
      { role: 'assistant', text: '', live: { id: runId, status: 'running', reasoning: '', reasoningSegments: [], activityPhase: 'waiting', model, startedAt: now } },
    ]
    accessed.current.set(id, now)
    activeRuns.current.set(id, runId)
    turns.current.set(runId, run)
    setHistoryError(undefined)
    if (!replace) {
      if (active) setConversations(previous => previous.map(thread => thread.id === id ? { ...thread, updatedAt: now, messages: [...thread.messages, ...pair(text)] } : thread))
      else {
        setConversations(previous => [{ id, title, projectId: currentProjectId, providerProfileId: profileId, updatedAt: now, messages: pair(text), loaded: true, pinned: false, archived: false }, ...previous])
        if (editorView) { editorTabs.open(currentProjectId, id); editorTabs.updateDraft(id, { title: '' }) }
        setActiveId(id)
        if (projectId === ARCHIVED_PROJECT) setProjectId(ALL_PROJECTS)
      }
    }
    const fail = (message: string) => {
      if (!replace) restoreCurrent.current(run, runId, run.newThread)
      finish(runId, run, 'error'); setHistoryError(message)
      return false
    }
    return bridge.start({ id: runId, profileId, model, effort, threadId: id, projectId: currentProjectId, title, text, draft, replace, switchFromProfileId,approvalMode }).then(result => {
      if (!result.ok) return fail(result.message)
      const canonical = result.value.text
      if (switchFromProfileId) setConversations(previous => previous.map(thread => thread.id === id ? { ...thread, providerProfileId: profileId } : thread))
      if (replace) {
        setConversations(previous => previous.map(thread => {
          if (thread.id !== id) return thread
          const index = thread.messages.findIndex(message => message.turnId === replace.turnId)
          if (index < 0) return { ...thread, loaded: false }
          return { ...thread, updatedAt: now, messages: [...thread.messages.slice(0, index), ...pair(canonical)] }
        }))
        const buffered = run.buffered ?? []
        delete run.buffered
        for (const event of buffered) deliver.current(event)
      } else if (canonical !== text) {
        setConversations(previous => previous.map(thread => thread.id !== id ? thread : { ...thread,
          messages: thread.messages.map(message => message.turnId === runId ? { ...message, text: canonical } : message),
        }))
      }
      return true
    }).catch(() => fail('Could not save the message or start the ChatGPT request.'))
  }

  function cancelThread(threadId: string, withdrawEmpty: boolean): Promise<EndState> {
    const id = activeRuns.current.get(threadId), run = id && turns.current.get(id)
    if (!id || !run || !window.tidecodeAi) return Promise.resolve('missing')
    return new Promise(resolve => {
      run.waiting.push(resolve)
      void window.tidecodeAi!.cancel(id, withdrawEmpty).then(result => {
        if (!result.ok) { setHistoryError(result.message); resolve('error') }
      }).catch(() => { setHistoryError('Could not stop this response.'); resolve('error') })
    })
  }

  function decideMockAction(id: string, decision: ApprovalDecision) {
    const decidedAt = Date.now()
    setConversations(previous => previous.map(conversation => conversation.id !== activeId ? conversation : ({
      ...conversation,
      messages: conversation.messages.map(message => message.demo?.id === id && !message.demo.decision ?
        { ...message, demo: { ...message.demo, decision, decidedAt } } : message),
    })))
  }

  const tabSnapshots = useMemo<EditorChatTabSnapshot[]>(() => {
    const savedIds = new Set(conversations.map(thread => thread.id))
    return Object.entries(editorTabs.decks).map(([projectId, deck]) => ({ projectId,
      active: deck.active, tabs: deck.tabs.map(id => ({ id, draft: !savedIds.has(id) })) }))
  }, [editorTabs.decks, conversations])
  return {
    conversations, tabSnapshots,
    historyReady, historyLoading, historyError, retryHistory: () => { setHistoryError(undefined); retryHistory(value => value + 1) }, deleteArchived,
    projects,
    projectId,
    currentProjectId,
    switchProject,
    setProjectId,
    active,
    editorTabs: {
      ids: deck?.tabs ?? [],
      activeId: editorView ? activeId ?? undefined : undefined,
      allIds: Object.values(editorTabs.decks).flatMap(deck => deck.tabs),
      projectFor: (id: string) => Object.entries(editorTabs.decks).find(([, deck]) => deck.tabs.includes(id))?.[0],
      draft: editorDraft,
      draftFor: editorTabs.draftFor,
      scrollFor: editorTabs.scrollFor,
      approvalFor: editorTabs.approvalFor,
      setComposerDraft: (value: ComposerDraft) => { if (activeId) editorTabs.updateDraft(activeId, value) },
      renameDraft: (id: string, title: string) => editorTabs.updateDraft(id, { title }),
      select: (id: string) => { if (deck?.tabs.includes(id)) activateEditorTab(id) },
      close: closeEditorTab,
    },
    draftVersion,
    draftTitle,
    setDraftTitle,
    newChat,
    selectChat,
    branchChat,
    rememberProject,
    renameChat,
    togglePin,
    toggleArchive,
    composerDraft: { ...editorTabs.draftFor(draftKey), onChange: (draft: ComposerDraft) => editorTabs.updateDraft(draftKey, draft) },
    send: (text: string, draft: ComposerDraft, profile: string, model: string, effort?: string, switchFromProfileId?: string) => !!start(text,draft,profile,model,effort,undefined,switchFromProfileId),
    replaceTurn: (text: string, draft: ComposerDraft, profile: string, model: string, effort: string | undefined, replace: NonNullable<ChatStartRequest['replace']>, switchFromProfileId?: string) =>
      start(text,draft,profile,model,effort,replace,switchFromProfileId) ?? Promise.resolve(false),
    cancelActive: () => { if (activeId) void cancelThread(activeId, true) }, cancelThread, focusComposer,

    decideMockAction,
    decideRealApproval:(id:string,proposalId:string,decision:ApprovalDecision)=>{
      void window.tidecodeAi?.decideApproval(id,proposalId,decision).then(result=>{if(!result.ok)setHistoryError(result.message)}).catch(()=>setHistoryError('Approval could not be submitted.'))
    },
  }
}
