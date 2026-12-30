import { providerContextError } from '../contextError.ts'
import { createOpenAI } from '@ai-sdk/openai'
import { smoothStream, streamText } from 'ai'
import { createProviderStreamIdle } from '../streamIdle.ts'
import { codeModeTools, ContextLimitError, type CodeModeStep } from '../../codeMode/loop.ts'
import type { AiRunRequest, AiRunEvent, ServiceTier } from '../../../../src/shared/ai'

// ChatGPT plan usage accepts a narrower subset of Responses than the Platform API.
// Enforce the documented route and request shape after SDK serialization.
export function normalizeRequest(body: string, task = false, codeMode = false, serviceTier: ServiceTier = 'standard') {
  const parsed = JSON.parse(body) as Record<string, unknown>
  if (typeof parsed.model !== 'string' || !Array.isArray(parsed.input)) throw new Error('Invalid Responses request.')
  if (task) {
    // The SDK may supply default reasoning summary metadata. The Git task only
    // needs the final text and has no continuation history to store.
    if (parsed.reasoning && typeof parsed.reasoning === 'object' && !Array.isArray(parsed.reasoning)) {
      const reasoning = { ...parsed.reasoning } as Record<string, unknown>
      delete reasoning.summary
      parsed.reasoning = reasoning
    }
    delete parsed.include
  }
  const allowed = ['model', 'input', 'instructions', 'reasoning', 'include', ...(codeMode ? ['tools', 'tool_choice'] : [])]
  return JSON.stringify({ ...Object.fromEntries(Object.entries(parsed).filter(([key]) => allowed.includes(key))), ...(serviceTier === 'fast' && !task ? { service_tier: 'fast' } : {}), store: false, stream: true })
}
// Smooth provider bursts without imposing a fixed character-by-character speed.
function presentationChunk(buffer: string): string | null {
  if (!buffer) return null
  // Larger queued chunks drain faster; short deltas remain intact.
  let end = Math.min(buffer.length, Math.max(16, Math.ceil(buffer.length / 12)))
  if (end < buffer.length && /[\uD800-\uDBFF]/.test(buffer[end - 1])) end++
  return buffer.slice(0, end)
}

export async function streamChat(token: string, request: AiRunRequest, signal: AbortSignal, emit: (event: AiRunEvent) => void, transport = fetch, step?: CodeModeStep) {
  let budgetError: ContextLimitError | undefined
  let tierError: Error | undefined
  const fast = request.serviceTier === 'fast' && !request.task
  const provider = createOpenAI({ apiKey: token, baseURL: 'https://api.openai.com/v1', fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.href !== 'https://api.openai.com/v1/responses' || init?.method !== 'POST' || typeof init.body !== 'string') throw new Error('Unsupported ChatGPT plan request.')
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    headers.delete('openai-organization'); headers.delete('openai-project')
    let body = normalizeRequest(init.body, request.task, !!step, request.serviceTier)
    try { if (step) body = await step.admit(body) } catch (error) { if (error instanceof ContextLimitError) budgetError = error; throw error }
    const response = await transport(url, { ...init, body, headers, redirect: 'error' })
    if (fast && response.status === 400) {
      const failure = await response.clone().json().catch(() => null) as {error?: {code?:string;param?:string}} | null
      if (failure?.error?.param === 'service_tier' || failure?.error?.code === 'subscription_sharing_unsupported_capability')
        tierError = new Error('ChatGPT rejected Fast service tier for this account or model. Choose Standard.')
    }
    return response
  } })
  const idle = createProviderStreamIdle(signal)
  try {
    const result = streamText({ model: provider.responses(request.model), messages: step?.messages ?? request.messages, ...(step ? { tools: codeModeTools } : {}), ...(request.system ? { system: request.system } : {}),
      providerOptions: { openai: { store: false, ...(request.effort ? { reasoningEffort: request.effort, ...(request.effort !== 'none' && !request.task ? { reasoningSummary: 'auto' as const } : {}) } : {}) } },
      abortSignal: idle.signal, maxRetries: 0, includeRawChunks: true,
      ...(request.task || step || fast ? { onError: () => undefined } : {}), ...(!request.task ? { experimental_transform: smoothStream({ delayInMs: 16, chunking: presentationChunk }) } : {}) })
    let completed = false, toolStreaming = false
    const reasoningParts = new Set<string>()
    let reasoningTail = ''
    for await (const part of result.fullStream) {
      idle.touch()
      idle.signal.throwIfAborted()
      if (part.type === 'text-delta') { toolStreaming = false; emit({ id: request.id, type: 'text', delta: part.text }) }
      else if (part.type === 'reasoning-start') { toolStreaming = false; emit({ id: request.id, type: 'reasoning', delta: '' }) }
      else if (part.type === 'reasoning-delta' && part.text) {
        toolStreaming = false
        // OpenAI assigns each summary part its own SDK reasoning ID. Separate
        // parts as Markdown paragraphs, but preserve ordinary deltas verbatim.
        const newPart = !reasoningParts.has(part.id)
        const trailing = reasoningTail.match(/\n*$/)?.[0].length ?? 0
        const leading = part.text.match(/^\n*/)?.[0].length ?? 0
        const separator = newPart && reasoningParts.size > 0 ? '\n'.repeat(Math.max(0, 2 - trailing - leading)) : ''
        reasoningParts.add(part.id)
        const delta = separator + part.text
        reasoningTail = (reasoningTail + delta).slice(-2)
        emit({ id: request.id, type: 'reasoning', delta })
      }
      else if (step && (part.type === 'tool-input-start' || part.type === 'tool-input-delta' || part.type === 'tool-call')) {
        if (!toolStreaming) { toolStreaming = true; emit({ id: request.id, type: 'working' }) }
      }
      else if (part.type === 'raw') {
        const raw = part.rawValue as { type?: string; response?: {service_tier?:string;error?:{code?:string;param?:string}} } | null
        if (raw?.type === 'response.completed') {
          completed = true
          if (fast && raw.response?.service_tier !== 'fast' && raw.response?.service_tier !== 'priority')
            throw new Error(raw.response?.service_tier ? 'ChatGPT did not use Fast service tier. Choose Standard or retry.' : 'ChatGPT did not confirm Fast service tier. Choose Standard or retry.')
        }
        if (fast && raw?.type === 'response.failed' && (raw.response?.error?.param === 'service_tier' || raw.response?.error?.code === 'subscription_sharing_unsupported_capability'))
          throw new Error('ChatGPT rejected Fast service tier for this account or model. Choose Standard.')
        if (raw?.type === 'response.failed') {
          const contextError=providerContextError(raw.response?.error)
          if(contextError)throw contextError
        }
        if (raw?.type === 'response.failed' || raw?.type === 'response.incomplete') throw new Error('ChatGPT response did not complete.')
      } else if (part.type === 'error') throw budgetError ?? tierError ?? providerContextError(part.error) ?? new Error(step?.imageCount ? 'ChatGPT could not process the image tool result. Check that the selected model supports image input.' : 'ChatGPT request failed. Check your connection and plan usage.')
    }
    idle.signal.throwIfAborted()
    if (!completed) throw new Error('ChatGPT stream ended before completion.')
    if (step) step.complete({ messages: await result.responseMessages, calls: await result.toolCalls, finishReason: await result.finishReason })
    const usage = await result.totalUsage
    if (usage.inputTokens !== undefined && usage.outputTokens !== undefined) return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (idle.timedOut) throw new Error('ChatGPT stopped responding for 3 minutes. Retry or choose another model.')
    throw error
  } finally { idle.close() }
}
