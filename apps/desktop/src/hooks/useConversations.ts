import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AiRunEvent, ApprovalMode, ServiceTier } from '../shared/ai'
import { workspaceNotifications } from '../shared/notifications'
import { useNotificationMessage } from './useNotificationMessage'
import type { ChatStartRequest, ChatThreadPatch, FollowUpEntry } from '../shared/chatHistory'
import { defaultContextCompaction, type ContextCompactionSettings } from '../shared/contextCompaction'
import { codeModeExample, type CodeModeExample } from '../shared/codeModePrompt'
import { advanceReasoning, advanceAssistantText } from '../shared/reasoningTimeline'
import { appendChatStreamDeltas, type ChatStreamDelta } from '../shared/chatStreaming'
import { chatHistoryBytes, inactiveHistoryBudget } from '../shared/chatMemory'
import { preloadMarkdown } from '../shared/markdownLoader'
import { TabRetentionScope } from '../shared/tabRetention'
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
  codeModeExample?: CodeModeExample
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
  title: string; editor: boolean; followUpId?: string; waiting: Array<(end: EndState) => void>; buffered?: AiRunEvent[]
}

const emptyChatTabs: EditorChatTabSnapshot[] = []
const streamPaintInterval = 33
const maxBufferedStreamDeltas = 256
const maxBufferedStreamCharacters = 64 * 1024
interface StreamPaintBatch { runId: string; events: ChatStreamDelta[] }
export function useConversations(initialProjects: ChatProject[], initialProjectId: string | null, editorView = false, initialChatId?: string | null, initialChatTabs = emptyChatTabs, editorChatOpen = true, onLastTabClosed?: () => void, approvalMode:ApprovalMode='Manual', contextCompaction:ContextCompactionSettings=defaultContextCompaction, initialChatFilterId?: string) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const history = window.tidecodeChatHistory
  const [historyReady, setHistoryReady] = useState(!history)
  const [historyError, setHistoryError] = useState<string>()
  useNotificationMessage('Chat', historyError)
  const [retryVersion, retryHistory] = useState(0)
  const activeRuns = useRef(new Map<string, string>())
  const turns = useRef(new Map<string, TurnInFlight>())
  const streamPaint = useRef({ batches: new Map<string, StreamPaintBatch>(), timer: undefined as ReturnType<typeof setTimeout> | undefined, count: 0, characters: 0 })
  const [followUps,setFollowUps] = useState<FollowUpEntry[]>([])
  const followUpsRef=useRef<FollowUpEntry[]>([])
  const pausedFollowUps=useRef(new Set<string>())
  const [,setQueueVersion]=useState(0)
  const queueOps=useRef(Promise.resolve())
  const drainQueue=useRef<(threadId:string,forceSteer?:boolean)=>void>(()=>undefined)
  const conversationsRef=useRef(conversations)
  useLayoutEffect(()=>{conversationsRef.current=conversations},[conversations])
  function updateFollowUps(entries:FollowUpEntry[]){
    followUpsRef.current=entries;setFollowUps(entries)
  }
  function queueOperation(action:()=>Promise<void>){
    const task=queueOps.current.then(action,action)
    queueOps.current=task.catch(()=>undefined)
    return task
  }
  async function refreshFollowUps(){
    const result=await window.tidecodeAi?.followUps()
    if(!result?.ok)throw new Error(result&&!result.ok?result.message:'Pending messages are unavailable.')
    updateFollowUps(result.value)
    return result.value
  }
  function pausePending(threadId:string,paused:boolean){
    if(paused)pausedFollowUps.current.add(threadId)
    else pausedFollowUps.current.delete(threadId)
    setQueueVersion(value=>value+1)
  }
  useEffect(()=>{
    if(!window.tidecodeAi?.followUps)return
    let live=true
    void queueOperation(async()=>{
      const result=await window.tidecodeAi!.followUps()
      if(!live)return
      if(!result.ok){setHistoryError(result.message);return}
      for(const entry of result.value)pausedFollowUps.current.add(entry.threadId)
      updateFollowUps(result.value)
    }).catch(()=>{if(live)setHistoryError('Pending messages could not be loaded.')})
    return()=>{live=false}
  },[])

  const [blankId, setBlankId] = useState<string>(() => crypto.randomUUID())
  // If Stop is acknowledged after leaving a first-turn draft, don't navigate
  // the user back. Recover it in the originating project's next blank chat.
  const recovered = useRef(new Map<string, string[]>())
  const [focusComposer, setFocusComposer] = useState(0)
  const [historyRetention] = useState(() => new TabRetentionScope(inactiveHistoryBudget))
  const retainedHistories = useRef(new Map<string, readonly ChatMessage[]>())
  const selectedHistory = useRef<string | null>(null)
  const [projects, setProjects] = useState(initialProjects)
  const [projectId, setProjectId] = useState(() => {
    const initialFilter = initialChatFilterId ?? initialProjectId
    return initialFilter && (initialFilter === ARCHIVED_PROJECT || initialFilter === ALL_PROJECTS || initialProjects.some(project => project.id === initialFilter)) ? initialFilter : ALL_PROJECTS
  })
  const [workspaceProjectId, setWorkspaceProjectId] = useState(() =>
    initialProjectId && initialProjects.some(project => project.id === initialProjectId) ? initialProjectId : UNASSIGNED_PROJECT)
  const [activeId, setActiveId] = useState<string | null>(initialChatId ?? null)
  const branching = useRef(false)
  const branchLocation = useRef({activeId,editorView})
  useLayoutEffect(() => {
    branchLocation.current = {activeId,editorView}
    // Don't carry a failed send from a prior tab over an unrelated conversation.
    setHistoryError(previous=>previous==='Resolve the pending workspace revert before sending another message.'?undefined:previous)
  }, [activeId,editorView])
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
        if (saved?.archived && !location.editorView && initialChatFilterId === undefined) setProjectId(ARCHIVED_PROJECT)
        if (saved) setWorkspaceProjectId(saved.projectId)
      }
      setHistoryReady(true); setHistoryError(undefined)
    }).catch(() => { if (live) setHistoryError('Chat history could not be loaded.') })
    return () => { live = false }
  }, [history,historyReady,retryVersion,initialChatId,initialProjectId,initialChatTabs,initialChatFilterId,editorTabs.restore])
  useEffect(() => {
    if (!history || !activeId || active?.loaded !== false) return
    let live = true
    void Promise.all([history.read(activeId, true), preloadMarkdown()]).then(([result]) => {
      if (!live) return
      if (!result.ok) { setHistoryError(result.message); return }
      setConversations(previous => previous.map(thread => thread.id === activeId && thread.loaded === false ? { ...thread, messages: result.value.map(message => message.live?.status === 'running' && !activeRuns.current.has(activeId) ? { ...message, live: { ...message.live, status: 'cancelled' as const, finishedAt: Date.now() } } : message), loaded: true } : thread))
      setHistoryError(undefined)
    }).catch(() => { if (live) setHistoryError('Chat history could not be loaded.') })
    return () => { live = false }
  }, [history,activeId,active?.loaded,retryVersion])
  // Retain inactive histories only within the shared five-minute deadline
  // and an actual byte budget. Selected/running conversations are never evicted.
  useLayoutEffect(() => {
    selectedHistory.current = activeId
    if (!history) return
    const inactive = new Map<string, readonly ChatMessage[]>()
    if (activeId) historyRetention.cancel(activeId)
    for (const thread of conversations) {
      if (thread.id === activeId || thread.loaded === false || activeRuns.current.has(thread.id)) {
        historyRetention.cancel(thread.id)
        continue
      }
      const id = thread.id
      inactive.set(id, thread.messages)
      if (retainedHistories.current.get(id) === thread.messages) continue
      historyRetention.idle(id, chatHistoryBytes(thread.messages), () => {
        setConversations(previous => previous.map(item =>
          item.id === id && selectedHistory.current !== id && !activeRuns.current.has(id)
            ? { ...item, messages: [], loaded: false } : item))
      })
    }
    for (const id of retainedHistories.current.keys()) if (!inactive.has(id)) historyRetention.cancel(id)
    retainedHistories.current = inactive
  }, [history, historyRetention, activeId, conversations])
  useLayoutEffect(() => () => historyRetention.clear(), [historyRetention])

  // Chat sidebar filters are not workspaces. An open thread owns its Editor context.
  const currentProjectId = active?.projectId ?? workspaceProjectId

  const activeExample = codeModeExample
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
    setWorkspaceProjectId(targetProjectId)
    setActiveId(id)
  }

  function closeEditorTab(id: string) {
    const next = editorTabs.close(currentProjectId, id)
    if ( activeId === id) setActiveId(next ?? null)
    if (!next) onLastTabClosed?.()
  }

  function switchProject(id: string) {
    if (id === currentProjectId) return
    // Explicit project activation (e.g. Add project) is not a list-filter action.
    if (!editorView) setProjectId(id)
    const previous = editorTabs.decks[id]
    if (editorView && previous) {
      activateEditorTab(previous.active, id)
      return
    }
    const latest = conversations
      .filter(conversation => conversation.projectId === id && !conversation.archived)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (latest) {
      selectChat(latest.id)
    } else {
      newChat(id)
    }
  }

  function newChat(targetProjectId: string) {
    if (editorView) {
      const targetDeck = editorTabs.decks[targetProjectId]
      const unused = (id: string) => {
        const draft = editorTabs.draftFor(id)
        return !conversationsRef.current.some(thread => thread.id === id) &&
          !activeRuns.current.has(id) && !draft.text && !draft.title && !draft.mentions.length
      }
      const blank = targetDeck && (unused(targetDeck.active) ? targetDeck.active : targetDeck.tabs.find(unused))
      activateEditorTab(blank ?? crypto.randomUUID(), targetProjectId)
      setFocusComposer(value => value + 1)
      return
    }
    const bucket = targetProjectId === ALL_PROJECTS || targetProjectId === ARCHIVED_PROJECT ? UNASSIGNED_PROJECT : targetProjectId
    const queued = recovered.current.get(bucket)
    setBlankId(queued?.shift() ?? crypto.randomUUID())
    if (queued && !queued.length) recovered.current.delete(bucket)
    setWorkspaceProjectId(bucket)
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
    const conversation = conversations.find(item => item.id === id)
    if (conversation) setWorkspaceProjectId(conversation.projectId)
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
        setWorkspaceProjectId(thread.projectId)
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
      setConversations(previous => previous.filter(thread => thread.id !== id))
      if (editorView && deck?.tabs.includes(id)) closeEditorTab(id)
      else { editorTabs.forget(id); setActiveId(current => current === id ? null : current) }
      setHistoryError(undefined); return true
    } catch { setHistoryError('Chat history could not be deleted.'); return false }
  }
  function finish(id: string, run: TurnInFlight, state: EndState, forceSteer=false) {
    if (activeRuns.current.get(run.threadId) === id) activeRuns.current.delete(run.threadId)
    turns.current.delete(id)
    for (const resolve of run.waiting) resolve(state)
    if(state==='completed'){
      if(forceSteer||!pausedFollowUps.current.has(run.threadId))drainQueue.current(run.threadId,forceSteer)
    }else pausePending(run.threadId,true)

  }

  function restore(run: TurnInFlight, runId: string, threadRemoved: boolean) {
    if(!run.followUpId)editorTabs.recoverDraft(run.draftKey, run.draft, run.newThread ? run.title : '')
    setConversations(previous => threadRemoved ? previous.filter(thread => thread.id !== run.threadId) :
      previous.map(thread => thread.id !== run.threadId ? thread : {
        ...thread, messages: thread.messages.filter(message => message.turnId !== runId && message.live?.id !== runId),
      }))
    if (threadRemoved && !run.editor) {
      if (!editorView && activeId === run.threadId) {
        setBlankId(run.threadId); setWorkspaceProjectId(run.projectId); setActiveId(null); setChatDraftTitle(run.title)
      } else {
        const queue = recovered.current.get(run.projectId) ?? []
        if (!queue.includes(run.threadId)) recovered.current.set(run.projectId, [...queue, run.threadId])
      }
    }
    if (activeId === run.threadId && editorView === run.editor) setFocusComposer(version => version + 1)
  }

  // Stream IPC and provider checkpointing stay exact. Publish bounded UI
  // batches so a burst of tiny deltas does not remap every conversation and
  // all of its messages for every token. Non-stream barriers flush first.
  function flushStreamPaint() {
    const pending = streamPaint.current
    if (!pending.count) return
    clearTimeout(pending.timer)
    const batches = pending.batches
    streamPaint.current = { batches: new Map(), timer: undefined, count: 0, characters: 0 }
    for (const [threadId, batch] of batches) {
      if (activeRuns.current.get(threadId) !== batch.runId) batches.delete(threadId)
    }
    if (!batches.size) return
    setConversations(previous => previous.map(conversation => {
      const batch = batches.get(conversation.id)
      if (!batch) return conversation
      let index = conversation.messages.length - 1
      while (index >= 0 && conversation.messages[index].live?.id !== batch.runId) index--
      if (index < 0) return conversation
      const messages = conversation.messages.slice()
      messages[index] = appendChatStreamDeltas(messages[index], batch.events)
      return { ...conversation, messages }
    }))
  }
  function queueStreamPaint(threadId: string, event: ChatStreamDelta) {
    const pending = streamPaint.current
    const current = pending.batches.get(threadId)
    if (current && current.runId !== event.id) flushStreamPaint()
    const next = streamPaint.current
    let batch = next.batches.get(threadId)
    if (!batch) { batch = { runId: event.id, events: [] }; next.batches.set(threadId, batch) }
    batch.events.push(event)
    next.count++
    next.characters += event.delta.length
    if (next.count >= maxBufferedStreamDeltas || next.characters >= maxBufferedStreamCharacters) flushStreamPaint()
    else if (next.timer === undefined) next.timer = setTimeout(flushStreamPaint, streamPaintInterval)
  }

  function applyEvent(event: AiRunEvent) {
    const run = turns.current.get(event.id)
    if (!run || activeRuns.current.get(run.threadId) !== event.id) return
    if (run.buffered) { run.buffered.push(event); return }
    if (event.type === 'text' || event.type === 'reasoning') {
      queueStreamPaint(run.threadId, { ...event, at: event.at ?? Date.now() })
      return
    }
    flushStreamPaint()
    if (event.type === 'withdrawn') {
      if (event.threadId !== run.threadId) return
      restore(run, event.id, event.threadRemoved)
      finish(event.id, run, 'withdrawn')
      return
    }
    const now = event.at ?? Date.now()
    setConversations(previous => previous.map(conversation => conversation.id !== run.threadId ? conversation : ({ ...conversation, messages: conversation.messages.map(message => {
      if (message.live?.id !== event.id) return message
      const textSegments=advanceAssistantText(message.live.textSegments??[],event,message.text.length,message.live.toolReceipts?.length??0,message.live.reasoningSegments?.length??0)
      const reasoningSegments=advanceReasoning(message.live.reasoningSegments??[],event,message.live.reasoning.length,message.live.toolReceipts?.length??0,now)
      if (event.type === 'working' || event.type === 'compacting') return { ...message, live: { ...message.live, reasoningSegments, textSegments, activityPhase: event.type === 'compacting' ? 'compacting' : 'waiting' } }
      if (event.type === 'context') return { ...message, live: { ...message.live, contextEstimate: event.estimate } }
      if(event.type==='approval')return {...message,live:{...message.live,pendingApproval:event.proposal,textSegments}}
      if(event.type==='approval-cleared')return {...message,live:{...message.live,pendingApproval:message.live.pendingApproval?.id===event.proposalId?undefined:message.live.pendingApproval}}
      if (event.type === 'tool') return { ...message, live: { ...message.live, reasoningSegments, textSegments, activityPhase: 'waiting', toolReceipts: [...(message.live.toolReceipts ?? []), ...event.receipts] } }
      if (event.type !== 'completed' && event.type !== 'cancelled' && event.type !== 'error') return message
      return { ...message, live: { ...message.live, status: event.type, reasoningSegments, textSegments, pendingApproval:undefined, finishedAt: now, error: event.type === 'error' ? event.message : undefined, usage: event.type === 'completed' ? event.usage : undefined } }
    }) })))
    if (event.type === 'error') workspaceNotifications.publish({
      source: 'AI', severity: 'error', message: event.message, scope: run.threadId,
      context: initialProjects.find(project => project.id === run.projectId)?.name,
    })
    if (event.type === 'completed' || event.type === 'cancelled' || event.type === 'error') finish(event.id, run, event.type,event.type==='completed'&&event.steered===true)
  }
  const deliver = useRef(applyEvent)
  const restoreCurrent = useRef(restore)
  useLayoutEffect(() => { deliver.current = applyEvent; restoreCurrent.current = restore })
  useEffect(() => {
    const unsubscribe = window.tidecodeAi?.onRunEvent(event => deliver.current(event))
    return () => {
      unsubscribe?.()
      clearTimeout(streamPaint.current.timer)
      streamPaint.current = { batches: new Map(), timer: undefined, count: 0, characters: 0 }
    }
  }, [])

  /** Ordinary turns paint immediately; a replacement must not truncate the UI
   * until the single guarded SQLite transaction actually committed. */
  function start(text: string, original: ComposerDraft, profileId: string, model: string, effort?: string, replace?: ChatStartRequest['replace'], switchFromProfileId?: string, queued?:FollowUpEntry, serviceTier:ServiceTier='standard'): Promise<boolean> | undefined {
    const bridge = window.tidecodeAi
    const thread=queued?conversationsRef.current.find(item=>item.id===queued.threadId):active
    const targetProject=queued?.projectId??currentProjectId
    if (!bridge || !historyReady || thread?.loaded === false || !model || !text || thread?.archived || (thread?.providerProfileId && thread.providerProfileId !== profileId && thread.providerProfileId !== switchFromProfileId)) return
    if(queued&&!thread)return
    const id = thread?.id ?? (editorView ? activeId ?? blankId : blankId)
    if (activeRuns.current.has(id)) return
    if (replace && (!active || active.messages.at(-1)?.live?.id !== replace.expectedTailId ||
        !active.messages.some(message => message.role === 'user' && message.turnId === replace.turnId))) {
      setHistoryError('This conversation changed. Reopen the message to edit it.'); return
    }
    const now = Date.now(), runId = crypto.randomUUID()
    const draft: ComposerDraft = { text: original.text, mentions: original.mentions }
    const title = thread?.title ?? (draftTitle.trim() || text.replace(/\s+/g, ' ').slice(0,100)).slice(0,500)
    const run: TurnInFlight = { threadId: id, projectId: targetProject, draftKey:queued?(editorView?queued.threadId:'chat:'+queued.threadId):draftKey, draft, title: draftTitle, newThread: !thread, editor: editorView, followUpId:queued?.id, waiting: [], buffered: replace ? [] : undefined }
    const pair = (canonical: string): ChatMessage[] => [
      { role: 'user', turnId: runId, text: canonical, draft },
      { role: 'assistant', text: '', live: { id: runId, status: 'running', reasoning: '', reasoningSegments: [], textSegments: [], activityPhase: 'waiting', model, startedAt: now } },
    ]
    void preloadMarkdown().catch(() => undefined)
    activeRuns.current.set(id, runId)
    turns.current.set(runId, run)
    setHistoryError(undefined)
    if (!replace) {
      if (thread) setConversations(previous => previous.map(thread => thread.id === id ? { ...thread, updatedAt: now, messages: [...thread.messages, ...pair(text)] } : thread))
      else {
        setConversations(previous => [{ id, title, projectId: currentProjectId, providerProfileId: profileId, codeModeExample: activeExample, updatedAt: now, messages: pair(text), loaded: true, pinned: false, archived: false }, ...previous])
        if (editorView) { editorTabs.open(currentProjectId, id); editorTabs.updateDraft(id, { title: '' }) }
        setActiveId(id)
      }
    }
    const fail = (message: string) => {
      if (!replace) restoreCurrent.current(run, runId, run.newThread)
      finish(runId, run, 'error'); setHistoryError(message)
      return false
    }
    return bridge.start({ id: runId, profileId, model, effort, threadId: id, projectId: targetProject, title, text, draft, replace, switchFromProfileId,approvalMode:queued?.approvalMode??approvalMode,serviceTier:queued?.serviceTier??serviceTier,contextCompaction:queued?.contextCompaction??contextCompaction,followUpId:queued?.id }).then(result => {
      if (!result.ok) return fail(result.message)
      const canonical = result.value.text
      if (result.value.codeModeExample) setConversations(previous => previous.map(thread => thread.id === id ? { ...thread, codeModeExample: result.value.codeModeExample } : thread))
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

  // Queue jobs are serialized with enqueue/reorder/removal. The database
  // consumes an entry only in the transaction which creates its actual turn.
  function drainPending(threadId:string,forceSteer=false){
    void queueOperation(async()=>{
      if((pausedFollowUps.current.has(threadId)&&!forceSteer)||activeRuns.current.has(threadId))return
      const entries=await refreshFollowUps()
      const entry=entries.find(item=>item.threadId===threadId)
      if(!entry||(pausedFollowUps.current.has(threadId)&&!(forceSteer&&entry.behavior==='steer'))||activeRuns.current.has(threadId))return
      const accepted=await start(entry.text,entry.draft,entry.profileId,entry.model,entry.effort,undefined,undefined,entry)
      if(!accepted)pausePending(threadId,true)
      await refreshFollowUps()
    }).catch(error=>{
      pausePending(threadId,true);setHistoryError(error instanceof Error?error.message:'Pending message could not be sent.')
    })
  }
  useLayoutEffect(()=>{drainQueue.current=drainPending})
  function enqueueActive(text:string,draft:ComposerDraft,behavior:'queue'|'steer',model?:string,effort?:string,serviceTier?:ServiceTier){
    if(!active||active.archived||!window.tidecodeAi?.enqueueFollowUp)return false
    const threadId=active.id,runId=activeRuns.current.get(threadId)
    if(!runId)return false
    const originalKey=draftKey
    if(!followUpsRef.current.some(entry=>entry.threadId===threadId))pausePending(threadId,false)
    const id=crypto.randomUUID()
    void queueOperation(async()=>{
      const result=await window.tidecodeAi!.enqueueFollowUp(runId,{id,text,draft,behavior,model,effort,approvalMode,serviceTier,contextCompaction})
      if(!result.ok)throw new Error(result.message)
      // Persistence succeeded. A failed refresh must not restore a duplicate draft.
      try{await refreshFollowUps()}
      catch{setHistoryError('Pending message saved; the queue list could not refresh.')}
    }).catch(error=>{
      editorTabs.recoverDraft(originalKey,draft,'')
      setHistoryError(error instanceof Error?error.message:'Follow-up could not be queued.')
    })
    return true
  }
  function removePending(id:string){
    void queueOperation(async()=>{const result=await window.tidecodeAi!.removeFollowUp(id);if(!result.ok)throw new Error(result.message);await refreshFollowUps()})
      .catch(error=>setHistoryError(error instanceof Error?error.message:'Pending message could not be removed.'))
  }
  function movePending(id:string,beforeId:string|null){
    void queueOperation(async()=>{const result=await window.tidecodeAi!.moveFollowUp(id,beforeId);if(!result.ok)throw new Error(result.message);await refreshFollowUps()})
      .catch(error=>setHistoryError(error instanceof Error?error.message:'Pending messages could not be reordered.'))
  }

  function cancelThread(threadId: string, withdrawEmpty: boolean | 'before-output'): Promise<EndState> {
    const id = activeRuns.current.get(threadId), run = id && turns.current.get(id)
    if (!id || !run || !window.tidecodeAi) return Promise.resolve('missing')
    pausePending(threadId,true)
    return new Promise(resolve => {
      run.waiting.push(resolve)
      void window.tidecodeAi!.cancel(id, run.followUpId ? false : withdrawEmpty).then(result => {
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
    active, activeExample,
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
    draftVersion, composerThreadId: activeId ?? blankId,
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
    clearSentDraft: (draft: ComposerDraft) => editorTabs.clearSentDraft(draftKey,draft),
    send: (text: string, draft: ComposerDraft, profile: string, model: string, effort?: string, switchFromProfileId?: string, serviceTier?:ServiceTier) => !!start(text,draft,profile,model,effort,undefined,switchFromProfileId,undefined,serviceTier),
    replaceTurn: (text: string, draft: ComposerDraft, profile: string, model: string, effort: string | undefined, replace: NonNullable<ChatStartRequest['replace']>, switchFromProfileId?: string, serviceTier?:ServiceTier) =>
      start(text,draft,profile,model,effort,replace,switchFromProfileId,undefined,serviceTier) ?? Promise.resolve(false),
    cancelActive: () => { if (activeId) void cancelThread(activeId, 'before-output') }, cancelThread, focusComposer,
    pendingFollowUps: followUps.filter(entry=>entry.threadId===activeId),
    followUpsPaused: !!activeId&&pausedFollowUps.current.has(activeId),
    enqueueFollowUp:enqueueActive,removeFollowUp:removePending,moveFollowUp:movePending,
    resumeFollowUps:()=>{if(activeId){pausePending(activeId,false);drainQueue.current(activeId)}},


    decideMockAction,
    decideRealApproval:(id:string,proposalId:string,decision:ApprovalDecision)=>{
      void window.tidecodeAi?.decideApproval(id,proposalId,decision).then(result=>{if(!result.ok)setHistoryError(result.message)}).catch(()=>setHistoryError('Approval could not be submitted.'))
    },
  }
}
