import { useEffect, useMemo, useRef, useState } from 'react'
import type { AiTextMessage } from '../shared/ai'
import type { ChatMessage } from '../components/chat/ChatMessages'
import { chatContextMessages, quickConversationEstimate, type ContextEstimate } from '../shared/chatContext'
import { createContextSystemText } from '../shared/contextSystem'
import type { CodeModeExample } from '../shared/codeModePrompt'

type Job = { key: string; messages: AiTextMessage[]; systemText: string }
const empty: readonly ChatMessage[] = []
const systemCacheKey = 'tidecode.context-system-token-count'
function readKnownSystem() {
  try {
    const cached = JSON.parse(localStorage.getItem(systemCacheKey) ?? 'null')
    if (typeof cached?.source === 'string' && Number.isSafeInteger(cached.count) && cached.count > 0) return cached as {source:string;count:number}
  } catch { /* An unavailable cache must not disable local estimates. */ }
}
let knownSystem = readKnownSystem()
function rememberKnownSystem(source: string,count: number) {
  if (!Number.isSafeInteger(count) || count <= 0 || (knownSystem?.source === source && knownSystem.count === count)) return
  knownSystem = {source,count}
  try { localStorage.setItem(systemCacheKey, JSON.stringify(knownSystem)) } catch { /* local-only cache */ }
}

export function useContextEstimate(conversationId: string | undefined, model: string, messages: readonly ChatMessage[] = empty, rawModel = model, example?: CodeModeExample,terminalEnabled=false): ContextEstimate {
  const systemText = useMemo(() => createContextSystemText(example,terminalEnabled), [example,terminalEnabled])
  const customSystemTokens = useMemo(() => new TextEncoder().encode(systemText).length, [systemText])
  const latest = messages.at(-1)
  const measured = latest?.live?.status === 'running' || latest?.live?.model === rawModel ? latest?.live?.contextEstimate : undefined
  const custom = !!rawModel && model !== rawModel
  const key = `${conversationId ?? ''}:${model}:${latest?.live?.id ?? messages.length}`
  // A provider measurement is authoritative; avoid rebuilding and retaining
  // the fallback history while it is available.
  const context = useMemo(() => measured ? [] : chatContextMessages(messages), [measured, messages])
  const desired = useRef<Job | undefined>(undefined)
  const schedule = useRef<(() => void) | undefined>(undefined)
  const [estimated, setEstimated] = useState<{ key: string; used: number; system: number; source:string }>()
  const enabled = Boolean(model)

  // One on-demand local worker; keep it warm only during active estimation.
  useEffect(() => {
    if (!enabled) return
    let worker: Worker | undefined
    let sent: Job | undefined, busy = false, timer: number | undefined, idle: number | undefined, lastSent = 0
    const release = () => {
      window.clearTimeout(idle)
      worker?.terminate(); worker = undefined
      if (!desired.current) sent = undefined
    }
    function ensureWorker() {
      if (worker) return worker
      worker = new Worker(new URL('../shared/contextTokenizer.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<{ key: string; used: number; system: number }>) => {
        busy = false
        if (sent?.key === event.data.key) {
          rememberKnownSystem(sent.systemText,event.data.system)
          if (desired.current?.key === event.data.key && desired.current.systemText === sent.systemText) setEstimated({...event.data,source:sent.systemText})
        }
        queue()
        idle = window.setTimeout(release, 5000)
      }
      worker.onerror = () => { busy = false; release() }
      return worker
    }
    function flush() {
      timer = undefined
      const job = desired.current
      if (busy || !job || sent === job) return
      if (sent?.key === job.key && sent.systemText === job.systemText && sent.messages.length === job.messages.length && sent.messages.every((item, index) => item.role === job.messages[index].role && item.content === job.messages[index].content)) { sent = job; return }
      window.clearTimeout(idle)
      busy = true
      sent = job
      lastSent = performance.now()
      ensureWorker().postMessage(job)
    }
    function queue() {
      if (busy || timer !== undefined || !desired.current || desired.current === sent) return
      const delay = sent?.key === desired.current.key ? Math.max(0, 120 - (performance.now() - lastSent)) : 0
      timer = window.setTimeout(flush, delay)
    }
    schedule.current = queue
    queue()
    return () => { schedule.current = undefined; if (timer !== undefined) window.clearTimeout(timer); release() }
  }, [enabled])

  // Custom models intentionally use UTF-8 bytes. The allocation-free immediate
  // counter is already exact for that estimate, so no tokenizer worker is needed.
  const cachedSystem = custom ? customSystemTokens : knownSystem?.source === systemText ? knownSystem.count : undefined
  useEffect(() => {
    desired.current = enabled && !custom && measured === undefined && (context.length > 0 || cachedSystem === undefined) ? { key, messages: context, systemText } : undefined
    schedule.current?.()
  }, [enabled, key, context, measured, custom, cachedSystem, systemText])

  const local = estimated?.key === key && estimated.source === systemText ? estimated : undefined
  const immediate = useMemo(() => enabled && !measured && !local ? quickConversationEstimate(context) : undefined,
    [enabled, measured, local, context])
  if (measured) return measured
  const conversationTokens = local?.used ?? immediate ?? (context.length === 0 ? 0 : undefined)
  const systemTokens = enabled ? local?.system ?? cachedSystem ?? customSystemTokens : 0
  return { usedTokens: conversationTokens === undefined ? undefined : conversationTokens + systemTokens, conversationTokens, systemTokens }
}
