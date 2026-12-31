import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useImperativeHandle, type Ref, type MouseEvent, type ReactNode } from 'react'
import { Check, Copy, GitBranch, Undo2 } from 'lucide-react'
import { Arrow } from '../ui/utilities/Arrow'
import { DiagramGallery } from '../ui/components/diagram/DiagramGallery'
import { Button, IconButton } from '../ui/components/button/Button'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { FileDiffPreview, type PreviewFileDiff } from './FileDiffPreview'
import { ChatDiffTabHost, ChatFolderRevealHost } from './ChatDiffTab'
import { StreamingMarkdown as Markdown } from '../../shared/StreamingMarkdown'
import { ChatActivity, LiveChatActivity, mockTimeline, requiresMockApproval, useMockClock, type MockActivity } from './ChatActivity'
import { ChatApprovalDock, type ApprovalChange, type ApprovalDecision, type ChatApprovalPresentation, type ChatApprovalHandle } from './ChatApproval'
import { useChatFollowScroll, type ChatScrollState } from './useChatFollowScroll'
import type { ComposerDraft } from '../../shared/composerMentions'
import type { ApprovalMode } from '../../shared/ai'
import { ChatUserMessage } from './ChatUserMessage'
import { finalAssistantText } from '../../shared/reasoningTimeline'
import compactMarkdown from '../../shared/CompactMarkdown.module.css'
import styles from './ChatMessages.module.css'

export interface ChatMessage {
  role: 'user' | 'assistant'
  text: string
  turnId?: string
  draft?: ComposerDraft
  live?: { id: string; status: 'running' | 'completed' | 'cancelled' | 'error'; activityDeferred?: true; reasoning: string; reasoningSegments?: import('../../shared/reasoningTimeline').ReasoningSegment[]; textSegments?: import('../../shared/reasoningTimeline').AssistantTextSegment[]; startedAt: number; activityPhase?: 'waiting' | 'reasoning' | 'text' | 'compacting'; reasoningStartedAt?: number; firstTextAt?: number; finishedAt?: number; error?: string; contextEstimate?: import('../../shared/ai').AiContextEstimate; toolReceipts?: import('../../shared/ai').WorkspaceToolReceipt[]; pendingApproval?: import('../../shared/ai').MutationPreview; usage?: { inputTokens: number; outputTokens: number }; model?: string }
  fileDiffs?: PreviewFileDiff[]
  activity?: MockActivity
  demo?: { id: string; startedAt: number; mode: ApprovalMode; decision?: ApprovalDecision; decidedAt?: number }
}

export interface ChatApprovalState { requestId?: string; presentation?: ChatApprovalPresentation }

export function mockRunEndAt(demo: NonNullable<ChatMessage['demo']>) {
  const reviewAt = demo.startedAt + mockTimeline.streaming
  const resumesAt = demo.mode === 'Full access' ? reviewAt : demo.decidedAt
  return resumesAt === undefined ? Infinity : Math.max(resumesAt, reviewAt) + mockTimeline.finished - mockTimeline.streaming
}

interface ChatMessageRowProps {
  message: ChatMessage
  threadId?: string
  projectId?: string
  compact: boolean
  showDiscovery?: boolean
  showFailedCalls?: boolean
  lastInTurn: boolean
  editComposer?: ReactNode
  onEdit?: (message: ChatMessage) => void
  revertTarget?: ChatMessage
  onRevert?: (message: ChatMessage) => void
  standaloneRevert: boolean
  actionsBusy?: boolean
  deferLayout?: boolean
  onBranch?: (turnId: string) => Promise<void>
}

