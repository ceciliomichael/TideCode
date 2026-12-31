import { defaultCustomContextWindowTokens, defaultReasoningDraft, reasoningLevels, type CustomModel, type CustomProvider, type CustomProviderInput, type CustomReasoningDraft } from '../../../../src/shared/customProviders.ts'
import type { AiModel } from '../../../../src/shared/ai'
import { deepSeekBaseURL } from '../deepseek/configuration.ts'

export interface CustomProfile extends Omit<CustomProvider,'hasApiKey'> { apiKey: string }

/** Normalize only the original first-party preset URL. Never redirect a
 * custom provider or change a profile's identity, credentials or models. */
export function migrateDeepSeekProfile(profile:CustomProfile):CustomProfile {
  return profile.preset==='deepseek'&&profile.baseURL==='https://api.deepseek.com'
    ? {...profile,baseURL:deepSeekBaseURL}:profile
}

const types = new Set(['provider-default','toggle','effort','budget','always','none'])
const protectedRoots = new Set(['model','messages','input','prompt','stream','stream_options','tools','tool_choice','functions','function_call','response_format','n','user','api_key','headers','authorization','base_url','max_tokens','max_completion_tokens','max_output_tokens','temperature','top_p','stop','seed'])
const invalidSegments = new Set(['__proto__','prototype','constructor'])
const isRecord = (input: unknown): input is Record<string,unknown> => !!input && typeof input === 'object' && !Array.isArray(input)

