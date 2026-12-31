import type { AiTaskModelSelection } from './ai'

export interface ContextCompactionSettings {
  enabled: boolean
  thresholdMode: 'percent' | 'tokens'
  thresholdPercent: number
  thresholdTokens: number
  retainTokens: number
  model: AiTaskModelSelection | null
}

export const defaultContextCompaction: ContextCompactionSettings = {
  enabled: true, thresholdMode: 'percent', thresholdPercent: 80,
  thresholdTokens: 12_000, retainTokens: 5_000, model: null,
}

export function normalizeContextCompaction(value: unknown): ContextCompactionSettings {
  const raw = value && typeof value === 'object' ? value as Partial<ContextCompactionSettings> : {}
  const number = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
  const model = raw.model
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaultContextCompaction.enabled,
    thresholdMode: raw.thresholdMode === 'tokens' ? 'tokens' : 'percent',
    thresholdPercent: number(raw.thresholdPercent, defaultContextCompaction.thresholdPercent, 10, 99),
    thresholdTokens: number(raw.thresholdTokens, defaultContextCompaction.thresholdTokens, 1024, 10_000_000),
    retainTokens: number(raw.retainTokens, defaultContextCompaction.retainTokens, 256, 1_000_000),
    model: model && typeof model.profileId === 'string' && model.profileId.length > 0 && model.profileId.length <= 256 && typeof model.modelId === 'string' && model.modelId.length > 0 && model.modelId.length <= 256 && typeof model.effort === 'string' && model.effort.length <= 32 ? {profileId:model.profileId,modelId:model.modelId,effort:model.effort} : null,
  }
}

export interface CompactionReceipt {
  id: string
  label: string
  kind: 'compaction'
  summary: string
  beforeTokens: number
  afterTokens: number
  model: string
  at: number
}