const ChatMessageRow = memo(function ChatMessageRow({message,threadId,projectId,compact,showDiscovery,showFailedCalls,lastInTurn,editComposer,onEdit,revertTarget,onRevert,standaloneRevert,deferLayout,onBranch,actionsBusy}:ChatMessageRowProps) {
  const edit = onEdit ? () => onEdit(message) : undefined
  const revert = revertTarget?.turnId && onRevert ? { turnId: revertTarget.turnId, invoke: () => onRevert(revertTarget) } : undefined
  const finalText = finalAssistantText(message.text, message.live?.textSegments)
  const copyText = message.live?.status !== 'running' && finalText.trim() ? finalText : undefined
  return <article
    className={message.role === 'user' ? (editComposer ? styles.inlineEditor : styles.userMessage) : styles.assistantMessage + ' ' + compactMarkdown.container}
    data-turn-id={message.turnId}
    data-defer-layout={deferLayout || undefined}
    data-editable={edit ? 'true' : undefined}
    aria-label={message.role === 'user' ? 'You' : 'Assistant'}
  >
    {message.role === 'assistant' ? (
      message.demo ? <MockAssistant message={message} demo={message.demo} compact={compact} lastInTurn={lastInTurn} /> :
        <>
          {message.live && <LiveChatActivity threadId={threadId} projectId={projectId} {...message.live} running={message.live.status === 'running'} hasText={!!message.text} text={message.text} compact={compact} showDiscovery={showDiscovery} showFailedCalls={showFailedCalls} />}
          {finalText && <AssistantBody message={message.text === finalText ? message : {...message,text:finalText}} compact={compact} streaming={message.live?.status === 'running' && message.live.activityPhase === 'text'} />}
          {message.live?.status === 'error' && <p role="alert">{message.live.error}</p>}
          {message.live?.status === 'cancelled' && <p role="status">Stopped</p>}
          {lastInTurn && (copyText || revert) && <ResponseActions text={copyText}
            finishedAt={message.live?.status !== 'running' ? message.live?.finishedAt : undefined} revert={revert} disabled={actionsBusy}
            onBranch={copyText && onBranch && message.live?.status === 'completed' ? () => onBranch(message.live!.id) : undefined} />}
        </>
    ) : (
      editComposer ??
        <>
          <ChatUserMessage threadId={threadId} projectId={projectId} text={message.text} draft={message.draft} onEdit={edit} />
          {revert && standaloneRevert && <ResponseActions revert={revert} disabled={actionsBusy} />}
        </>
    )}
  </article>
})
export interface ChatMessagesHandle { pauseFollow(): void }
interface ChatMessagesProps {
  ref?: Ref<ChatMessagesHandle>
  messages: ChatMessage[]
  showDiscovery?: boolean
  showFailedCalls?: boolean
  loading?: boolean
  emptyStateFolderName?: string
  compact?: boolean
  onDecision: (id: string, decision: ApprovalDecision) => void
  onRealDecision?: (id:string,proposalId:string,decision:ApprovalDecision)=>void
  composerMenuOpen?: boolean
  scrollState?: ChatScrollState
  approvalState?: ChatApprovalState
  visible?: boolean
  tabId?: string
  threadId?: string
  projectId?: string
  onEditMessage?: (message: ChatMessage) => void
  onRevertMessage?: (message: ChatMessage) => void
  actionsBusy?: boolean
  editingTurnId?: string
  revertPreview?: boolean
  editComposer?: ReactNode
  onBranchMessage?: (turnId: string) => Promise<void>
}

const streamedIntro = [
  'I reviewed the sample workspace and found that the action bar already has a full-width setting. The proposed change adds a selection-only option alongside it, so the two behaviors can be reviewed independently.',
  'The activity above shows the sample read and search results and records the outcome of any requested changes.',
  'This is a mock conversation. No project files were read, changed, or deleted.',
].join('\n\n')