export function validateBaseURL(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Enter a valid provider base URL.')
  let parsed: URL
  try { parsed = new URL(value.trim()) } catch { throw new Error('Enter a valid provider base URL.') }
  const local = ['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)
  if ((parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Use HTTPS, or HTTP for localhost. Do not include credentials, query strings or fragments in the URL.')
  return parsed.href.replace(/\/+$/, '')
}

function text(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Invalid custom provider configuration.')
  return value.trim()
}
export function modelId(value: unknown) {
  const id = text(value, 200)
  if (!id) throw new Error('Enter a model ID.')
  return id
}
function parameter(value: string) {
  const segments = value.split('.')
  if (segments.length > 5 || !segments.every(segment => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(segment) && !invalidSegments.has(segment)) || protectedRoots.has(segments[0].toLowerCase())) throw new Error('Enter a valid reasoning-only request parameter.')
  return segments
}

function scalar(value: string): string | number | boolean | null {
  if (!value) throw new Error('Enter both thinking values.')
  let parsed: unknown
  try { parsed = JSON.parse(value) } catch { return value }
  if (parsed === null || typeof parsed === 'string' || typeof parsed === 'boolean' || (typeof parsed === 'number' && Number.isFinite(parsed))) return parsed
  throw new Error('Thinking values must be strings, booleans, numbers or null.')
}
function tokenCount(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 2_000_000) throw new Error('Enter a valid thinking token budget.')
  return Number(value)
}
export function modelEfforts(draft: CustomReasoningDraft): { efforts: string[]; defaultEffort: string } {
  const efforts = draft.type === 'toggle' ? ['off', 'on']
    : draft.type === 'effort' ? reasoningLevels(draft)
    : draft.type === 'budget' ? [...new Set([draft.min, draft.budget, draft.max].filter(Boolean))] : []
  const chosen = draft.type === 'budget' ? draft.budget : draft.defaultValue
  return { efforts, defaultEffort: efforts.includes(chosen) ? chosen : efforts[0] ?? '' }
}

export function normalizeContextWindow(value: unknown): number {
  if (value === null || value === undefined) return defaultCustomContextWindowTokens
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new Error('Enter a positive whole-number context window in tokens.')
  return value
}

export function normalizeReasoning(input: unknown): CustomReasoningDraft {
  if (!isRecord(input) || typeof input.type !== 'string' || !types.has(input.type)) throw new Error('Invalid reasoning control.')
  const result = { ...defaultReasoningDraft, type: input.type as CustomReasoningDraft['type'] }
  if (result.type !== 'toggle' && result.type !== 'effort' && result.type !== 'budget') return result
  result.parameter = text(input.parameter, 320)
  parameter(result.parameter)
  if (result.type === 'toggle') {
    result.format = text(input.format, 320)
    result.enabled = text(input.enabled, 200)
    result.disabled = text(input.disabled, 200)
    if (scalar(result.enabled) === scalar(result.disabled)) throw new Error('Enabled and disabled thinking values must differ.')
    result.defaultValue = text(input.defaultValue, 100)
    if (!['','on','off'].includes(result.defaultValue)) throw new Error('Choose a valid thinking default.')
  } else if (result.type === 'effort') {
    result.efforts = text(input.efforts, 500)
    const options = reasoningLevels(result)
    if (!options.length || options.length > 24 || options.some(value => value.length > 64)) throw new Error('Enter between one and 24 supported reasoning efforts.')
    result.efforts = options.join(', ')
    result.defaultValue = text(input.defaultValue, 64)
    if (result.defaultValue && !options.includes(result.defaultValue)) throw new Error('Default effort must be one of the supported values.')
  } else {
    result.min = String(tokenCount(text(input.min, 10)))
    result.max = String(tokenCount(text(input.max, 10)))
    const budget = text(input.budget, 10)
    result.budget = budget === '' ? '' : String(tokenCount(budget))
    if (Number(result.min) > Number(result.max) || (result.budget !== '' && (Number(result.budget) < Number(result.min) || Number(result.budget) > Number(result.max)))) throw new Error('Thinking budget must be between the minimum and maximum.')
  }
  const defaultEffort = modelEfforts(result).defaultEffort
  if (result.type === 'budget') result.budget = defaultEffort
  else result.defaultValue = defaultEffort
  return result
}

export function validateCustomInput(input: unknown): CustomProviderInput {
  if (!isRecord(input) || (input.discovery !== 'manual' && input.discovery !== 'automatic') || !Array.isArray(input.models) || input.models.length > 1000) throw new Error('Invalid custom provider configuration.')
  const id = input.id === undefined ? undefined : text(input.id, 80)
  if(input.preset!==undefined&&input.preset!=='deepseek')throw new Error('Unknown provider preset.')
  if(input.preset==='deepseek'){
    if(input.baseURL!==deepSeekBaseURL||input.name!=='DeepSeek'||input.discovery!=='automatic'||input.models.length)throw new Error('DeepSeek uses its official endpoint and automatic model discovery.')
    return {id,preset:'deepseek',name:'DeepSeek',baseURL:deepSeekBaseURL,apiKey:text(input.apiKey,8192),discovery:'automatic',models:[]}
  }
  const name = text(input.name, 100)
  if (!name) throw new Error('Enter a provider name.')
  const models = input.models.map(modelId)
  if (new Set(models).size !== models.length) throw new Error('Model IDs must be unique within a provider.')
  if (input.discovery === 'manual' && !models.length) throw new Error('Enter at least one model ID.')
  return { id, name, baseURL: validateBaseURL(input.baseURL), apiKey: text(input.apiKey, 8192), discovery: input.discovery, models }
}

export function reasoningBody(draft: CustomReasoningDraft, effort: string | undefined) {
  const options = modelEfforts(draft)
  if (effort && !options.efforts.includes(effort)) throw new Error('Choose a supported reasoning setting.')
  // Configured controls always send a concrete setting. Unconfigured models omit it.
  effort = effort || options.defaultEffort
  if (!effort) return undefined
  const segments = parameter(draft.parameter)
  const value = draft.type === 'toggle' ? scalar(effort === 'on' ? draft.enabled : draft.disabled)
    : draft.type === 'budget' ? tokenCount(effort) : effort
  return { segments, value }
}

export function publicProvider(profile: CustomProfile): CustomProvider {
  return { id: profile.id, ...(profile.preset?{preset:profile.preset}:{}), name: profile.name, baseURL: profile.baseURL, discovery: profile.discovery, models: profile.models.map(model => ({ ...model, contextWindowTokens: model.contextWindowTokens ?? defaultCustomContextWindowTokens })), hasApiKey: !!profile.apiKey }
}
export function publicModel(profile: CustomProfile, model: CustomModel): AiModel {
  return { id: model.id, name: model.name, enabled: model.enabled, profileId: profile.id, providerKind: 'custom', providerPreset:profile.preset, providerName: profile.name,
    reasoningMode: model.reasoning.type, contextWindowTokens: model.contextWindowTokens ?? defaultCustomContextWindowTokens, ...modelEfforts(model.reasoning) }
}
