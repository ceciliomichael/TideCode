import { memo, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { StreamingMarkdown as Markdown } from '../../shared/StreamingMarkdown'
import { DiagramGallery } from '../ui/components/diagram/DiagramGallery'
import compactMarkdown from '../../shared/CompactMarkdown.module.css'
import type { ApprovalDecision } from './ChatApproval'
import type { ApprovalMode, MutationPreview, WorkspaceToolReceipt } from '../../shared/ai'
import { ChatToolResult, CompactionTokenChange, deletedFileDiff, type ToolResult } from './ChatToolResult'
import { ChatUserMessage } from './ChatUserMessage'
import { ChatDiffTabHost } from './ChatDiffTab'
import { groupReasoningForDisplay, isVisibleActivityReceipt, projectVisibleActivity } from '../../shared/reasoningTimeline'
import styles from './ChatActivity.module.css'
import messageStyles from './ChatMessages.module.css'

type ChangeResult = Extract<ToolResult, { kind: 'diff' | 'delete' }>

export function requiresMockApproval(result: ChangeResult, mode: ApprovalMode) {
  return mode === 'Manual' || (mode === 'Approve for me' && result.kind === 'delete')
}

export interface MockActivity {
  summary: string
  explore: ({ result: Extract<ToolResult, { kind: 'list' }> } |
    { label: string; result: Extract<ToolResult, { kind: 'read' | 'search' }> })[]
  changes: { label: string; result: ChangeResult }[]
}

function Disclosure({ label, active = false, kind, rejected = false, children, collapsedChildren, title }: {
  label: ReactNode; active?: boolean; kind?: 'work' | 'change' | 'reasoning' | 'discovery' | 'compaction'; rejected?: boolean; children: ReactNode; collapsedChildren?:ReactNode; title?:string
}) {
  const [choice, setChoice] = useState<{ open: boolean; active: boolean }>()
  const open = choice?.active === active ? choice.open : active
  const id = useId()
  const disclosure = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Report the committed layout even if rapid toggles coalesce into one
    // ResizeObserver delivery with the same final size.
    disclosure.current?.dispatchEvent(new Event('tidecode:chat-content-layout', { bubbles: true }))
  }, [open])
  return <div ref={disclosure} className={styles.disclosure} data-activity-kind={kind}>
    <button type="button" className={styles.trigger} aria-expanded={open} aria-controls={id} data-running={active} title={title}
      onClick={() => {
        // Manual expansion is a reading action, not new streamed output.
        // Suspend bottom-follow before the disclosure changes layout.
        if (!open) disclosure.current?.dispatchEvent(new Event('tidecode:chat-disclosure-opening', { bubbles: true }))
        setChoice({ open: !open, active })
      }}>
      {rejected ? <span className={styles.rejectedLabel} data-rejected-label>
        <span className={styles.toolName}>{label}</span><span className={styles.rejectedStatus}>{' — Rejected by user'}</span>
      </span> : <span className={styles.toolName}>{label}</span>}
      <ChevronRight size={14} aria-hidden="true" />
    </button>
    <div id={id} hidden={!open} className={styles.body}>{open && children}</div>
    {!open && collapsedChildren}
  </div>
}

function ReasoningMarkdown({ content, streaming }: { content: string; streaming?: boolean }) {
  return <DiagramGallery>
    <Markdown content={content} streaming={streaming} size="md" variant="compact" className={`${compactMarkdown.prose} ${compactMarkdown.chatBoundary} ${styles.reasoningProse}`} />
  </DiagramGallery>
}

const splashMessages = ['Working on it', 'Still working on your request', 'Waiting for the response'] as const

function WaitingSplash() {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setIndex(current => (current + 1) % splashMessages.length), 5000)
    return () => window.clearInterval(timer)
  }, [])
  return <p className={styles.waiting} role="status" aria-label="Assistant is working">{splashMessages[index]}</p>
}