const responseTimeFormat = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})
function ResponseActions({ text, onBranch, finishedAt, revert, disabled }: { disabled?: boolean; text?: string; onBranch?: () => Promise<void>; finishedAt?: number; revert?: { turnId: string; invoke: () => void } }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const [branching, setBranching] = useState(false)
  useEffect(() => {
    if (status === 'idle') return
    const timer = window.setTimeout(() => setStatus('idle'), 1800)
    return () => window.clearTimeout(timer)
  }, [status])
  const label = status === 'copied' ? 'Copied' : status === 'error' ? 'Copy unavailable' : 'Copy response'
  return <div className={styles.responseActions}>
    {finishedAt !== undefined && Number.isFinite(finishedAt) && <time className={styles.responseTime} dateTime={new Date(finishedAt).toISOString()}>{responseTimeFormat.format(finishedAt)}</time>}
    {text && <Tooltip content={status === 'idle' ? 'Copy' : label} feedback={status !== 'idle'} onDismiss={() => setStatus('idle')}>
      <IconButton className={styles.messageAction} size="sm" variant="ghost" label={label} type="button"
        onClick={async () => {
          try { await navigator.clipboard.writeText(text); setStatus('copied') }
          catch { setStatus('error') }
        }}>
        {status === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      </IconButton>
    </Tooltip>}
    {onBranch && <Tooltip content="Branch">
      <IconButton className={styles.messageAction} size="sm" variant="ghost" label="Branch in new chat" type="button" disabled={branching || disabled}
        onClick={async () => { setBranching(true); try { await onBranch() } finally { setBranching(false) } }}>
        <GitBranch size={16} aria-hidden="true" />
      </IconButton>
    </Tooltip>}
    {revert && <Tooltip content="Revert">
      <IconButton className={styles.messageAction} size="sm" variant="ghost" label="Revert and edit this message" type="button"
        data-revert-turn={revert.turnId} disabled={disabled} onClick={revert.invoke}>
        <Undo2 size={16} aria-hidden="true" />
      </IconButton>
    </Tooltip>}
  </div>
}
const AssistantBody = memo(function AssistantBody({ message, compact, streaming = false }: { message: ChatMessage; compact: boolean; streaming?: boolean }) {
  return <div className={styles.responseBody} data-response-body><DiagramGallery>
    <Markdown content={message.text} streaming={streaming} size="md" variant={compact ? 'compact' : 'default'}
      className={`${compactMarkdown.prose} ${compactMarkdown.chatBoundary}`} />
    {message.fileDiffs && <FileDiffPreview files={message.fileDiffs} />}
  </DiagramGallery></div>
}, (previous, next) => previous.compact === next.compact && previous.streaming === next.streaming && previous.message.text === next.message.text && previous.message.fileDiffs === next.message.fileDiffs)

function MockAssistant({ message, demo, compact, lastInTurn }: {
  message: ChatMessage; demo: NonNullable<ChatMessage['demo']>; compact: boolean; lastInTurn: boolean
}) {
  const reviewAt = demo.startedAt + mockTimeline.streaming
  const waitsForApproval = demo.mode !== 'Full access'
  const resumesAt = waitsForApproval ? demo.decidedAt : reviewAt
  const endAt = resumesAt === undefined ? reviewAt : mockRunEndAt(demo)
  const clock = useMockClock(endAt)
  const sinceStart = Math.max(0, clock - demo.startedAt)
  const elapsed = resumesAt === undefined || clock < reviewAt
    ? Math.min(sinceStart, mockTimeline.streaming)
    : mockTimeline.streaming + Math.max(0, clock - Math.max(resumesAt, reviewAt))
  const settled = resumesAt !== undefined && clock >= endAt
  const workDuration = settled ? endAt - demo.startedAt : undefined
  const fraction = Math.max(0, Math.min(1, (elapsed - mockTimeline.streaming) / (mockTimeline.finished - mockTimeline.streaming)))
  const text = streamedIntro.slice(0, Math.ceil(streamedIntro.length * fraction))
  return <>
    {message.activity && <ChatActivity activity={message.activity} activityId={demo.id} elapsed={elapsed} mode={demo.mode} decision={demo.decision} workDuration={workDuration} />}
    {text && <p className={styles.streamed} data-streaming={!settled} aria-live={settled ? undefined : 'off'}>{text}</p>}
    {settled && <AssistantBody message={demo.mode === 'Manual' && demo.decision === 'denied' ? { ...message, fileDiffs: undefined } : message} compact={compact} />}
    {settled && lastInTurn && message.text.trim() && <ResponseActions text={message.text} finishedAt={endAt} />}
  </>
}

// App-authored provider prefix shown in the conversation. These bubbles
// are rendered separately from real messages and have no edit/revert/actions.
export function ChatMessages({ ref, messages, showDiscovery, showFailedCalls, loading, emptyStateFolderName, onDecision, onRealDecision, composerMenuOpen = false, scrollState, approvalState,
  visible = true, compact = false, tabId, threadId, projectId, onEditMessage, onRevertMessage, editingTurnId, revertPreview, editComposer, onBranchMessage, actionsBusy }: ChatMessagesProps) {
  const approvalDock = useRef<ChatApprovalHandle>(null)
  const collapseOnScroll = useCallback(() => approvalDock.current?.collapse(), [])
  const streaming = messages.some(message => message.live?.status === 'running' || (message.demo && mockRunEndAt(message.demo) > Date.now()))
  const { scrollArea, content, following, atLatest, jumpToLatest, pauseFollow } = useChatFollowScroll(messages.length > 0, scrollState, collapseOnScroll, visible, streaming, messages, !!editComposer)
  useImperativeHandle(ref, () => ({ pauseFollow }))
  const hasEditComposer = Boolean(editComposer)
  const longHistory = messages.length > 200
  useLayoutEffect(() => {
    if (!visible || !editingTurnId || !hasEditComposer) return
    const area = scrollArea.current
    const form = area?.querySelector('textarea[aria-label="Edit message"]')?.closest('form')
    if (!area || !form) return
    const bounds = area.getBoundingClientRect(), field = form.getBoundingClientRect()
    // Keep the editor accessible when replacing a small bubble with a taller form.
    if (field.top < bounds.top + 8) area.scrollTop += field.top - bounds.top - 8
    else if (field.bottom > bounds.bottom - 8 && field.height < bounds.height - 16) area.scrollTop += field.bottom - bounds.bottom + 8
  }, [editingTurnId, hasEditComposer, visible, scrollArea])

  const openDiff = useContext(ChatDiffTabHost)
  const revealFolder = useContext(ChatFolderRevealHost)
  const pending = messages.find(message => message.activity && message.demo && message.demo.mode !== 'Full access' && !message.demo.decision)
  const [clock, setClock] = useState(Date.now)
  const reviewAt = pending?.demo ? pending.demo.startedAt + mockTimeline.streaming : null
  useEffect(() => {
    if (reviewAt === null) return
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, reviewAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [reviewAt])
  const mountedAt = useRef(Date.now())
  const wasVisible = useRef(visible)
  const restoringReview = reviewAt !== null && (reviewAt <= mountedAt.current || !wasVisible.current)
  useLayoutEffect(() => { wasVisible.current = visible; return () => { wasVisible.current = false } }, [visible])
  const activeReview = visible && reviewAt !== null && Math.max(clock, Date.now()) >= reviewAt ? pending : undefined
  const realReview=visible?messages.find(message=>message.live?.status==='running'&&message.live.pendingApproval):undefined
  const proposal=realReview?.live?.pendingApproval
  const reviewId = proposal?.id??activeReview?.demo?.id
  if (approvalState && reviewId && approvalState.requestId !== reviewId) {
    approvalState.requestId = reviewId
    approvalState.presentation = { seen: false, open: false }
  }
  const reviewFiles = activeReview?.activity?.changes.flatMap<ApprovalChange>(({ result, label }) => {
    if (!activeReview.demo || !requiresMockApproval(result, activeReview.demo.mode)) return []
    if (result.kind === 'delete') return [{ kind: 'delete', path: result.path, folder: result.folder, onInspect: result.folder && revealFolder ? () => revealFolder(result.path) : undefined }]
    return [{ kind: result.file.status === 'added' ? 'create' : 'edit', path: result.file.filename, onInspect: openDiff ? () => openDiff('proposal:' + activeReview.demo!.id + ':' + label, result.file, true) : undefined }]
  }) ?? []

  const realReviewFiles:ApprovalChange[]=proposal?[
    {kind:proposal.kind,path:proposal.path,folder:proposal.folder,
      summary:proposal.kind==='inspect'||proposal.kind==='command'?proposal.summary:undefined, command:proposal.command,
      onInspect:proposal.folder&&revealFolder?()=>revealFolder(proposal.path):!proposal.folder&&proposal.diffs.length===1&&openDiff?()=>openDiff('proposal:'+proposal.id,proposal.diffs[0],true):undefined},
    ...(proposal.folder?proposal.files.map<ApprovalChange>(file=>{
      const diff=proposal.diffs.find(item=>item.filename===file.path)
      return {kind:'delete',path:file.path,onInspect:diff&&openDiff?()=>openDiff('proposal:'+proposal.id+':'+file.path,diff,true):undefined}
    }):[])
  ]:[]


  function navigateFragment(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (!(event.target instanceof Element)) return
    const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]')
    if (!link) return
    const fragment = link.getAttribute('href')?.slice(1)
    if (!fragment) return

    const area = event.currentTarget
    const target = document.getElementById(fragment)
    if (!target || !area.contains(target)) return

    event.preventDefault()
    if (!target.hasAttribute('tabindex') && target.tabIndex < 0) {
      target.tabIndex = -1
    }
    target.focus({ preventScroll: true })
    const offset = target.getBoundingClientRect().top - area.getBoundingClientRect().top
    area.scrollTop += offset - 16
  }

  const userTurns = new Map(messages.flatMap(message => message.role === 'user' && message.turnId ? [[message.turnId, message] as const] : []))
  const replyTurns = new Set(messages.flatMap(message => message.role === 'assistant' && message.live ? [message.live.id] : []))
  const tail = messages.at(-1)
  // While following, reserve the remaining viewport beneath a short live reply.
  // The footer remains in its owning article, including after manual detachment.
  const pinLiveFooter = visible && following && !hasEditComposer && !!onRevertMessage &&
    tail?.role === 'assistant' && tail.live?.status === 'running' && userTurns.has(tail.live.id)
  // Stable delegates invoke the latest permission/edit/branch handlers,
  // without rerendering every settled row on each streamed update.
  const rowActions = useRef({ onEditMessage, onRevertMessage, onBranchMessage })
  useLayoutEffect(() => { rowActions.current = { onEditMessage, onRevertMessage, onBranchMessage } }, [onEditMessage, onRevertMessage, onBranchMessage])
  const editMessage = useCallback((message: ChatMessage) => rowActions.current.onEditMessage?.(message), [])
  const revertMessage = useCallback((message: ChatMessage) => rowActions.current.onRevertMessage?.(message), [])
  const branchMessage = useCallback(async (turnId: string) => { await rowActions.current.onBranchMessage?.(turnId) }, [])
  return (
    <div className={styles.viewport} data-ss-scrollbar-host="" data-chat-tab-content={tabId} data-revert-preview={revertPreview || undefined}>
    <section ref={scrollArea} className={styles.scrollArea} data-workspace-edge-fade data-chat-following={following} data-long-history={longHistory || undefined} aria-label={visible ? "Conversation" : undefined} onClick={navigateFragment}>
      {loading ? <div aria-busy="true" /> : messages.length === 0 ? (
        <div className={styles.empty} data-empty-thread>
          <span className={styles.wordmark} role="img" aria-label="TideCode"
            style={{ maskImage: `url("${import.meta.env.BASE_URL}assets/tidecode-word.svg")` }} />
          <div className={styles.emptyCopy}>
            <h2>{emptyStateFolderName ? 'Start a conversation in ' + emptyStateFolderName : 'Start a conversation'}</h2>
            <p>Send a message to begin chatting</p>
          </div>
        </div>
      ) : (
        <div ref={content} className={styles.messages} data-live-footer={pinLiveFooter || undefined} role="log" aria-label={visible ? "Messages" : undefined}>
          {messages.map((message, index) => {
            const lastInTurn = message.role === 'assistant' && messages[index + 1]?.role !== 'assistant'
            const editing = visible && !!editComposer && message.role === 'user' && !!message.turnId && message.turnId === editingTurnId
            const revertTarget = visible && onRevertMessage ? (message.role === 'user' ? message : message.live ? userTurns.get(message.live.id) : undefined) : undefined
            return <ChatMessageRow
              key={message.demo?.id ?? (message.turnId ? message.role + ':' + message.turnId : index)}
              message={message} threadId={threadId} projectId={projectId} compact={compact} showDiscovery={showDiscovery} showFailedCalls={showFailedCalls} lastInTurn={lastInTurn}
              editComposer={editing ? editComposer : undefined}
              onEdit={message.role === 'user' && !!message.turnId && visible && onEditMessage ? editMessage : undefined}
              revertTarget={revertTarget} onRevert={revertTarget ? revertMessage : undefined} actionsBusy={actionsBusy}
              deferLayout={longHistory && index < messages.length - 40 && message.role === 'assistant' && message.live?.status !== 'running' && !message.demo}
              standaloneRevert={message.role === 'user' && !!revertTarget?.turnId && !replyTurns.has(revertTarget.turnId)}
              onBranch={onBranchMessage ? branchMessage : undefined}
            />
          })}
        </div>
      )}
    </section>
    {proposal&&realReview?.live ? <ChatApprovalDock ref={approvalDock} key={proposal.id} changes={realReviewFiles}
      real composerMenuOpen={composerMenuOpen} presentation={approvalState?.presentation} initialOpen={!wasVisible.current}
      onDecision={decision=>onRealDecision?.(realReview.live!.id,proposal.id,decision)} /> :
    activeReview?.demo ? <ChatApprovalDock ref={approvalDock} key={activeReview.demo.id} changes={reviewFiles} composerMenuOpen={composerMenuOpen} presentation={approvalState?.presentation} initialOpen={restoringReview}
      onDecision={decision => onDecision(activeReview.demo!.id, decision)} /> :
    visible && !following && !atLatest && messages.length > 0 && <Button size="sm" variant="secondary" className={styles.jump} onClick={jumpToLatest}>
      <Arrow direction="down" size={14} /> Jump to latest
    </Button>}
    </div>
  )
}
