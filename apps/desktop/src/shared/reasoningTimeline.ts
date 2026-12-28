import type { AiRunEvent } from './ai'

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
      (event.type === 'working' || event.type === 'tool' || event.type === 'completed' || event.type === 'cancelled' ||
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
      (event.type === 'working' || event.type === 'tool' || event.type === 'approval' ||
       (event.type === 'reasoning' && event.delta.trim())))
    return [...segments.slice(0, -1), { ...last, intermediate: true }]
  return segments
}

export function finalAssistantText(text: string, segments?: AssistantTextSegment[]) {
  const last = segments?.at(-1)
  return last ? (last.intermediate ? '' : text.slice(last.start, last.end)) : text
}
