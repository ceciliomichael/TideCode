import { useEffect, useLayoutEffect, useState } from 'react'
import type { WorkspaceView } from '../shared/workspaceState'
import { approvalModes, type ApprovalMode, type AiModelSelection, type AiTaskModelSelection, type ServiceTier } from '../shared/ai'

import { defaultContextCompaction, normalizeContextCompaction, type ContextCompactionSettings } from '../shared/contextCompaction'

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
  gitTaskModel: AiTaskModelSelection | null
  contextCompaction: ContextCompactionSettings
  chatApprovalMode: ApprovalMode
  chatServiceTier: ServiceTier
  debugShowDiscovery: boolean
  debugShowFailedCalls: boolean
}

const STORAGE_KEY = 'tidecode.app-settings.v1'
// Old releases persisted the default Off even without an explicit selection.
// Apply the new default once, then retain deliberate On/Off choices.
const editorWordWrapPreferenceVersion = 1
const defaults: AppSettings = {
  workspaceView: 'chat',
  appearance: 'light',
  language: 'en-US',
  followUpBehavior: 'queue',
  editorWordWrap: true,
  sendMessageOnEnter: true,
  chatModelSelection: { model: '', effort: '' },
  gitTaskModel: null,
  contextCompaction: defaultContextCompaction,
  chatApprovalMode: 'Manual',
  chatServiceTier: 'standard',
  debugShowDiscovery: false,
  debugShowFailedCalls: false,
}

function loadSettings(): AppSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    const selection = stored?.chatModelSelection
    const git = stored?.gitTaskModel
    const validModel = typeof selection?.model === 'string' && selection.model.length <= 256
    return {
      workspaceView: stored?.workspaceView === 'editor' ? 'editor' : 'chat',
      appearance: ['light', 'dark', 'system'].includes(stored?.appearance) ? stored.appearance : defaults.appearance,
      language: ['en-US', 'en-GB', 'fil-PH'].includes(stored?.language) ? stored.language : defaults.language,
      followUpBehavior: ['queue', 'steer'].includes(stored?.followUpBehavior) ? stored.followUpBehavior : defaults.followUpBehavior,
      editorWordWrap: stored?.editorWordWrapPreferenceVersion === editorWordWrapPreferenceVersion && typeof stored.editorWordWrap === 'boolean'
        ? stored.editorWordWrap : defaults.editorWordWrap,
      sendMessageOnEnter: typeof stored?.sendMessageOnEnter === 'boolean' ? stored.sendMessageOnEnter : defaults.sendMessageOnEnter,
      chatModelSelection: validModel ? { model: selection.model, effort: typeof selection.effort === 'string' && selection.effort.length <= 32 ? selection.effort : '' } : defaults.chatModelSelection,
      gitTaskModel: typeof git?.profileId === 'string' && git.profileId.length > 0 && git.profileId.length <= 256 &&
        typeof git.modelId === 'string' && git.modelId.length > 0 && git.modelId.length <= 256 &&
        typeof git.effort === 'string' && git.effort.length <= 32
        ? { profileId: git.profileId, modelId: git.modelId, effort: git.effort } : null,
      contextCompaction: normalizeContextCompaction(stored?.contextCompaction),
      chatApprovalMode: approvalModes.find(mode => mode === stored?.chatApprovalMode) ?? defaults.chatApprovalMode,
      chatServiceTier: stored?.chatServiceTier === 'fast' ? 'fast' : 'standard',
      debugShowDiscovery: stored?.debugShowDiscovery === true,
      debugShowFailedCalls: stored?.debugShowFailedCalls === true,
    }
  } catch {
    return defaults
  }
}

declare global {
  interface Window {
    tidecodeAppearance?: { setTheme: (theme: Appearance) => Promise<'light' | 'dark'> }
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState(loadSettings)

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const root = document.documentElement
    function apply() {
      const appearance = settings.appearance
      const theme = appearance === 'system' ? (media.matches ? 'dark' : 'light') : appearance
      root.dataset.themeSwitching = ''
      try {
        root.dataset.theme = theme
        root.style.colorScheme = theme
        // Flush styles throughout the document while theme transitions are disabled.
        document.getAnimations()
      } finally {
        delete root.dataset.themeSwitching
      }
    }

    apply()
    void window.tidecodeAppearance?.setTheme(settings.appearance).catch((error: unknown) => {
      console.error('Failed to synchronize native appearance', error)
    })
    if (settings.appearance === 'system') media.addEventListener('change', apply)
    return () => {
      media.removeEventListener('change', apply)
      delete root.dataset.themeSwitching
    }
  }, [settings.appearance])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, editorWordWrapPreferenceVersion }))
    } catch {
      // Settings remain usable for this session if storage is unavailable.
    }
  }, [settings])

  function updateSettings(patch: Partial<AppSettings>) {
    setSettings((previous) => ({ ...previous, ...patch }))
  }

  return { settings, updateSettings }
}
