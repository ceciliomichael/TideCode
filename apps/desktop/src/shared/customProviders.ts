export const defaultCustomContextWindowTokens = 16_384
export const deepSeekBaseURL = 'https://api.deepseek.com/v1'
export type ProviderPreset = 'deepseek'

export type ReasoningType = 'provider-default' | 'toggle' | 'effort' | 'budget' | 'always' | 'none'

export interface CustomReasoningDraft {
  type: ReasoningType
  format: string
  parameter: string
  enabled: string
  disabled: string
  defaultValue: string
  efforts: string
  min: string
  max: string
  budget: string
}

export const defaultReasoningDraft: CustomReasoningDraft = {
  type: 'provider-default', format: '', parameter: '', enabled: '', disabled: '', defaultValue: '',
  efforts: '', min: '', max: '', budget: '',
}

// Effort labels are provider-defined; the configured order is lowest first.
export const reasoningLevels = (draft: CustomReasoningDraft) =>
  [...new Set(draft.efforts.split(',').map(value => value.trim()).filter(Boolean))]

export interface CustomModelInput { id: string; reasoning: CustomReasoningDraft; contextWindowTokens?: number }
export interface CustomProviderInput {
  id?: string
  preset?: ProviderPreset
  name: string
  baseURL: string
  apiKey: string
  discovery: 'automatic' | 'manual'
  models: string[]
}
export interface CustomModel extends CustomModelInput { name: string; enabled: boolean; maxOutputTokens?: number; supportsImage?: boolean }
/** Renderer-facing, never contains credentials. */
export interface CustomProvider {
  id: string
  preset?: ProviderPreset
  name: string
  baseURL: string
  hasApiKey: boolean
  discovery: 'automatic' | 'manual'
  models: CustomModel[]
}