function LiveMutationReceipt({receipt,runId}:{receipt:Extract<WorkspaceToolReceipt,{kind:'mutation'}>;runId:string}){
  const openDiff=useContext(ChatDiffTabHost)
  const [error,setError]=useState<string>()
  const [busy,setBusy]=useState(false)
  async function inspect(relative:string){
    if(!openDiff||busy)return
    setBusy(true);setError(undefined)
    try{
      const result=await window.tidecodeAi?.readToolDiff(runId,receipt.id,relative)
      if(!result?.ok){setError(result&&!result.ok?result.message:'Saved diff is unavailable.');return}
      openDiff(runId+':'+receipt.id+':'+relative,result.value)
    }catch{setError('Saved diff could not be opened.')}finally{setBusy(false)}
  }
  const count=(added:number,removed:number)=><><span className={styles.addedCount}>+{added}</span><span className={styles.removedCount}>-{removed}</span></>
  if(receipt.folder)return <Disclosure label={receipt.label} kind="change">
    <ul className={styles.directoryListing} aria-label="Deleted files">{receipt.files.map(file=><li key={file.path}>
      {openDiff&&!file.binary?<button className={styles.trigger} type="button" data-deleted-file-diff disabled={busy} onClick={()=>void inspect(file.path)}>
        <span className={styles.toolName}>{file.path}</span><span className={styles.removedCount}>-{file.removedLines}</span>
      </button>:<span>{file.path}</span>}
    </li>)}</ul>
    {error&&<p role="alert">{error}</p>}
  </Disclosure>
  const file=receipt.files[0]
  return <div data-activity-kind="change">
    {openDiff&&file&&!file.binary?<button type="button" className={styles.trigger} data-chat-diff-action disabled={busy} onClick={()=>void inspect(file.path)}>
      <span className={styles.toolName}>{receipt.label}</span>{count(receipt.addedLines,receipt.removedLines)}
    </button>:<span className={styles.toolName}>{receipt.label}{file&&!file.binary&&count(receipt.addedLines,receipt.removedLines)}</span>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

interface LiveActivityProps {
  id:string; threadId?:string; projectId?:string; showDiscovery?:boolean; showFailedCalls?:boolean; activityDeferred?: true; reasoning: string; running: boolean; hasText: boolean; startedAt: number; reasoningStartedAt?: number; firstTextAt?: number; finishedAt?: number; toolReceipts?: WorkspaceToolReceipt[]; activityPhase?: 'waiting' | 'reasoning' | 'text' | 'compacting'; pendingApproval?: MutationPreview; reasoningSegments?: import('../../shared/reasoningTimeline').ReasoningSegment[]; textSegments?: import('../../shared/reasoningTimeline').AssistantTextSegment[]; text: string; compact: boolean
}
function LegacySteerBubble({receipt,threadId,projectId}:{receipt:Extract<WorkspaceToolReceipt,{kind:'steer'}>;threadId?:string;projectId?:string}) {
  return <div className={messageStyles.userMessage} aria-label="You" data-activity-kind="steer"><ChatUserMessage threadId={threadId} projectId={projectId} text={receipt.text} draft={receipt.draft}/></div>
}

function LiveActivitySteps({id,threadId,projectId,showDiscovery,showFailedCalls,reasoning,running,startedAt,reasoningStartedAt,firstTextAt,finishedAt,toolReceipts:rawReceipts=[],reasoningSegments,textSegments,text,compact,waiting,thinking,compacting,pendingApproval}: LiveActivityProps & {waiting:boolean;thinking:boolean;compacting:boolean}) {
  const rawIntermediate = textSegments?.filter(segment => segment.intermediate && text.slice(segment.start,segment.end).trim()) ?? []
  // New runs retain exact segment offsets and the receipt position. Legacy
  // histories only have one combined reasoning string; display it honestly.
  const rawSegments = reasoningSegments ?? (reasoning.trim() ? [{
    start: 0, end: reasoning.length, receiptIndex:0, startedAt:reasoningStartedAt??startedAt,
    finishedAt:firstTextAt??finishedAt
  }] : [])
  const {receipts:toolReceipts,reasoning:segments,text:intermediate}=projectVisibleActivity(rawReceipts,rawSegments,rawIntermediate,{showDiscovery,showFailedCalls})
  const byReceipt = groupReasoningForDisplay(segments,reasoning,intermediate,toolReceipts.length)
  const textByReceipt = new Map<number, typeof rawIntermediate>()
  intermediate.forEach(segment => {
    const slot = Math.max(0, Math.min(toolReceipts.length,segment.receiptIndex))
    const list = textByReceipt.get(slot) ?? []
    list.push(segment); textByReceipt.set(slot, list)
  })
  const activityRows:ReactNode[]=[]
  let currentReasoning=false
  function appendText(segment: typeof intermediate[number]) {
    activityRows.push(<div key={'text:'+segment.start} data-activity-kind="message"><DiagramGallery>
      <Markdown content={text.slice(segment.start,segment.end)} size="md" variant={compact ? 'compact' : 'default'}
        className={`${compactMarkdown.prose} ${compactMarkdown.chatBoundary}`} />
    </DiagramGallery></div>)
  }
  for(let position=0;position<=toolReceipts.length;position++){
    const texts = textByReceipt.get(position) ?? []
    let textIndex = 0
    for(const group of byReceipt.get(position)??[]){
      while(textIndex < texts.length && texts[textIndex].reasoningIndex <= group.firstIndex) appendText(texts[textIndex++])
      const last=group.segments.at(-1)!
      // A provider may finish reasoning before a tool receipt appears. Keep
      // the trailing visible group active until a real UI boundary, while
      // its recorded reasoning interval has already stopped.
      const active=running&&!pendingApproval&&(thinking||waiting)&&position===toolReceipts.length&&group===byReceipt.get(position)?.at(-1)&&textIndex===texts.length
      if(active)currentReasoning=true
      const end=last.finishedAt??(!running?finishedAt:undefined)
      const duration=group.segments.reduce((sum,segment)=>sum+Math.max(0,(segment.finishedAt??finishedAt??segment.startedAt)-segment.startedAt),0)
      const label=active?'Thinking':end!==undefined?'Thought for '+formatWorkDuration(duration):'Thought'
      activityRows.push(<Disclosure key={'reasoning:'+group.firstIndex} label={label} active={active} kind="reasoning" collapsedChildren={active&&waiting?<WaitingSplash/>:undefined}>
        <ReasoningMarkdown streaming={active && last.finishedAt === undefined} content={group.segments.map(segment=>reasoning.slice(segment.start,segment.end)).join('\n\n')} />
      </Disclosure>)
    }
    while(textIndex < texts.length) appendText(texts[textIndex++])
    const receipt=toolReceipts[position]
    if(!receipt)continue
    if(receipt.kind==='steer'){
      activityRows.push(<LegacySteerBubble key={receipt.id} receipt={receipt} threadId={threadId} projectId={projectId} />)
      continue
    }
    activityRows.push(receipt.kind==='mutation'?<LiveMutationReceipt key={receipt.id} runId={id} receipt={receipt}/>:<Disclosure key={receipt.id} title={receipt.kind==='terminal'?receipt.command:undefined} rejected={receipt.kind==='denied'} kind={receipt.kind==='discovery'?'discovery':receipt.kind==='compaction'?'compaction':undefined}
      label={receipt.kind==='read'?receipt.label+' · Lines '+receipt.startLine+'-'+receipt.endLine:receipt.kind==='compaction'?<>{receipt.label+' · '}<CompactionTokenChange beforeTokens={receipt.beforeTokens} afterTokens={receipt.afterTokens} /></>:receipt.label}>
      {receipt.kind==='error'||receipt.kind==='denied'?<div className={styles.result}><p>{receipt.message}</p></div>:<ChatToolResult result={receipt} threadId={threadId}/>}
      {receipt.limited&&<div className={styles.result}><p>Limited result</p></div>}
    </Disclosure>)
  }
  return <div className={styles.workBody} data-worked-steps>
    {activityRows}
    {compacting && <p className={styles.waiting} role="status" aria-label="Compacting context" data-compacting-context>Compacting context…</p>}
    {waiting && !currentReasoning && <WaitingSplash />}
  </div>
}

function SavedActivitySteps({ props }: { props: LiveActivityProps }) {
  const [detail, setDetail] = useState<import('../../shared/chatHistory').SavedChatActivity>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let current = true
    setError(false)
    const thread = props.threadId
    if (!thread || !window.tidecodeChatHistory?.readActivity) { setError(true); return }
    void window.tidecodeChatHistory.readActivity(thread,props.id).then(result => {
      if (!current) return
      if (result.ok) setDetail(result.value)
      else setError(true)
    }, () => { if (current) setError(true) })
    return () => { current = false }
  }, [props.threadId, props.id, retry])
  if (error) return <div className={styles.result}><button type="button" className={styles.trigger} onClick={()=>setRetry(value=>value+1)}>Retry loading saved activity</button></div>
  if (!detail) return <div className={styles.result} aria-busy="true" />
  return <LiveActivitySteps {...props} {...detail} waiting={false} thinking={false} compacting={false}/>
}

