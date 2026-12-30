import type { AiRunEvent, WorkspaceToolReceipt } from './ai'

/** Offsets into the existing saved reasoning text: keep the chronology without
 * duplicating streamed text or guessing provider summary-part boundaries. */
export interface ReasoningSegment {
  start: number
  end: number
  receiptIndex: number
  startedAt: number
  finishedAt?: number
}

export function advanceReasoning(segments: ReasoningSegment[], event: AiRunEvent,
  textLength: number, receiptCount: number, now: number): ReasoningSegment[] {
  const last = segments.at(-1)
  if (event.type === 'reasoning') {
    if (last && last.finishedAt === undefined) {
      if (!event.delta.length) return segments
      return [...segments.slice(0,-1), { ...last, end: textLength + event.delta.length }]
    }
    return [...segments, { start: textLength, end: textLength + event.delta.length, receiptIndex: receiptCount, startedAt: now }]
  }
  if (last && last.finishedAt === undefined &&
      (event.type === 'working' || event.type === 'compacting' || event.type === 'tool' || event.type === 'completed' || event.type === 'cancelled' ||
       event.type === 'error' || (event.type === 'text' && event.delta.trim()))) {
    return [...segments.slice(0,-1), { ...last, finishedAt: Math.max(now,last.startedAt) }]
  }
  return segments
}

/** Text offsets and boundaries preserve visible progress without copying text. */
export interface AssistantTextSegment {
  start: number
  end: number
  receiptIndex: number
  reasoningIndex: number
  intermediate?: true
}

export function advanceAssistantText(segments: AssistantTextSegment[], event: AiRunEvent,
  textLength: number, receiptCount: number, reasoningCount: number): AssistantTextSegment[] {
  const last = segments.at(-1)
  if (event.type === 'text' && event.delta.length) {
    if (last && !last.intermediate)
      return [...segments.slice(0, -1), { ...last, end: textLength + event.delta.length }]
    return [...segments, { start: textLength, end: textLength + event.delta.length, receiptIndex: receiptCount, reasoningIndex: reasoningCount }]
  }
  if (last && !last.intermediate &&
      (event.type === 'working' || event.type === 'compacting' || event.type === 'tool' || event.type === 'approval' ||
       (event.type === 'reasoning' && event.delta.trim())))
    return [...segments.slice(0, -1), { ...last, intermediate: true }]
  return segments
}

export function finalAssistantText(text: string, segments?: AssistantTextSegment[]) {
  const last = segments?.at(-1)
  return last ? (last.intermediate ? '' : text.slice(last.start, last.end)) : text
}

/** Merge adjacent visible reasoning spans, never across visible text or tools.
 * Keep original indices so intermediate text remains correctly ordered. */
export function groupReasoningForDisplay(segments: readonly ReasoningSegment[], reasoning: string,
  intermediate: readonly AssistantTextSegment[], receiptCount: number) {
  const bound = (index: number) => Math.max(0,Math.min(receiptCount,index))
  const groups = new Map<number, {firstIndex:number;lastIndex:number;segments:ReasoningSegment[]}[]>()
  segments.forEach((segment,index)=>{
    if(!reasoning.slice(segment.start,segment.end).trim())return
    const slot=bound(segment.receiptIndex)
    const list=groups.get(slot)??[]
    const previous=list.at(-1)
    const separated=previous&&intermediate.some(text=>bound(text.receiptIndex)===slot&&text.reasoningIndex>previous.lastIndex&&text.reasoningIndex<=index)
    if(previous&&!separated){
      previous.lastIndex=index
      previous.segments.push(segment)
    }else list.push({firstIndex:index,lastIndex:index,segments:[segment]})
    groups.set(slot,list)
  })
  return groups
}

/** Discovery stays in authoritative history but does not occupy a visible
 * timeline slot. Remap only presentation offsets, preserving text and reasoning
 * indices/timestamps so neighboring spans merge across hidden calls. */
interface ActivityVisibility { showDiscovery?: boolean; showFailedCalls?: boolean }
export function isVisibleActivityReceipt(receipt:WorkspaceToolReceipt,visibility:ActivityVisibility={}):boolean {
  if(receipt.kind==='discovery')return !!visibility.showDiscovery
  if(receipt.kind==='error'){
    const discovery=receipt.internalDiscovery||receipt.label==='List failed'||receipt.label==='Describe failed'
    if(discovery)return !!visibility.showDiscovery&&!!visibility.showFailedCalls
    if(receipt.label==='Terminal failed')return true
    return !!visibility.showFailedCalls
  }
  return true
}
export function projectVisibleActivity(receipts:readonly WorkspaceToolReceipt[],reasoning:readonly ReasoningSegment[],text:readonly AssistantTextSegment[],visibility:ActivityVisibility={}){
  if(receipts.every(receipt=>isVisibleActivityReceipt(receipt,visibility)))return {receipts,reasoning,text}
  const visible:WorkspaceToolReceipt[]=[]
  const offsets=[0]
  for(const receipt of receipts){
    if(isVisibleActivityReceipt(receipt,visibility))visible.push(receipt)
    offsets.push(visible.length)
  }
  const slot=(index:number)=>offsets[Math.max(0,Math.min(receipts.length,index))]
  return {receipts:visible,reasoning:reasoning.map(segment=>slot(segment.receiptIndex)===segment.receiptIndex?segment:{...segment,receiptIndex:slot(segment.receiptIndex)}),text:text.map(segment=>slot(segment.receiptIndex)===segment.receiptIndex?segment:{...segment,receiptIndex:slot(segment.receiptIndex)})}
}
