import { normalizeTaskModelSelection } from './chatModelPreference.ts'
import type { WorkspaceView } from './workspaceState'
import { approvalModes, type ApprovalMode, type AiModelSelection, type AiTaskModelSelection, type ServiceTier } from './ai.ts'

import { defaultContextCompaction, normalizeContextCompaction, type ContextCompactionSettings } from './contextCompaction.ts'

export type Appearance = 'light' | 'dark' | 'system'
export type AppLanguage = 'en-US' | 'en-GB' | 'fil-PH'
export type FollowUpBehavior = 'queue' | 'steer'

export interface AppSettings {
  workspaceView: WorkspaceView
  appearance: Appearance
  language: AppLanguage
  followUpBehavior: FollowUpBehavior
  editorWordWrap: boolean
  sendMessageOnEnter: boolean
  chatModelSelection: AiModelSelection
  defaultChatModel: AiTaskModelSelection | null
  gitTaskModel: AiTaskModelSelection | null
  contextCompaction: ContextCompactionSettings
  chatApprovalMode: ApprovalMode
  chatServiceTier: ServiceTier
  debugShowDiscovery: boolean
  debugShowFailedCalls: boolean
}

export const defaultAppSettings: AppSettings = {
  workspaceView: 'chat',
  appearance: 'light',
  language: 'en-US',
  followUpBehavior: 'queue',
  editorWordWrap: true,
  sendMessageOnEnter: true,
  chatModelSelection: { model: '', effort: '' },
  defaultChatModel: null,
  gitTaskModel: null,
  contextCompaction: defaultContextCompaction,
  chatApprovalMode: 'Manual',
  chatServiceTier: 'standard',
  debugShowDiscovery: false,
  debugShowFailedCalls: false,
}

export function normalizeAppSettings(input: unknown): AppSettings {
  const stored = input && typeof input === 'object' && !Array.isArray(input) ? input as Partial<AppSettings> : {}
  const selection = stored?.chatModelSelection
  const validModel = typeof selection?.model === 'string' && selection.model.length <= 256
  return {
    workspaceView: stored?.workspaceView === 'editor' ? 'editor' : 'chat',
    appearance: stored.appearance === 'light' || stored.appearance === 'dark' || stored.appearance === 'system' ? stored.appearance : defaultAppSettings.appearance,
    language: stored.language === 'en-US' || stored.language === 'en-GB' || stored.language === 'fil-PH' ? stored.language : defaultAppSettings.language,
    followUpBehavior: stored.followUpBehavior === 'queue' || stored.followUpBehavior === 'steer' ? stored.followUpBehavior : defaultAppSettings.followUpBehavior,
    editorWordWrap: typeof stored.editorWordWrap === 'boolean'
      ? stored.editorWordWrap : defaultAppSettings.editorWordWrap,
    sendMessageOnEnter: typeof stored?.sendMessageOnEnter === 'boolean' ? stored.sendMessageOnEnter : defaultAppSettings.sendMessageOnEnter,
    chatModelSelection: validModel ? { model: selection.model, effort: typeof selection.effort === 'string' && selection.effort.length <= 32 ? selection.effort : '' } : defaultAppSettings.chatModelSelection,
    defaultChatModel: normalizeTaskModelSelection(stored?.defaultChatModel),
    gitTaskModel: normalizeTaskModelSelection(stored?.gitTaskModel),
    contextCompaction: normalizeContextCompaction(stored?.contextCompaction),
    chatApprovalMode: approvalModes.find(mode => mode === stored?.chatApprovalMode) ?? defaultAppSettings.chatApprovalMode,
    chatServiceTier: stored?.chatServiceTier === 'fast' ? 'fast' : 'standard',
    debugShowDiscovery: stored?.debugShowDiscovery === true,
    debugShowFailedCalls: stored?.debugShowFailedCalls === true,
  }
}

export interface AppSettingsBridge {
  read(): Promise<import('./ai.ts').AiResult<AppSettings>>
  write(value: AppSettings): Promise<import('./ai.ts').AiResult<AppSettings>>
}

declare global {
  interface Window { tidecodeSettings?: AppSettingsBridge }
}
