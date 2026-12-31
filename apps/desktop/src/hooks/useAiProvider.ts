import { useCallback, useEffect, useRef, useState } from 'react'
import { aiModelKey, type AiProviderState, type AiResult } from '../shared/ai'
import type { CustomProviderInput, CustomReasoningDraft } from '../shared/customProviders'

const empty: AiProviderState = { profiles: [], models: [] }
export function useAiProvider() {
  const [state, setState] = useState<AiProviderState>(empty)
  const [ready, setReady] = useState(!window.tidecodeAi)
  const [initialRefreshing, setInitialRefreshing] = useState(!!window.tidecodeAi)
  const [busy, setBusy] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState('')
  const [welcome, setWelcome] = useState(false)
  const bridge = window.tidecodeAi
  const pendingModels = useRef(new Map<string, { enabled: boolean }>())
  const adoptState = useCallback((snapshot: AiProviderState) => {
    setState(previous => {
      const retained = new Map(previous.models.map(model => [aiModelKey(model), model]))
      return { ...snapshot, models: snapshot.models.map(model => {
        const enabled = pendingModels.current.get(`${model.profileId ?? snapshot.activeId}:${model.id}`)?.enabled ?? model.enabled
        const old = retained.get(aiModelKey(model))
        return old && old.enabled === enabled && old.name === model.name && old.profileId === model.profileId &&
          old.providerName === model.providerName && old.providerKind === model.providerKind && old.providerPreset===model.providerPreset && old.reasoningMode === model.reasoningMode &&
          old.contextWindowTokens === model.contextWindowTokens && old.defaultEffort === model.defaultEffort && old.efforts.join() === model.efforts.join() ? old : { ...model, enabled }
      }) }
    })
  }, [])
  const fetchState = useCallback(async () => {
    const result = await bridge?.state()
    if (result?.ok) adoptState(result.value)
    else if (result) setError(result.message)
    return result?.ok ? result.value : undefined
  }, [bridge, adoptState])
  useEffect(() => {
    let current = true
    void (async () => {
      const result = await bridge?.state()
      if (!current || !result) return
      if (!result.ok) { setError(result.message); return }
      adoptState(result.value)
      setReady(true) // Local cached catalog; never wait for the network to mount the workspace.
      if (result.value.profiles.some(p => p.id === result.value.activeId && p.planEnabled)) {
        const models = await bridge?.refreshModels()
        if (!current || !models) return
        if (models.ok) adoptState(models.value); else { setError(models.message); await fetchState() }
      }
      if (!current) return
      setInitialRefreshing(false)
      // One quiet, sequential startup discovery pass for automatic providers.
      // Manual models never make a discovery request. Keep verified cache if a
      // provider is temporarily unavailable; no polling or global busy state.
      for (const profile of result.value.customProviders ?? []) {
        if (!current) return
        if (profile.discovery !== 'automatic') continue
        try {
          const updated = await bridge?.refreshCustomProvider(profile.id)
          if (current && updated?.ok) adoptState(updated.value)
        } catch { /* The existing verified catalog stays available. */ }
      }
    })().catch(() => { if (current) setError('Could not load AI connections.') }).finally(() => {
      if (current) { setReady(true); setInitialRefreshing(false) }
    })
    return () => { current = false }
  }, [bridge, fetchState, adoptState])
  async function action(run: () => Promise<AiResult<AiProviderState>> | undefined, discover = false, login = false) {
    if (!bridge || busy) return false
    setBusy(true); setSigningIn(login); setError('')
    try {
      const result = await run()
      if (!result) return false
      if (!result.ok) { setError(result.message); await fetchState(); return false }
      adoptState(result.value)
      if (login && result.value.profiles.some(p => p.id === result.value.activeId && p.planEnabled) && !localStorage.getItem('tidecode.chatgpt-welcome')) setWelcome(true)
      if (discover && result.value.profiles.some(p => p.id === result.value.activeId && p.planEnabled)) {
        const models = await bridge.refreshModels()
        if (models.ok) adoptState(models.value); else { setError(models.message); await fetchState() }
      }
      return true
    } catch { setError('Could not complete the provider request.'); return false }
    finally { setBusy(false); setSigningIn(false) }
  }
  const setModelEnabled = useCallback(async (id: string, enabled: boolean, selectedProfile?: string) => {
    if (!bridge || busy) return
    const profileId = selectedProfile ?? state.activeId
    if (!profileId) return
    const key = `${profileId}:${id}`
    const operation = { enabled }
    pendingModels.current.set(key, operation)
    setState(previous => ({ ...previous, models: previous.models.map(model => model.id === id && (model.profileId ?? previous.activeId) === profileId ? { ...model, enabled } : model) }))
    try {
      const result = await bridge.setModelEnabled(id, enabled, profileId)
      if (pendingModels.current.get(key) !== operation) return
      pendingModels.current.delete(key)
      if (!result.ok) { setError(result.message); await fetchState(); return }
      // Other rows and their DOM remain unchanged; the successful write matches the optimistic toggle.
    } catch {
      if (pendingModels.current.get(key) === operation) { pendingModels.current.delete(key); setError('Could not save model selection.'); await fetchState() }
    }
  }, [bridge, busy, state.activeId, fetchState])
  return { state, ready, initialRefreshing, busy, signingIn, error, welcome, dismissWelcome: () => { localStorage.setItem('tidecode.chatgpt-welcome', '1'); setWelcome(false) }, signIn: (id?: string) => action(() => bridge?.signIn(id), true, true), cancelSignIn: () => bridge?.cancelSignIn(),
    select: (id: string) => action(() => bridge?.select(id), true), disconnect: (id: string) => action(() => bridge?.disconnect(id)),
    refresh: () => action(() => bridge?.refreshModels()), manageUsage: () => bridge?.manageUsage(),
    saveCustomProvider: (input: CustomProviderInput) => action(() => bridge?.saveCustomProvider(input)),
    updateCustomModel: (profileId: string, modelId: string, reasoning: CustomReasoningDraft, contextWindowTokens: number | null) => action(() => bridge?.updateCustomModel(profileId, modelId, reasoning, contextWindowTokens)),
    removeCustomProvider: (id: string) => action(() => bridge?.removeCustomProvider(id)),
    setModelEnabled }
}
export type AiProviderController = ReturnType<typeof useAiProvider>