export const LiveChatActivity = memo(function LiveChatActivity(props: LiveActivityProps) {
  const {threadId,projectId,activityDeferred,reasoning,running,hasText,startedAt,reasoningStartedAt,finishedAt,toolReceipts=[],activityPhase,pendingApproval,textSegments,text}=props
  const phase = activityPhase ?? (hasText ? 'text' : reasoning.trim() ? 'reasoning' : 'waiting')
  const waiting = running && phase === 'waiting' && !pendingApproval
  const thinking = running && phase === 'reasoning'
  const compacting = running && phase === 'compacting' && !pendingApproval
  const hasIntermediate = textSegments?.some(segment => segment.intermediate && text.slice(segment.start,segment.end).trim()) ?? false
  const hasVisibleReceipts=toolReceipts.some(receipt=>isVisibleActivityReceipt(receipt,props))
  if (!activityDeferred && !hasVisibleReceipts && !reasoning.trim() && !waiting && !compacting && !hasIntermediate) return null
  const steps = activityDeferred ? <SavedActivitySteps props={props}/> : <LiveActivitySteps {...props} waiting={waiting} thinking={thinking} compacting={compacting} />
  const grouped = !running && finishedAt !== undefined && (activityDeferred || hasVisibleReceipts || reasoningStartedAt !== undefined || hasIntermediate)
  const steers = grouped ? toolReceipts.filter((receipt):receipt is Extract<WorkspaceToolReceipt,{kind:'steer'}>=>receipt.kind==='steer') : []
  return <div className={styles.activity} aria-label="Agent activity">
    {grouped ? <Disclosure label={'Worked for ' + formatWorkDuration(finishedAt - startedAt)} kind="work"
      collapsedChildren={steers.length>0?<div className={styles.collapsedSteers}>{steers.map(receipt=><LegacySteerBubble key={receipt.id} receipt={receipt} threadId={threadId} projectId={projectId} />)}</div>:undefined}>{steps}</Disclosure> : steps}
  </div>
})

