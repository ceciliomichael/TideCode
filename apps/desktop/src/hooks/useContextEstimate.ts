import { useEffect, useMemo, useRef, useState } from 'react'
import type { AiTextMessage } from '../shared/ai'
import type { ChatMessage } from '../components/chat/ChatMessages'
import { chatContextMessages, type ContextEstimate } from '../shared/chatContext'

type Job = { key: string; messages: AiTextMessage[]; custom: boolean }
const empty: readonly ChatMessage[] = []

export function useContextEstimate(conversationId: string | undefined, model: string, messages: readonly ChatMessage[] = empty, rawModel = model): ContextEstimate {
  const latest = messages.at(-1)
  const measured = latest?.live?.status === 'running' || latest?.live?.model === rawModel ? latest?.live?.contextEstimate : undefined
  const custom = !!rawModel && model !== rawModel
  const key = `${conversationId ?? ''}:${model}:${latest?.live?.id ?? messages.length}`
  const context = useMemo(() => chatContextMessages(messages), [messages])
  const desired = useRef<Job | undefined>(undefined)
  const schedule = useRef<(() => void) | undefined>(undefined)
  const [estimated, setEstimated] = useState<{ key: string; used: number; system: number }>()
  const enabled = Boolean(model)

  // One lazy, session-local worker; no network calls, and at most one job in flight.
  useEffect(() => {
    if (!enabled) return
    const worker = new Worker(new URL('../shared/contextTokenizer.worker.ts', import.meta.url), { type: 'module' })
    let sent: Job | undefined, busy = false, timer: number | undefined, lastSent = 0
    function flush() {
      timer = undefined
      const job = desired.current
      if (busy || !job || sent === job) return
      if (sent?.key === job.key && sent.messages.length === job.messages.length && sent.messages.every((item, index) => item.role === job.messages[index].role && item.content === job.messages[index].content)) { sent = job; return }
      busy = true
      sent = job
      lastSent = performance.now()
      worker.postMessage(job)
    }
    function queue() {
      if (busy || timer !== undefined || !desired.current || desired.current === sent) return
      const delay = sent?.key === desired.current.key ? Math.max(0, 120 - (performance.now() - lastSent)) : 0
      timer = window.setTimeout(flush, delay)
    }
    schedule.current = queue
    worker.onmessage = (event: MessageEvent<{ key: string; used: number; system: number }>) => {
      busy = false
      if (desired.current?.key === event.data.key) setEstimated(event.data)
      queue()
    }
    worker.onerror = () => { busy = false; schedule.current = undefined; worker.terminate() }
    queue()
    return () => { schedule.current = undefined; if (timer !== undefined) window.clearTimeout(timer); worker.terminate() }
  }, [enabled])

  useEffect(() => {
    desired.current = enabled && measured === undefined ? { key, messages: context, custom } : undefined
    schedule.current?.()
  }, [enabled, key, context, measured, custom])

  if (measured) return measured
  const local = estimated?.key === key ? estimated : undefined
  const conversationTokens = local?.used ?? (context.length === 0 ? 0 : undefined)
  const systemTokens = local?.system ?? 0
  return { usedTokens: conversationTokens === undefined ? undefined : conversationTokens + systemTokens, conversationTokens, systemTokens }
}
