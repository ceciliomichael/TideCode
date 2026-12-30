import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { smoothStream, streamText } from 'ai'
import { codeModeTools, ContextLimitError, type CodeModeStep } from '../../codeMode/loop.ts'
import type { AiRunEvent, AiRunRequest } from '../../../../src/shared/ai'
import type { CustomModel } from '../../../../src/shared/customProviders'
import { modelId, reasoningBody, validateBaseURL, type CustomProfile } from './configuration.ts'
import type { ProviderPreset } from '../../../../src/shared/customProviders.ts'
import { deepSeekBaseURL, deepSeekBody, parseDeepSeekModels, type DeepSeekModelMetadata } from '../deepseek/configuration.ts'

const authHeaders = (apiKey: string): Record<string, string> => apiKey ? { Authorization: 'Bearer ' + apiKey } : {}
const MAX_CATALOG_BYTES = 2 * 1024 * 1024

export async function discoverCustomModels(baseURL: string, apiKey: string, transport = fetch, signal?: AbortSignal, preset?:ProviderPreset):Promise<Array<Pick<CustomModel,'id'|'name'> & Partial<DeepSeekModelMetadata>>> {
  if(preset==='deepseek'&&(baseURL!==deepSeekBaseURL||!apiKey))throw new Error('Enter a valid DeepSeek API key.')
  const endpoint = validateBaseURL(baseURL) + '/models'
  try {
    const response = await transport(endpoint, { headers: authHeaders(apiKey), redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000) })
    if (!response.ok) throw new Error('Model discovery failed. Verify the URL and API key, or enter models manually.')
    if (!response.body) throw new Error('Model catalog response is empty.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let bytes = 0, json = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > MAX_CATALOG_BYTES) throw new Error('Model catalog is too large.')
        json += decoder.decode(chunk.value, { stream: true })
      }
    } finally { await reader.cancel().catch(() => undefined) }
    const body = JSON.parse(json + decoder.decode()) as { data?: unknown[] }
    if (!Array.isArray(body.data)) throw new Error('Invalid model catalog.')
    if(preset==='deepseek')return parseDeepSeekModels(body.data)
    const models = new Map<string, { id: string; name: string }>()
    for (const item of body.data.slice(0, 1000)) {
      if (!item || typeof item !== 'object' || !('id' in item)) continue
      try {
        const id = modelId(item.id)
        const label = 'display_name' in item && typeof item.display_name === 'string' ? item.display_name.trim().slice(0, 200) : id
        if (!models.has(id)) models.set(id, { id, name: label || id })
      } catch { /* Skip unsupported records rather than trusting arbitrary IDs. */ }
    }
    if (!models.size) throw new Error('No available models.')
    return [...models.values()]
  } catch {
    throw new Error(preset==='deepseek'?'Could not connect to DeepSeek. Verify the API key and try again.':'Could not discover models. Check your endpoint and API key, or use manual model IDs.')
  }
}

