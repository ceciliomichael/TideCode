import type { AiTextMessage } from './ai'
import type { ChatMessage } from '../components/chat/ChatMessages'

// The request and local estimator share the same history eligibility rules.
export function chatRequestHistory(messages: readonly ChatMessage[]): AiTextMessage[] {
  return messages.filter(message => !message.demo && (message.role === 'user' || message.live?.status === 'completed') && message.text.trim())
    .map(message => ({ role: message.role, content: message.text }))
}

export function chatContextMessages(messages: readonly ChatMessage[]): AiTextMessage[] {
  const history = chatRequestHistory(messages)
  const latest = messages.at(-1)
  if (latest?.live?.status === 'running' && latest.text) history.push({ role: 'assistant', content: latest.text })
  return history
}

export interface ContextEstimate {
  usedTokens?: number
  conversationTokens?: number
  systemTokens: number
  contextWindowTokens?: number
}

/** Conservative immediate estimate without allocating another UTF-8 copy of
 * the conversation. The model-aware worker and provider framing supersede it. */
export function quickConversationEstimate(messages: readonly AiTextMessage[]) {
  let bytes = messages.length ? 3 : 0
  for (const {content} of messages) {
    bytes += 4
    for (let i = 0; i < content.length; i++) {
      const code = content.charCodeAt(i)
      if (code < 0x80) bytes++
      else if (code < 0x800) bytes += 2
      else if (code >= 0xd800 && code <= 0xdbff && content.charCodeAt(i+1) >= 0xdc00 && content.charCodeAt(i+1) <= 0xdfff) {
        bytes += 4; i++
      } else bytes += 3
    }
  }
  return bytes
}
