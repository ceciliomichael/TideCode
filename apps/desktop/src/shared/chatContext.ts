import { estimateTokens } from './tokenEstimate.ts'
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
  systemTokens?: number
  preflightTokens?: number
  contextWindowTokens?: number
  lastInputTokens?: number
}

export function quickConversationEstimate(messages: readonly AiTextMessage[]) {
  let tokens = messages.length ? 3 : 0
  for (const {content} of messages) tokens += 4 + estimateTokens(content)
  return tokens
}