export async function streamCustomChat(profile: CustomProfile, model: CustomModel, request: AiRunRequest, signal: AbortSignal, emit: (event: AiRunEvent) => void, transport = fetch, step?: CodeModeStep) {
  let budgetError: ContextLimitError | undefined
  let providerStatus:number|undefined
  const baseURL = validateBaseURL(profile.baseURL)
  const deepSeek=profile.preset==='deepseek'
  if(deepSeek&&(baseURL!==deepSeekBaseURL||!profile.apiKey))throw new Error('Connect DeepSeek with an API key first.')
  if(deepSeek&&step?.imageCount&&!model.supportsImage)throw new Error('This DeepSeek model does not accept images. Select DeepSeek Flash for image input.')
  const mapping = deepSeek?undefined:reasoningBody(model.reasoning, request.effort)
  const provider = createOpenAICompatible({
    name: 'tidecode-custom', baseURL, ...(profile.apiKey ? { apiKey: profile.apiKey } : {}),
    includeUsage: deepSeek,
    ...(deepSeek?{supportsMultiPartToolContent:true}:{}),
    transformRequestBody: body => {
      if(deepSeek)return deepSeekBody(body,model,request.effort)
      if (!mapping) return body
      const result = { ...body }
      let parent: Record<string, unknown> = result
      for (const segment of mapping.segments.slice(0, -1)) {
        const existing = parent[segment]
        if (existing !== undefined && (!existing || typeof existing !== 'object' || Array.isArray(existing))) throw new Error('Reasoning mapping conflicts with the request.')
        const nested = { ...(existing as Record<string, unknown> | undefined) }
        parent[segment] = nested
        parent = nested
      }
      const leaf = mapping.segments.at(-1)!
      if (Object.hasOwn(parent, leaf) && parent[leaf] !== undefined) throw new Error('Reasoning mapping conflicts with the request.')
      parent[leaf] = mapping.value
      return result
    },
    fetch: async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (url.href !== baseURL + '/chat/completions' || init?.method !== 'POST') throw new Error('Unsupported custom provider request.')
      const headers = new Headers(init.headers)
      // Never forward any ChatGPT credential or ambient API key.
      if (profile.apiKey) headers.set('Authorization', 'Bearer ' + profile.apiKey)
      else headers.delete('Authorization')
      let body = init.body
      if (step) {
        if (typeof body !== 'string') throw new Error('Invalid provider request.')
        try { body = await step.admit(body) } catch (error) { if (error instanceof ContextLimitError) budgetError = error; throw error }
      }
      const response=await transport(url, { ...init, body, headers, redirect: 'error' })
      if(deepSeek&&!response.ok)providerStatus=response.status
      return response
    },
  })
  // DeepSeek supports very large generations. Keep the existing stall
  // protection without a fixed wall-clock deadline for a healthy stream.
  const idleController=deepSeek?new AbortController():undefined
  let idleTimer:ReturnType<typeof setTimeout>|undefined
  const resetIdle=()=>{
    if(!idleController)return
    clearTimeout(idleTimer)
    idleTimer=setTimeout(()=>idleController.abort(new Error('DeepSeek stream timed out.')),180_000)
    idleTimer.unref()
  }
  resetIdle()
  try {
    const response = streamText({
      model: provider.chatModel(request.model), messages: step?.messages ?? request.messages, maxRetries: 0,
      ...(step ? { tools: codeModeTools } : {}),
      ...(request.system ? { system: request.system } : {}),
      ...(request.task ? { maxOutputTokens: request.taskOutputTokens??1024 } : {}),
      abortSignal: AbortSignal.any([signal,idleController?.signal??AbortSignal.timeout(180_000)]),
      ...(request.task || step || deepSeek ? { onError: () => undefined } : {}), ...(!request.task ? { experimental_transform: smoothStream({ delayInMs: 16, chunking: 'word' }) } : {}),
    })
    let finished = false, toolStreaming = false
    for await (const part of response.fullStream) {
      resetIdle()
      signal.throwIfAborted()
      if (part.type === 'text-delta') { toolStreaming = false; emit({ id: request.id, type: 'text', delta: part.text }) }
      else if (part.type === 'reasoning-start') { toolStreaming = false; emit({ id: request.id, type: 'reasoning', delta: '' }) }
      else if (part.type === 'reasoning-delta' && part.text) { toolStreaming = false; emit({ id: request.id, type: 'reasoning', delta: part.text }) }
      else if (step && (part.type === 'tool-input-start' || part.type === 'tool-input-delta' || part.type === 'tool-call')) {
        if (!toolStreaming) { toolStreaming = true; emit({ id: request.id, type: 'working' }) }
      }
      else if (part.type === 'error') throw new Error('Custom provider request failed.')
      else if (part.type === 'finish') {
        if (part.finishReason === 'error' || (request.task && part.finishReason !== 'stop')) throw new Error('Custom provider response did not complete.')
        finished = true
      }
    }
    signal.throwIfAborted()
    if (!finished) throw new Error('Custom provider stream ended before completion.')
    if (step) step.complete({ messages: await response.responseMessages, calls: await response.toolCalls, finishReason: await response.finishReason })
    const usage = await response.totalUsage
    if (usage.inputTokens !== undefined && usage.outputTokens !== undefined) return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
  } catch {
    if (signal.aborted) throw signal.reason
    if (budgetError) throw budgetError
    if(idleController?.signal.aborted)throw new Error('DeepSeek stopped responding. Retry or choose another model.')
    if(deepSeek&&providerStatus){
      if(providerStatus===401||providerStatus===403)throw new Error('DeepSeek rejected the API key or access. Check the connection.')
      if(providerStatus===402)throw new Error('DeepSeek API balance is insufficient. Top up your account or choose another provider.')
      if(providerStatus===429)throw new Error('DeepSeek rate limit reached. Try again shortly.')
      if(providerStatus>=500)throw new Error('DeepSeek is temporarily unavailable. Try again shortly.')
      if(providerStatus===400)throw new Error('DeepSeek rejected the request. Check the selected model, context and supported inputs.')
    }
    if (step?.imageCount) throw new Error('Custom provider could not process the image tool result. Check that the selected model and endpoint support image input.')
    // Provider errors may contain full request bodies, URLs and secrets.
    throw new Error(deepSeek?'DeepSeek request failed. Check your API key, balance, model and reasoning settings.':'Custom provider request failed. Check the model, connection and reasoning settings.')
  } finally { clearTimeout(idleTimer) }
}