export const mockTimeline = { thinking: 440, exploring: 1150, streaming: 1930, finished: 3800 }

export function useMockClock(until: number) {
  const [clock, setClock] = useState(Date.now)
  useLayoutEffect(() => {
    const tick = () => setClock(Math.min(Date.now(), until))
    // Resume background mock activity before showing the selected tab.
    tick()
    if (Date.now() >= until) return
    const timer = window.setInterval(tick, 65)
    const end = window.setTimeout(() => {
      window.clearInterval(timer)
      tick()
    }, Math.max(0, until - Date.now()))
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(end)
    }
  }, [until])
  return Math.min(clock, until)
}

export function ChatActivity({ activity, activityId, elapsed, mode, decision, workDuration }: {
  activity: MockActivity
  activityId: string
  elapsed: number
  mode: ApprovalMode
  decision?: ApprovalDecision
  workDuration?: number
}) {
  const openDiff = useContext(ChatDiffTabHost)
  if (elapsed < mockTimeline.thinking) return <div className={styles.activity}>
    <div className={styles.workBody}>
      <WaitingSplash />
    </div>
  </div>
  const thinking = elapsed < mockTimeline.exploring
  const exploring = !thinking && elapsed < mockTimeline.streaming
  const visibleChanges = elapsed >= mockTimeline.streaming
    ? activity.changes.filter(tool => decision || !requiresMockApproval(tool.result, mode))
    : []
  const waitingForApproval = elapsed >= mockTimeline.streaming && !decision &&
    activity.changes.some(tool => requiresMockApproval(tool.result, mode))
  const changes = visibleChanges.map(tool => ({
    ...tool,
    rejected: decision === 'denied' && requiresMockApproval(tool.result, mode),
  }))
  const work = <div className={styles.workBody} data-worked-steps>
    <Disclosure label={thinking ? 'Thinking' : 'Thought for 0.7s'} active={thinking}>
      <ReasoningMarkdown content={activity.summary} />
    </Disclosure>
    {!thinking && <>
      {exploring && <p className={styles.waiting} role="status">Exploring</p>}
      <div className={styles.toolRows}>
        {activity.explore.map(tool => {
          const label = 'label' in tool ? tool.label : 'Listed ' + tool.result.path
          const title = tool.result.kind === 'read'
            ? `${label} · Lines ${tool.result.startLine}–${tool.result.endLine}`
            : label
          return <Disclosure key={label} label={title}><ChatToolResult result={tool.result} /></Disclosure>
        })}
        {changes.map(tool => {
          const { result, rejected } = tool
          const label = !rejected && result.kind === 'diff' && result.file.status === 'modified'
            ? 'Edited ' + result.file.filename.split('/').at(-1)
            : tool.label
          if (!rejected && result.kind === 'diff' && openDiff) {
            const action = result.file.status === 'added' ? 'Created' : 'Edited'
            const filename = result.file.filename.split('/').at(-1)
            return <div key={tool.label} data-activity-kind="change">
              <button type="button" className={styles.trigger} data-chat-diff-action
                onClick={() => openDiff(activityId + ':' + tool.label, result.file)}>
                <span className={styles.toolName}>{action} {filename}</span>
                <span className={styles.addedCount}>+{result.addedLines}</span>
                <span className={styles.removedCount}>−{result.removedLines}</span>
              </button>
            </div>
          }
          if (!rejected && result.kind === 'delete') {
            const title = 'Deleted ' + result.path
            if (!result.folder && result.file.kind === 'text' && openDiff) {
              const file = result.file
              return <div key={tool.label} data-activity-kind="change">
                <button type="button" className={styles.trigger} data-chat-diff-action
                  onClick={() => openDiff(activityId + ':' + tool.label, deletedFileDiff(file))}>
                  <span className={styles.toolName}>{title}</span>
                  <span className={styles.removedCount}>−{file.removedLines}</span>
                </button>
              </div>
            }
            if (!result.folder) return <div key={tool.label} data-activity-kind="change">{title}</div>
            const count = result.entries.length
            return <Disclosure key={tool.label} label={title + ' · ' + count + (count === 1 ? ' file' : ' files')} kind="change">
              <ChatToolResult result={result} completed onOpenDeletedFile={openDiff
                ? file => openDiff(activityId + ':' + tool.label + ':' + file.path, deletedFileDiff(file))
                : undefined} />
            </Disclosure>
          }
          return <Disclosure key={tool.label} label={label} rejected={rejected} kind="change">
            <ChatToolResult result={result} rejected={rejected} completed={!rejected} />
          </Disclosure>
        })}
      </div>
    </>}
    {waitingForApproval && <p className={styles.waiting} role="status" data-awaiting-approval>Waiting for approval</p>}
  </div>
  return <div className={styles.activity} aria-label="Mock agent activity">
    {workDuration === undefined ? work :
      <Disclosure label={'Worked for ' + formatWorkDuration(workDuration)} kind="work">{work}</Disclosure>}
  </div>
}

function formatWorkDuration(milliseconds: number) {
  const seconds = Math.max(0.01, milliseconds / 1000)
  if (seconds < 60) return seconds.toFixed(2) + 's'
  const rounded = Math.round(seconds)
  return Math.floor(rounded / 60) + 'm ' + (rounded % 60) + 's'
}
