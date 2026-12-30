import { useMemo } from 'react'
import type { ChatMessage } from '../components/chat/ChatMessages'
import { chatContextMessages, quickConversationEstimate, estimateDisplayTokens, type ContextEstimate } from '../shared/chatContext'
import { createContextSystemText } from '../shared/contextSystem'
import type { CodeModeExample } from '../shared/codeModePrompt'

const empty: readonly ChatMessage[] = []

export function useContextEstimate(conversationId: string | undefined, model: string, messages: readonly ChatMessage[] = empty, rawModel = model, example?: CodeModeExample,terminalEnabled=false): ContextEstimate {
  const systemTokens = useMemo(() => estimateDisplayTokens(createContextSystemText(example,terminalEnabled)), [example,terminalEnabled])
  const latest = messages.at(-1)
  const matchingRun = latest?.live?.status === 'running' || latest?.live?.model === rawModel
  const measured = matchingRun ? latest?.live?.contextEstimate : undefined
  const estimatedHistory = useMemo(() => measured ? 0 : quickConversationEstimate(chatContextMessages(messages)), [measured,messages,conversationId])
  if (!model) return {systemTokens:0}
  if (measured) {
    // Previously saved custom-provider estimates counted UTF-8 bytes. Convert
    // that historical approximation for display only; new estimates use characters.
    const legacyCustom = model !== rawModel && !measured.characterEstimate
    const system = legacyCustom ? Math.ceil(measured.systemTokens / 4) : measured.systemTokens
    const history = legacyCustom ? Math.ceil(measured.conversationTokens / 4) : measured.conversationTokens
    const lastInputTokens = latest?.live?.status==='completed' ? latest.live.usage?.inputTokens : undefined
    return { ...measured, systemTokens:system, conversationTokens:history, usedTokens:system+history, ...(lastInputTokens!==undefined?{lastInputTokens}:{}) }
  }
  return {usedTokens:systemTokens+estimatedHistory,conversationTokens:estimatedHistory,systemTokens}
}
