import type { AiModelSelection, AiTaskModelSelection } from './ai'

interface ChatModelCandidate {
  id: string
  profileId: string
  value: string
  defaultEffort: string
}

export function normalizeTaskModelSelection(value: unknown): AiTaskModelSelection | null {
  const selection = value as Partial<AiTaskModelSelection> | null | undefined
  return typeof selection?.profileId === 'string' && selection.profileId.length > 0 && selection.profileId.length <= 256 &&
    typeof selection.modelId === 'string' && selection.modelId.length > 0 && selection.modelId.length <= 256 &&
    typeof selection.effort === 'string' && selection.effort.length <= 32
    ? { profileId: selection.profileId, modelId: selection.modelId, effort: selection.effort } : null
}

/** A configured default is a starting preference, never a provider transfer.
 * A current draft override wins, and an existing thread keeps its last model. */
export function chatModelPreference<T extends ChatModelCandidate>(models: readonly T[], last: AiModelSelection,
  explicit: AiModelSelection | undefined, configured: AiTaskModelSelection | null,
  boundProfile: string | undefined, recentModelId: string | undefined) {
  const wantsDefault = !explicit && !boundProfile && !!configured
  const defaultModel = wantsDefault && configured ? models.find(model => model.profileId === configured.profileId && model.id === configured.modelId) : undefined
  const recent = !explicit && boundProfile && configured && recentModelId
    ? models.find(model => model.profileId === boundProfile && model.id === recentModelId) : undefined
  const chosen = explicit ?? (defaultModel && configured ? { model: defaultModel.value, effort: configured.effort }
    : recent ? { model: recent.value, effort: last.model === recent.value ? last.effort : recent.defaultEffort } : last)
  const preferred = defaultModel ?? recent ?? models.find(model => model.value === chosen.model &&
    (explicit || !boundProfile || model.profileId === boundProfile))
  return { chosen, preferred, waitingForDefault: wantsDefault && !defaultModel }
}
