import { openaiModelCapabilities } from '@ai-sdk/openai'
import type { AiModel } from '../../../../src/shared/ai'
export function supportsFastTier(modelId: string): boolean {
  return openaiModelCapabilities(modelId)?.endpoints.responses?.capabilities.serviceTiers.priority === true
}

export function parseModels(input: unknown): Omit<AiModel, 'enabled'>[] {
  if (!input || typeof input !== 'object' || !Array.isArray((input as { models?: unknown }).models)) throw new Error('ChatGPT returned an unexpected model catalog.')
  const result: Omit<AiModel, 'enabled'>[] = []
  for (const item of (input as { models: unknown[] }).models) {
    if (!item || typeof item !== 'object') continue
    const model = item as Record<string, unknown>
    if (model.visibility !== 'list') continue
    if (typeof model.slug !== 'string' || !model.slug.trim() || model.slug.length > 200 || typeof model.display_name !== 'string' || !model.display_name.trim() || model.display_name.length > 200) throw new Error('ChatGPT returned an incomplete model listing.')
    if (result.some(entry => entry.id === model.slug)) continue
    // Prefer explicit account metadata; use the SDK Responses catalog for recognized IDs.
    const sdkEfforts = openaiModelCapabilities(model.slug)?.endpoints.responses?.capabilities.reasoning.efforts ?? []
    const levels = Array.isArray(model.supported_reasoning_efforts) ? model.supported_reasoning_efforts : sdkEfforts
    const efforts = levels.flatMap(value => {
      const effort = typeof value === 'string' ? value : value && typeof value === 'object' ? (value as { reasoning_effort?: unknown }).reasoning_effort : undefined
      return typeof effort === 'string' && ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(effort) ? [effort] : []
    })
    result.push({ id: model.slug, name: model.display_name, efforts: [...new Set(efforts)] })
  }
  return result
}
export async function listModels(token: string, signal?:AbortSignal) {
  const response = await fetch('https://api.openai.com/v1/models', { redirect: 'error', headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`Could not load ChatGPT models (HTTP ${response.status}).`)
  return parseModels(await response.json())
}

/** Stable row order: update metadata, remove unavailable IDs, append only new IDs. */
export function reconcileModels(previous: Omit<AiModel, 'enabled'>[], next: Omit<AiModel, 'enabled'>[]) {
  const latest = new Map(next.map(model => [model.id, model]))
  const retained = previous.flatMap(model => {
    const replacement = latest.get(model.id)
    if (!replacement) return []
    latest.delete(model.id)
    return [replacement.name === model.name && replacement.efforts.join() === model.efforts.join() ? model : replacement]
  })
  return [...retained, ...latest.values()]
}