import type { ChatMessage } from '../components/chat/ChatMessages'
import type { AiRunEvent } from './ai'
import { advanceAssistantText, advanceReasoning } from './reasoningTimeline'

export type ChatStreamDelta = Extract<AiRunEvent, { type: 'text' | 'reasoning' }> & { at: number }

/** Fold exact deltas in order, preserving whitespace, boundary times and
 * offsets. Only publish one new message/live object for a visual batch. */
export function appendChatStreamDeltas(message: ChatMessage, events: readonly ChatStreamDelta[]): ChatMessage {
  const live = message.live
  if (!live || !events.length) return message
  let text = message.text
  let reasoning = live.reasoning
  let reasoningSegments = live.reasoningSegments ?? []
  let textSegments = live.textSegments ?? []
  let firstTextAt = live.firstTextAt
  let reasoningStartedAt = live.reasoningStartedAt
  let activityPhase = live.activityPhase
  const receiptCount = live.toolReceipts?.length ?? 0
  for (const event of events) {
    textSegments = advanceAssistantText(textSegments, event, text.length, receiptCount, reasoningSegments.length)
    reasoningSegments = advanceReasoning(reasoningSegments, event, reasoning.length, receiptCount, event.at)
    if (event.type === 'text') {
      text += event.delta
      firstTextAt ??= event.at
      if (event.delta.trim()) activityPhase = 'text'
    } else {
      reasoning += event.delta
      reasoningStartedAt ??= event.at
      if (event.delta.trim()) activityPhase = 'reasoning'
    }
  }
  return { ...message, text, live: { ...live, reasoning, reasoningSegments, textSegments, firstTextAt, reasoningStartedAt, activityPhase } }
}