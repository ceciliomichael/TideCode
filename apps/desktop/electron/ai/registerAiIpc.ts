import type { SkillsStore } from '../skills/store'
import type { McpManager } from '../mcp/manager'
import { AiTerminalProcesses } from './terminal/processes'
import { WorkspaceInstructionCache } from './codeMode/workspaceInstructions'
import { listPreflight, initialPreflightMessages, previewListPreflight } from './codeMode/preflight'
import { estimateTokens, tokensForCharacters } from '../../src/shared/tokenEstimate'
import { contextPrefixEstimate } from '../../src/shared/contextSystem'
import { advanceReasoning, advanceAssistantText, type ReasoningSegment, type AssistantTextSegment } from '../../src/shared/reasoningTimeline'
import { captureSnapshot, snapshotHash, planRollback, executeRollback, planRedo, rollbackDisplayPath, type RollbackSession } from './codeMode/rollback'
import type { ModelMessage } from 'ai'
import { insidePath, absoluteToolPath, protectedMutationPath } from './codeMode/locations'
import { appliedReceipt, type PreparedMutation } from './codeMode/mutations'
import { approvalModes, serviceTiers } from '../../src/shared/ai'
import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { readProjectBytes, WorkspaceAccessError, workspaceErrorMessage } from '../projects/projectFilesystem'
import type { AiModel, AiProviderState, AiResult, AiContextEstimate, AiRunEvent, MutationGuardRequest, MutationPreview, WorkspaceToolReceipt, AiRunRequest, AiTextMessage, GitMessageRequest } from '../../src/shared/ai'
import type { ChatStartRequest, FollowUpEntry } from '../../src/shared/chatHistory'
import type { ChatStore, RollbackSessionSummary } from '../chat/chatStore'
import { validateChatDraft } from '../chat/chatDraft'
import type { ComposerDraft } from '../../src/shared/composerMentions'
import { CredentialStore, type AccountData, type Profile } from './providers/chatgpt/credentials'
import { authorize, OAuthError, planEnabled, refresh, revoke } from './providers/chatgpt/oauth'
import { listModels, reconcileModels, supportsFastTier } from './providers/chatgpt/models'
import { absoluteMentionText } from './absoluteMentionText'
import { readStagedCommitDiff } from '../projects/projectGit'
import { getOpenAiModelMetadata } from '../../src/shared/openAiModelCatalog'
import { generateCommitMessage } from './tasks/commitMessage'
import { generateContextSummary } from './tasks/contextSummary'
import { normalizeContextCompaction, type ContextCompactionSettings } from '../../src/shared/contextCompaction'
import { deepSeekTaskOutputTokens } from './providers/deepseek/configuration'
import { normalizeContextWindow, normalizeReasoning, publicModel, publicProvider, validateCustomInput, type CustomProfile } from './providers/custom/configuration'
import { defaultCustomContextWindowTokens, defaultReasoningDraft, type CustomModel } from '../../src/shared/customProviders'

const invalidRefresh = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'])
const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200
function checkedCompaction(value: unknown): ContextCompactionSettings | undefined {
  if(value===undefined)return undefined
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid context compaction settings.')
  const raw=value as Partial<ContextCompactionSettings>
  const normalized=normalizeContextCompaction(raw)
  if(raw.model!==null&&raw.model!==undefined&&(!normalized.model||!validId(normalized.model.profileId)||!validId(normalized.model.modelId)))
    throw new Error('Choose a valid summary model in Configurations.')
  return normalized
}


function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : 'AI request could not complete.'
  // Browser-launch and HTTP errors can embed URLs, credentials or request data.
  return /https?:\/\/|Bearer\s|token=|access_token|refresh_token|id_token_hint/i.test(message) ? 'ChatGPT connection could not complete.' : message.slice(0, 300)
}

// A Stop click must not wait for unrelated account refresh/rotation. Let the
// serialized credential operation finish safely in the background; detach
// this run from its result, while still observing any rejection.
function untilCancelled<T>(operation: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    const detach = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void operation.then(value => { detach(); resolve(value) }, error => { detach(); reject(error) })
  })
}

export function registerAiIpc(rendererUrl: string, history: ChatStore, rootForProject: (id: string) => Promise<string>, terminals=new AiTerminalProcesses(),listProjectRoots?:()=>Promise<{id:string;root:string}[]>,mcp?:McpManager,skills?:SkillsStore) {
  const instructionCache=new WorkspaceInstructionCache()
  const url = new URL(rendererUrl).href
  const store = new CredentialStore(app.getPath('home'))
  let data: AccountData | undefined
  let catalog: Omit<AiModel, 'enabled'>[] = []
  let catalogProfile: string | undefined
  let pendingSignIn: AbortController | undefined
  let serial = Promise.resolve()
  const customRefreshes = new Map<string, { controller: AbortController; promise: Promise<AiProviderState> }>()
  let closing = false
  let stoppingWork: Promise<void> | null = null
  // Live status is presentation-only; never rewrite persisted tool receipts.
  const unsubscribeTerminalStatus=terminals.onStatusChange((scope,id,state)=>{
    const owner=scope.owner as WebContents
    if(!owner.isDestroyed()&&owner.mainFrame.url===url)owner.send('tidecode:ai:terminal-status-changed',{threadId:scope.threadId,id,...state})
  })
  const observedTerminalOwners=new WeakSet<WebContents>()
  function observeTerminalOwner(owner:WebContents){
    if(observedTerminalOwners.has(owner))return
    observedTerminalOwners.add(owner)
    const stop=()=>void terminals.stopMatching(scope=>scope.owner===owner)
    owner.once('destroyed',stop);owner.on('render-process-gone',stop)
    // A prevented external link still fires did-start-navigation. Reset only
    // after the main document actually changes (including reload).
    owner.on('did-navigate',stop)
  }
  const runs = new Map<string, { controller: AbortController; owner: WebContents; profileId: string; threadId: string; withdrawEmpty: boolean | 'before-output'; start:ChatStartRequest; ready?:Promise<unknown> }>()
  const gitRuns = new Map<string, { controller: AbortController; owner: WebContents; profileId: string; projectId: string }>()
  const reviews=new Map<string,{owner:WebContents;proposalId:string;resolve:(approved:boolean)=>void}>()
  const draftGuards=new Map<string,{owner:WebContents;resolve:(safe:boolean)=>void}>()
  const mutatingProjects=new Set<string>()
  const workspaceRoot=(id:string)=>id==='chats'?Promise.resolve(null):rootForProject(id)
  async function affectedProjects(projectId:string,paths:string[]){
    const root=await workspaceRoot(projectId)
    const absolute=paths.map(p=>path.isAbsolute(p)?p:root?absoluteToolPath(root,p):undefined).filter((p):p is string=>!!p)
    const projects=listProjectRoots?await listProjectRoots():root?[{id:projectId,root}]:[]
    return projects.flatMap(project=>{
      const refs=absolute.filter(p=>insidePath(project.root,p)||insidePath(p,project.root)).map(p=>insidePath(project.root,p)?path.relative(project.root,p).split(path.sep).join('/'):'')
      return refs.length?[{projectId:project.id,paths:[...new Set(refs)]}]:[]
    })
  }
  async function notifyChanged(owner:WebContents,projectId:string,paths:string[]){
    try{for(const target of await affectedProjects(projectId,paths))if(!owner.isDestroyed())owner.send('tidecode:ai:workspace-changed',target.projectId,target.paths)}catch{/* Recorded file outcomes do not depend on UI refresh. */}
  }
  const pendingGit = new Set<Promise<unknown>>()
  const pendingStarts = new Set<Promise<AiTextMessage[]>>()
  const pendingRuns = new Set<Promise<void>>()
  const rollbackTasks = new Set<Promise<unknown>>()
  async function trackRollback<T>(work:()=>Promise<T>){const task=work();rollbackTasks.add(task);try{return await task}finally{rollbackTasks.delete(task)}}
  const active = () => data?.profiles.find(p => p.id === data?.activeId)
  async function load() { if (!data) { data = await store.load(); restoreCatalog() }; return data }
  const custom = () => data?.customProviders ?? []
  function reconcileCustomModels(discovered: Array<Pick<CustomModel,'id'|'name'> & Partial<CustomModel>>, previous?:CustomProfile, native=false):CustomModel[] {
    const old = new Map(previous?.models.map(model => [model.id, model]) ?? [])
    const current = new Map(discovered.map(model => [model.id, model]))
    const ordered = previous ? [...previous.models.filter(model=>current.has(model.id)).map(model=>current.get(model.id)!), ...discovered.filter(model=>!old.has(model.id))] : discovered
    return ordered.map(model=>native?{
      ...model,enabled:old.get(model.id)?.enabled??true,reasoning:model.reasoning??defaultReasoningDraft,
      contextWindowTokens:model.contextWindowTokens??defaultCustomContextWindowTokens,
    }:{
      id:model.id,name:model.name,enabled:old.get(model.id)?.enabled??false,
      contextWindowTokens:old.get(model.id)?.contextWindowTokens??defaultCustomContextWindowTokens,
      reasoning:old.get(model.id)?.reasoning??defaultReasoningDraft,
    })
  }
  const snapshot = (): AiProviderState => ({
    profiles: (data?.profiles ?? []).filter(p => p.subject || p.tokens).map(p => ({ id: p.id, label: p.label, email: p.email, connected: !!p.tokens, planEnabled: planEnabled(p.tokens) })),
    activeId: data?.activeId,
    customProviders: custom().map(publicProvider),
    models: [...(catalogProfile && catalogProfile === data?.activeId ? catalog.map(model => ({ ...model, supportsFastTier: supportsFastTier(model.id), profileId: catalogProfile, enabled: active()?.enabledModels?.includes(model.id) ?? true })) : []),
      ...custom().flatMap(profile => profile.models.map(model => publicModel(profile, model)))],
  })
  // Serialize every credential-changing operation, including refresh rotation.
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const perform = () => store.withLock(async () => {
      data = await store.load()
      restoreCatalog()
      return fn()
    })
    const next = serial.then(perform, perform); serial = next.then(() => undefined, () => undefined); return next
  }
  async function persist() { if (data) await store.save(data) }
  async function persistCustom(profiles: CustomProfile[]) {
    const current = await load()
    const next = { ...current, customProviders: profiles }
    await store.save(next)
    data = next
  }
  function stopRuns(profileId?: string) {
    for (const run of runs.values()) if (!profileId || run.profileId === profileId || run.start.contextCompaction?.model?.profileId === profileId) run.controller.abort()
    for (const run of gitRuns.values()) if (!profileId || run.profileId === profileId) run.controller.abort()
    return terminals.stopMatching(scope=>!profileId||scope.profileId===profileId)
  }
  // A tray-hidden window is reusable. Drain active work without closing the
  // terminal manager, provider services, history or IPC registrations.
  function stopWork(): Promise<void> {
    if (stoppingWork) return stoppingWork
    stoppingWork = (async () => {
      await Promise.allSettled([stopRuns(), ...pendingStarts])
      await Promise.allSettled([...pendingRuns, ...pendingGit])
    })().finally(() => { stoppingWork = null })
    return stoppingWork
  }
  function clearCatalog() { catalog = []; catalogProfile = undefined }
  function restoreCatalog() { const profile = active(); if (profile && planEnabled(profile.tokens)) { catalog = profile.cachedModels ?? []; catalogProfile = profile.id } else clearCatalog() }
  async function access(profile: Profile) {
    if (!planEnabled(profile.tokens)) throw new Error('Connect ChatGPT and allow plan usage first.')
    const tokens = profile.tokens!
    if (tokens.expiresAt <= Date.now() + 60_000 && tokens.earliestRefreshAt <= Date.now()) {
      try { profile.tokens = await refresh(profile); await persist() }
      catch (error) {
        if (error instanceof OAuthError && invalidRefresh.has(error.code)) { delete profile.tokens; restoreCatalog(); await persist(); throw new Error('Your ChatGPT session expired. Sign in again.') }
        throw error
      }
    }
    if (!planEnabled(profile.tokens) || profile.tokens!.expiresAt <= Date.now()) throw new Error('ChatGPT access needs renewal. Sign in again or retry shortly.')
    return profile.tokens!.access
  }
  let catalogRefresh: {profileId:string;token:string;controller:AbortController;promise:Promise<AiProviderState>} | undefined
  async function refreshCatalog() {
    const source = await exclusive(async () => {
      const profile = active()
      if (!profile || !planEnabled(profile.tokens)) { clearCatalog(); return undefined }
      return {profileId:profile.id, token:await access(profile)}
    })
    if (!source || closing) return snapshot()
    if (catalogRefresh?.profileId===source.profileId && catalogRefresh.token===source.token) return catalogRefresh.promise
    catalogRefresh?.controller.abort()
    const controller=new AbortController()
    // Model discovery is a network read, not a credential mutation. In
    // particular, do not lock out the first send/resend after a dev reload.
    const promise=(async()=>{
      const discovered=await listModels(source.token,controller.signal)
      if(closing||controller.signal.aborted)return snapshot()
      return exclusive(async()=>{
        // Re-read under the write lock and merge with any changes made while
        // the request was in flight. Never adopt a different account's result.
        const profile=active()
        if(closing||controller.signal.aborted||!profile||profile.id!==source.profileId||profile.tokens?.access!==source.token)return snapshot()
        const models=reconcileModels(profile.cachedModels??[],discovered)
        const enabled=profile.enabledModels?.filter(id=>models.some(model=>model.id===id))
        const changed=JSON.stringify(profile.cachedModels)!==JSON.stringify(models)||JSON.stringify(profile.enabledModels)!==JSON.stringify(enabled)
        catalog=models;catalogProfile=profile.id;profile.cachedModels=models
        if(enabled)profile.enabledModels=enabled
        if(changed)await persist()
        return snapshot()
      })
    })()
    catalogRefresh={...source,controller,promise}
    try{return await promise}finally{if(catalogRefresh?.promise===promise)catalogRefresh=undefined}
  }
  function handle<T>(name: string, action: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T>) {
    ipcMain.handle(`tidecode:ai:${name}`, async (event, ...args): Promise<AiResult<T>> => {
      try {
        if (!BrowserWindow.fromWebContents(event.sender) || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== url) throw new Error('AI is available only in TideCode.')
        return { ok: true, value: await action(event, ...args) }
      } catch (error) { return { ok: false, message: safeError(error) } }
    })
  }
  handle('state', async () => { await load(); return snapshot() })
  const contextPreviews=new WeakMap<WebContents,AbortController>()
  handle('preview-system-context',async(event,projectId,threadId,beforeTurnId,includeHistory)=>{
    if(!validId(projectId)||!validId(threadId)||(beforeTurnId!==undefined&&!validId(beforeTurnId))||(includeHistory!==undefined&&typeof includeHistory!=='boolean'))throw new Error('Invalid context preview.')
    contextPreviews.get(event.sender)?.abort()
    const controller=new AbortController(),signal=controller.signal
    contextPreviews.set(event.sender,controller)
    try{
      const saved=await history.initialProviderPreflight(threadId,projectId,beforeTurnId as string|undefined)
      const terminalEnabled=process.platform==='win32'
      const root=saved===undefined?await workspaceRoot(projectId):null
      const preflight=saved??initialPreflightMessages(previewListPreflight(terminalEnabled,!!skills),await instructionCache.read(threadId,root,signal),root!==null)
      signal.throwIfAborted()
      const {materializeReadImages,replayHistorySize}=await import('./codeMode/visionTransport')
      const formatted=await materializeReadImages(preflight,false,undefined,signal)
      const prefix=contextPrefixEstimate(undefined,terminalEnabled,formatted.messages)
      if(!includeHistory)return prefix
      let characters=0,imageTokens=0
      const replay=await history.providerHistoryPreview(threadId,projectId,beforeTurnId as string|undefined,messages=>{
        const size=replayHistorySize(messages)
        characters+=size.characters
        imageTokens+=size.imageTokens
      },signal)
      signal.throwIfAborted()
      return {...prefix,conversationTokens:tokensForCharacters(characters)+imageTokens,...(replay?.compacted?{compacted:true as const}:{})}
    }finally{if(contextPreviews.get(event.sender)===controller)contextPreviews.delete(event.sender)}
  })
  handle('sign-in', async (event, id) => exclusive(async () => {
    const db = await load()
    if (id !== undefined && (!validId(id) || !db.profiles.some(p => p.id === id))) throw new Error('Unknown connection.')
    const previous = db.profiles.find(p => id !== undefined ? p.id === id : !p.subject && !p.tokens)
    const profile: Profile = previous ?? { id: randomUUID(), label: `Connection ${db.profiles.length + 1}`, clientId: '' }
    if (pendingSignIn) throw new Error('Sign-in is already running.')
    if (data?.activeId) stopRuns(data.activeId)
    const controller = new AbortController(); pendingSignIn = controller
    const owner = event.sender, stop = () => controller.abort()
    owner.once('destroyed', stop)
    try {
      await persist() // host identity exists before registration
      const result = await authorize(db.hostId, previous?.clientId ? previous : undefined, target => shell.openExternal(target), async issued => {
        profile.clientId = issued
        if (!db.profiles.includes(profile)) db.profiles.push(profile)
        await persist()
      }, controller.signal)
      Object.assign(profile, result); db.activeId = profile.id; await persist(); restoreCatalog()
      return snapshot()
    } finally { pendingSignIn = undefined; owner.removeListener('destroyed', stop) }
  }))
  handle('cancel-sign-in', async () => { pendingSignIn?.abort() })
  handle('select', async (_event, id) => exclusive(async () => {
    const db = await load(); if (!validId(id) || !db.profiles.some(p => p.id === id && (p.subject || p.tokens))) throw new Error('Unknown connection.')
    if (db.activeId) stopRuns(db.activeId); db.activeId = id; restoreCatalog(); await persist(); return snapshot()
  }))
  handle('disconnect', async (_event, id) => exclusive(async () => {
    const db = await load(), profile = db.profiles.find(p => p.id === id); if (!profile) throw new Error('Unknown connection.')
    stopRuns(profile.id); let warning = false
    try { await revoke(profile) } catch { warning = true }
    delete profile.tokens; restoreCatalog(); await persist()
    if (warning) throw new Error('Signed out locally. Remote revocation could not be confirmed; disconnect TideCode in ChatGPT Settings.')
    return snapshot()
  }))
  handle('refresh-models', async () => refreshCatalog())
  handle('save-custom-provider', async (_event, raw) => exclusive(async () => {
    await load()
    const input = validateCustomInput(raw)
    const previous = input.id ? custom().find(profile => profile.id === input.id) : undefined
    if (input.id && !previous) throw new Error('Unknown custom provider.')
    if (!previous && custom().length >= 32) throw new Error('Too many custom providers.')
    if(previous&&previous.preset!==input.preset)throw new Error('A provider connection cannot change its type.')
    if(previous?.preset==='deepseek')throw new Error('Disconnect DeepSeek before connecting with a new API key.')
    if(input.preset==='deepseek'&&custom().some(profile=>profile.preset==='deepseek'))throw new Error('DeepSeek is already connected.')
    if (previous && previous.baseURL !== input.baseURL) throw new Error('Add a new provider for a different endpoint so existing chats stay bound to their original connection.')
    const apiKey = input.apiKey || (previous?.baseURL === input.baseURL ? previous.apiKey : '')
    if(input.preset==='deepseek'&&!apiKey)throw new Error('Enter your DeepSeek API key.')

    const old = new Map(previous?.models.map(model => [model.id, model]) ?? [])
    const discovered = input.discovery === 'automatic'
      ? await (await import('./providers/custom/client')).discoverCustomModels(input.baseURL,apiKey,fetch,undefined,input.preset)
      : input.models.map(id => ({ id, name: old.get(id)?.name ?? id }))
    // Keep user-selected order/settings for existing automatic catalogs.
    const models=input.discovery==='automatic'?reconcileCustomModels(discovered,previous,input.preset==='deepseek'):
      discovered.map(model=>({id:model.id,name:model.name,enabled:old.get(model.id)?.enabled??false,contextWindowTokens:old.get(model.id)?.contextWindowTokens??defaultCustomContextWindowTokens,reasoning:old.get(model.id)?.reasoning??defaultReasoningDraft}))
    const profile: CustomProfile = { id: previous?.id ?? randomUUID(), ...(input.preset?{preset:input.preset}:{}), name: input.name, baseURL: input.baseURL, apiKey, discovery: input.discovery, models }
    await persistCustom(previous ? custom().map(item => item.id === previous.id ? profile : item) : [...custom(), profile])
    return snapshot()
  }))
  // Network discovery never holds the credential lock: cached models remain
  // usable and unrelated sends/settings can proceed even if a provider is slow.
  handle('refresh-custom-provider', async (_event, id) => {
    if (!validId(id) || closing) throw new Error('Unknown custom provider.')
    const pending = customRefreshes.get(id)
    if (pending) return pending.promise
    const controller = new AbortController()
    const promise = (async () => {
      const source = await exclusive(async () => {
        await load()
        const profile = custom().find(item => item.id === id)
        if (!profile || profile.discovery !== 'automatic') throw new Error('Automatic model discovery is not enabled.')
        return { baseURL: profile.baseURL, apiKey: profile.apiKey, preset:profile.preset }
      })
      const discovered = await (await import('./providers/custom/client')).discoverCustomModels(source.baseURL, source.apiKey, fetch, controller.signal,source.preset)
      return exclusive(async () => {
        // Merge with the latest persisted settings; a concurrent edit, removal,
        // toggle, or reasoning configuration may have happened during discovery.
        const profile = custom().find(item => item.id === id)
        if (closing || controller.signal.aborted || !profile || profile.discovery !== 'automatic' ||
            profile.baseURL !== source.baseURL || profile.apiKey !== source.apiKey || profile.preset!==source.preset) return snapshot()
        const models=reconcileCustomModels(discovered,profile,profile.preset==='deepseek')
        if(JSON.stringify(models)===JSON.stringify(profile.models))return snapshot()
        await persistCustom(custom().map(item => item.id === profile.id ? { ...item, models } : item))
        return snapshot()
      })
    })()
    customRefreshes.set(id, { controller, promise })
    try { return await promise } finally { if (customRefreshes.get(id)?.promise === promise) customRefreshes.delete(id) }
  })
  handle('update-custom-model', async (_event, profileId, id, reasoning, contextWindow) => exclusive(async () => {
    await load()
    const profile = custom().find(item => item.id === profileId)
    if (!profile?.models.some(model => model.id === id)) throw new Error('Unknown custom model.')
    if(profile.preset==='deepseek')throw new Error('DeepSeek model capabilities are supplied by its official catalog.')
    const normalized = normalizeReasoning(reasoning)
    const contextWindowTokens = normalizeContextWindow(contextWindow)
    await persistCustom(custom().map(item => item.id === profileId ? {
      ...item, models: item.models.map(model => model.id === id ? { ...model, reasoning: normalized, contextWindowTokens } : model),
    } : item))
    return snapshot()
  }))
  handle('remove-custom-provider', async (_event, id) => exclusive(async () => {
    await load()
    if (!custom().some(profile => profile.id === id)) throw new Error('Unknown custom provider.')
    await persistCustom(custom().filter(profile => profile.id !== id))
    if (typeof id === 'string') customRefreshes.get(id)?.controller.abort()
    if (typeof id === 'string') stopRuns(id)
    return snapshot()
  }))
  handle('set-model-enabled', async (_event, id, enabled, profileId) => exclusive(async () => {
    await load()
    const customProfile = custom().find(profile => profile.id === profileId)
    if (customProfile) {
      const model = customProfile.models.find(item => item.id === id)
      if (!model || typeof enabled !== 'boolean') throw new Error('Model is unavailable.')
      await persistCustom(custom().map(profile => profile.id === customProfile.id ? { ...profile, models: profile.models.map(item => item.id === id ? { ...item, enabled } : item) } : profile))
      return snapshot()
    }
    const profile = active()
    if (profileId !== undefined && profileId !== profile?.id) throw new Error('Model is unavailable.')
    if (!profile || catalogProfile !== profile.id || typeof enabled !== 'boolean' || !catalog.some(m => m.id === id)) throw new Error('Model is unavailable.')
    const selected = new Set(profile.enabledModels ?? catalog.map(m => m.id))
    if (enabled) selected.add(id as string); else selected.delete(id as string)
    profile.enabledModels = [...selected]; await persist(); return snapshot()
  }))
  handle('manage-usage', async () => { await shell.openExternal('https://chatgpt.com/settings/usage') })
  // Chat visibility and task availability are distinct. A task model may be
  // unchecked in the composer, but must still belong to a connected catalog.
  const resolveConnection = async (profileId: string, modelId: string, effort: string | undefined, requireEnabled: boolean) => {
    // Custom providers need no token rotation or settings writes. Read the
    // latest atomically published encrypted snapshot directly, without queuing
    // behind a credential mutation or taking the cross-process write lock.
    // Do not replace the mutation queue's in-memory state with this snapshot.
    const published = await store.load()
    const customProfile = published.customProviders?.find(profile => profile.id === profileId)
    if (customProfile) {
      if(customProfile.preset==='deepseek'&&!customProfile.apiKey)throw new Error('Connect DeepSeek first.')
      const model = customProfile.models.find(item => item.id === modelId && (!requireEnabled || item.enabled))
      if (!model || (effort && !publicModel(customProfile, model).efforts.includes(effort))) throw new Error(customProfile.preset==='deepseek'?'Choose a supported DeepSeek model and reasoning setting.':'Choose a supported custom model and reasoning setting.')
      return { kind: 'custom' as const, profile: customProfile, model, context: model.contextWindowTokens ?? defaultCustomContextWindowTokens }
    }
    // ChatGPT access may refresh and rotate credentials. Re-read under the
    // exclusive lock and validate the actual current account and selection.
    return exclusive(async () => {
      const profile = active()
      const model = snapshot().models.find(m => m.profileId === profileId && m.id === modelId && (!requireEnabled || m.enabled))
      if (!profile || profile.id !== profileId || !model || (effort && !model.efforts.includes(effort))) throw new Error('Choose a model from your connected account.')
      return { kind: 'chatgpt' as const, token: await access(profile),
        context: getOpenAiModelMetadata(modelId)?.tidecodeDefaultContextWindowTokens ?? 4096 }
    })
  }
  handle('generate-git-message', async (event, raw) => {
    const input = raw as GitMessageRequest
    const selection = input?.selection
    if (closing || stoppingWork || !input || !validId(input.id) || !validId(input.projectId) || typeof input.version !== 'string' ||
        !/^[a-f0-9]{64}$/.test(input.version) || typeof input.branch !== 'string' || input.branch.length > 1024 ||
        !selection || !validId(selection.profileId) || !validId(selection.modelId) || typeof selection.effort !== 'string' || selection.effort.length > 32 ||
        gitRuns.has(input.id) || [...gitRuns.values()].some(run => run.projectId === input.projectId))
      throw new Error('A commit generation is already running or the request is invalid.')
    const owner = event.sender, controller = new AbortController()
    const cancel = () => controller.abort()
    gitRuns.set(input.id, { controller, owner, profileId: selection.profileId, projectId: input.projectId })
    owner.once('destroyed', cancel); owner.once('render-process-gone', cancel); owner.on('did-navigate', cancel)
    if (owner.isDestroyed()) cancel()
    const task = (async () => {
      const signal = controller.signal
      const root = await untilCancelled(rootForProject(input.projectId), signal)
      const patch = await untilCancelled(readStagedCommitDiff(root, input.version, input.branch, signal), signal)
      const connection = await untilCancelled(resolveConnection(selection.profileId, selection.modelId, selection.effort, false), signal)
      signal.throwIfAborted()
      const message = await generateCommitMessage(input, patch, connection.context, signal,
        async (request, signal, emit) => connection.kind === 'custom'
          ? (await import('./providers/custom/client')).streamCustomChat(connection.profile, connection.model, request, signal, emit)
          : (await import('./providers/chatgpt/client')).streamChat(connection.token, request, signal, emit),
        connection.kind==='custom'&&connection.profile.preset==='deepseek'
          ? deepSeekTaskOutputTokens(connection.model,selection.effort)
          : 1024)
      signal.throwIfAborted()
      return { message }
    })()
    pendingGit.add(task)
    try { return await task }
    catch (error) { if (controller.signal.aborted) throw new Error('Commit message generation cancelled.'); throw error }
    finally {
      pendingGit.delete(task)
      gitRuns.delete(input.id)
      owner.removeListener('destroyed', cancel); owner.removeListener('render-process-gone', cancel); owner.removeListener('did-navigate', cancel)
    }
  })
  handle('cancel-git-message', async (event, id) => {
    const run = typeof id === 'string' ? gitRuns.get(id) : undefined
    if (run?.owner === event.sender) run.controller.abort()
  })
  handle('terminal-status',async(event,threadId,id)=>{
    if(!validId(threadId)||!validId(id))throw new Error('Invalid terminal process.')
    return terminals.statusOwned(event.sender,threadId,id)
  })
  handle('terminate-terminal',async(event,threadId,id)=>{
    if(!validId(threadId)||!validId(id))throw new Error('Invalid terminal process.')
    return terminals.terminateOwned(event.sender,threadId,id)
  })
  handle('decide-approval',async(event,runId,proposalId,decision)=>{
    if(typeof runId!=='string'||typeof proposalId!=='string'||(decision!=='approved'&&decision!=='denied'))throw new Error('Invalid approval decision.')
    const pending=reviews.get(runId)
    if(!pending||pending.owner!==event.sender||pending.proposalId!==proposalId||runs.get(runId)?.controller.signal.aborted)throw new Error('This approval is no longer active.')
    reviews.delete(runId);pending.resolve(decision==='approved')
  })
  handle('mutation-guard-reply',async(event,id,safe)=>{
    if(typeof id!=='string'||typeof safe!=='boolean')throw new Error('Invalid editor guard reply.')
    const pending=draftGuards.get(id)
    if(pending?.owner!==event.sender)return
    draftGuards.delete(id);pending.resolve(safe)
  })
  async function guardPaths(owner:WebContents,projectId:string,paths:string[],folder:boolean,signal:AbortSignal,batch=false){
    if(!paths.length)return undefined
    const targets=await affectedProjects(projectId,paths)
    if(!targets.length)return undefined
    const first=targets[0]
    const check:MutationGuardRequest={id:randomUUID(),projectId:first.projectId,paths:first.paths,targets,folder,batch}
    let stop:()=>void=()=>undefined,timer:ReturnType<typeof setTimeout>|undefined,granted=false
    try{
      const safe=await new Promise<boolean>((resolve,reject)=>{
        stop=()=>reject(signal.reason);draftGuards.set(check.id,{owner,resolve})
        signal.addEventListener('abort',stop,{once:true});timer=setTimeout(()=>resolve(false),3000)
        if(signal.aborted){stop();return}
        if(owner.isDestroyed()){resolve(false);return}
        owner.send('tidecode:ai:mutation-guard',check)
      })
      if(!safe)throw new WorkspaceAccessError('Save or resolve pending editor changes before this operation.')
      granted=true;return check.id
    }finally{
      clearTimeout(timer);signal.removeEventListener('abort',stop);draftGuards.delete(check.id)
      if(!granted&&!owner.isDestroyed())owner.send('tidecode:ai:mutation-guard-release',check.id)
    }
  }
  const otherLiveOwner=(session:Pick<RollbackSession,'ownerPid'>)=>{
    if(!session.ownerPid||session.ownerPid===process.pid)return false
    try{process.kill(session.ownerPid,0);return true}catch(error){return (error as NodeJS.ErrnoException).code!=='ESRCH'}
  }
  const verifiedPreviews = new Set<string>()
  const pendingDrafts = new Map<string,ComposerDraft>()
  let draftTimer:ReturnType<typeof setTimeout>|undefined
  let draftWrites=Promise.resolve()
  function flushRevertDrafts(){
    clearTimeout(draftTimer);draftTimer=undefined
    draftWrites=draftWrites.then(async()=>{
      const drafts=[...pendingDrafts];pendingDrafts.clear()
      for(const [id,draft] of drafts){
        if(!verifiedPreviews.has(id))continue
        try{await history.saveRevertDraft(id,draft)}
        catch{if(!pendingDrafts.has(id)&&verifiedPreviews.has(id))pendingDrafts.set(id,draft)}
      }
    })
    return draftWrites
  }
  const forgetPreview=(id:string)=>{verifiedPreviews.delete(id);pendingDrafts.delete(id)}
  const publicRevert=(session:RollbackSession|RollbackSessionSummary):import('../../src/shared/ai').RevertPreview=>({
    id:session.id,threadId:session.threadId,turnId:session.turnId,tailId:session.tailId,projectId:session.projectId,
    paths:('changes' in session ? session.changes : session.paths).map(change=>rollbackDisplayPath(change)),state:session.state,
    resumable:session.state==='preview'&&verifiedPreviews.has(session.id),
    draft:verifiedPreviews.has(session.id)?session.draft:undefined
  })
  const affectedPaths=(session:RollbackSession)=>[...new Set(session.changes.flatMap(change=>[rollbackDisplayPath(change),...[...change.original,...change.reverted,...(change.redoSource??[]),...(change.redoTarget??[])].map(entry=>rollbackDisplayPath(change,entry.path))]))]
  async function runRollback(session:RollbackSession,redo:boolean,recover:boolean,owner?:WebContents){
    if(otherLiveOwner(session))throw new WorkspaceAccessError('This revert is active in another TideCode process.')
    if(mutatingProjects.size>0)throw new WorkspaceAccessError('Another project change is running. Retry after it finishes.')
    mutatingProjects.add(session.projectId)
    let guardId:string|undefined
    try{
      if(session.root&&path.relative(session.root,await rootForProject(session.projectId))!=='')throw new WorkspaceAccessError('The project location changed.')
      if(owner)guardId=await guardPaths(owner,session.projectId,session.changes.map(change=>rollbackDisplayPath(change)),true,new AbortController().signal,true)
      if(redo&&!recover&&owner){
        // Snapshot any changes made since the stable preview. The journal
        // contains both the new source and exact original before recycling.
        const changes=await planRedo(session)
        await history.prepareRedo(session,changes)
        forgetPreview(session.id)
        session={...session,changes,state:'redoing',inflight:null}
      }
      await executeRollback(session,redo,recover,(state,inflight)=>history.markRollback(session.id,state,inflight),target=>shell.trashItem(target),!!owner,(root,previous,current)=>history.refreshRecreatedParent(session.id,root,previous,current))
      if(redo){await history.clearRollback(session.id);forgetPreview(session.id)}
    }finally{
      if(owner&&!owner.isDestroyed()){
        if(guardId)owner.send('tidecode:ai:mutation-guard-release',guardId)
        if(session.changes.length)await notifyChanged(owner,session.projectId,affectedPaths(session))
      }
      mutatingProjects.delete(session.projectId)
    }
  }
  // A fully published preview is intentional, including across app exit.
  // Transfer ownership only after the former process has exited; verify without
  // modifying the workspace. Interrupted transactions still recover to the
  // original state, while a conflict remains blocked for explicit recovery.
  const recovery=(async()=>{
    for (const header of await history.revertStatuses()) {
      if (otherLiveOwner(header) || !await history.claimRollback(header.id)) continue
      try {
        // Hydrate one journal at a time after ownership is claimed; never
        // retain the full snapshots of other projects during startup.
        const owned = await history.revertById(header.id)
        if (!owned || owned.ownerPid !== process.pid || owned.state === 'blocked') continue
        if (owned.state === 'preview' && owned.inflight === null) {
          if (owned.root && path.relative(owned.root, await rootForProject(owned.projectId)) !== '') throw new WorkspaceAccessError('The project location changed.')
          await planRedo(owned) // Read-only validation; later workspace changes are legal.
          verifiedPreviews.add(owned.id)
        } else await runRollback(owned, true, true)
      } catch {
        const current = await history.revertStatus(header.id)
        if (current && current.ownerPid === process.pid) await history.markRollback(current.id, 'blocked', current.inflight)
      }
    }
  })().catch(()=>undefined)
  handle('pending-reverts',async()=>{
    await recovery;await flushRevertDrafts()
    return (await history.revertSummaries()).map(session=>publicRevert({...session,draft:pendingDrafts.get(session.id)??session.draft}))
  })
  handle('save-revert-draft',async(_event,id,input)=>{
    if(!validId(id)||!verifiedPreviews.has(id))throw new Error('The revert preview is no longer active.')
    const draft=validateChatDraft(input)
    if(!draft)throw new Error('Invalid revert draft.')
    pendingDrafts.set(id,draft)
    clearTimeout(draftTimer)
    draftTimer=setTimeout(()=>void flushRevertDrafts(),300)
  })
  handle('preview-revert',async(event,threadId,turnId,tailId,input)=>trackRollback(async()=>{
    if(!validId(threadId)||!validId(turnId)||!validId(tailId))throw new Error('Invalid revert target.')
    const draft=validateChatDraft(input)
    await recovery
    const source=await history.rollbackSource(threadId,turnId,tailId)
    if(mutatingProjects.size>0)throw new Error('Another project change is running.')
    mutatingProjects.add(source.projectId)
    let session:RollbackSession|undefined
    let guardId:string|undefined
    try{
      const root=source.operations.length?await workspaceRoot(source.projectId):null
      if(root&&source.roots.some(original=>path.relative(root,original)!==''))throw new Error('The project location changed since the original edits.')
      const changes=await planRollback(root,source.operations)
      guardId=await guardPaths(event.sender,source.projectId,changes.map(change=>rollbackDisplayPath(change)),true,new AbortController().signal,true)
      const preparedSession:RollbackSession={id:randomUUID(),threadId,turnId,tailId,projectId:source.projectId,root,changes,state:'undoing',inflight:null,ownerPid:process.pid,draft}
      session=preparedSession
      await history.createRollback(preparedSession)
      try{
        await executeRollback(preparedSession,false,false,(state,inflight)=>history.markRollback(preparedSession.id,state,inflight),target=>shell.trashItem(target))
      }catch(error){
        // Undo itself failed. Redo the known states, retaining the journal if
        // recovery has an external conflict or an uncertain intermediate state.
        const current=await history.revertById(preparedSession.id)
        if(current){
          try{await executeRollback(current,true,true,(state,inflight)=>history.markRollback(current.id,state,inflight),target=>shell.trashItem(target),false,(root,previous,created)=>history.refreshRecreatedParent(current.id,root,previous,created));await history.clearRollback(current.id)}
          catch{const latest=await history.revertStatus(current.id);if(latest)await history.markRollback(latest.id,'blocked',latest.inflight)}
        }
        throw error
      }
      verifiedPreviews.add(preparedSession.id)
      return publicRevert({...preparedSession,state:'preview'})
    }finally{
      if(!event.sender.isDestroyed()){
        if(guardId)event.sender.send('tidecode:ai:mutation-guard-release',guardId)
        if(session&&session.changes.length)await notifyChanged(event.sender,source.projectId,affectedPaths(session))
      }
      mutatingProjects.delete(source.projectId)
    }
  }))
  handle('redo-revert',async(event,id)=>trackRollback(async()=>{
    if(!validId(id))throw new Error('Invalid revert session.')
    await recovery
    const session=await history.revertById(id)
    if(!session)return
    if(otherLiveOwner(session)||!await history.claimRollback(id))throw new Error('This revert is active in another TideCode process.')
    try{await runRollback({...session,ownerPid:process.pid},true,session.state!=='preview',event.sender)}
    catch(error){
      const current=await history.revertStatus(id)
      // A refused editor guard or preflight has not modified the workspace.
      // Preserve the stable preview so the user can resolve and retry.
      if(current&&current.state!=='preview'){
        forgetPreview(id);await history.markRollback(current.id,'blocked',current.inflight)
      }
      throw error
    }
  }))
  handle('read-tool-diff',async(_event,runId,receiptId,relative)=>{
    if(!validId(runId)||!validId(receiptId)||typeof relative!=='string'||relative.length>4096)throw new Error('Invalid change reference.')
    return history.readToolDiff(runId,receiptId,relative)
  })
  handle('follow-ups', async()=>history.followUps())
  handle('remove-follow-up',async(_event,id)=>{
    if(!validId(id))throw new Error('Invalid pending message.')
    await history.removeFollowUp(id)
  })
  handle('move-follow-up',async(_event,id,beforeId)=>{
    if(!validId(id)||(beforeId!==null&&!validId(beforeId)))throw new Error('Invalid pending message order.')
    await history.moveFollowUp(id,beforeId)
  })
  handle('enqueue-follow-up',async(event,runId,raw)=>{
    const run=validId(runId)?runs.get(runId):undefined
    const input=raw as Parameters<import('../../src/shared/ai').AiBridge['enqueueFollowUp']>[1]
    if(closing||!run||run.owner!==event.sender||run.controller.signal.aborted||!input||!validId(input.id)||
      typeof input.text!=='string'||!input.text.trim()||input.text.length>2_000_000||!['queue','steer'].includes(input.behavior)||
      (input.approvalMode!==undefined&&!approvalModes.includes(input.approvalMode))||
      (input.serviceTier!==undefined&&!serviceTiers.includes(input.serviceTier))||
      (input.model!==undefined&&!validId(input.model))||(input.effort!==undefined&&(typeof input.effort!=='string'||input.effort.length>32)))throw new Error('Invalid follow-up message.')
    const draft=validateChatDraft(input.draft,input.text)
    if(!draft)throw new Error('Invalid follow-up draft.')
    await run.ready
    const queued=input.behavior==='queue'
    const entry:FollowUpEntry={id:input.id,runId:run.start.id,threadId:run.threadId,projectId:run.start.projectId,text:input.text,draft,behavior:input.behavior,profileId:run.profileId,
      model:queued?(input.model??run.start.model):run.start.model,effort:queued&&input.model?input.effort:run.start.effort,approvalMode:queued?(input.approvalMode??run.start.approvalMode??'Manual'):(run.start.approvalMode??'Manual'),
      serviceTier:(queued&&input.model||input.model===run.start.model)?(input.serviceTier??'standard'):(run.start.serviceTier??'standard'),
      contextCompaction:checkedCompaction(input.contextCompaction??run.start.contextCompaction)}
    const canonical=await absoluteMentionText({...run.start,text:entry.text,draft},rootForProject,(id,alias)=>history.validateAttachment(id,alias))
    if(run.controller.signal.aborted)throw new Error('Response stopped before the follow-up was queued.')
    await history.enqueueFollowUp(entry,canonical.text)
    return entry
  })
  handle('start', async (event, input) => {
    if (closing || stoppingWork) throw new Error('TideCode is stopping active work.')
    const start = input as ChatStartRequest
    if (!start || !validId(start.id) || !validId(start.threadId) || !validId(start.projectId) || !validId(start.profileId) || !validId(start.model) || typeof start.title !== 'string' || !start.title.trim() || start.title.length > 500 || typeof start.text !== 'string' || !start.text.trim() || start.text.length > 2_000_000 || (start.effort !== undefined && typeof start.effort !== 'string') || runs.has(start.id) || [...runs.values()].some(run => run.threadId === start.threadId)) throw new Error('Invalid chat request.')
    if(start.approvalMode!==undefined&&!approvalModes.includes(start.approvalMode))throw new Error('Invalid approval mode.')
    if(start.serviceTier!==undefined&&!serviceTiers.includes(start.serviceTier))throw new Error('Invalid service tier.')
    start.contextCompaction=checkedCompaction(start.contextCompaction)
    if(start.followUpId!==undefined&&(!validId(start.followUpId)||start.replace||start.switchFromProfileId))throw new Error('Invalid queued message.')
    // Reserve synchronously: a Stop click can arrive while SQLite is opening,
    // and must be seen even before the user's turn has reached disk.
    const owner = event.sender, controller = new AbortController()
    if (start.switchFromProfileId !== undefined && !validId(start.switchFromProfileId)) throw new Error('Invalid provider switch.')
    const run: { owner:WebContents;controller:AbortController;profileId:string;threadId:string;withdrawEmpty:boolean | 'before-output';start:ChatStartRequest;ready?:Promise<unknown> } = { owner, controller, profileId: start.profileId, threadId: start.threadId, withdrawEmpty: false,start }
    runs.set(start.id, run)
    const cancel = () => controller.abort()
    owner.once('destroyed', cancel); owner.once('render-process-gone', cancel); owner.on('did-navigate',cancel)
    if (owner.isDestroyed()) cancel()
    function cleanup() {
      runs.delete(start.id); owner.removeListener('destroyed', cancel); owner.removeListener('render-process-gone',cancel); owner.removeListener('did-navigate',cancel)
    }
    const getConnection = async () => {
      const connection = await resolveConnection(start.profileId, start.model, start.effort, true)
      if (start.serviceTier === 'fast' && (connection.kind !== 'chatgpt' || !supportsFastTier(start.model)))
        throw new Error('Fast service tier is unavailable for the selected model. Choose Standard.')
      return connection
    }
    let connectionBeforeReplacement: Awaited<ReturnType<typeof getConnection>> | undefined
    let canonicalText = start.text
    const codeModeHistory: ModelMessage[] = []
    const prepare = (async () => {
      await recovery
      const peers=await history.projectRevertStatuses(start.projectId)
      const pending=peers.find(item=>item.threadId===start.threadId)
      const finalizing=!!(pending&&start.replace&&pending.id===start.replace.revertId&&pending.threadId===start.threadId&&pending.turnId===start.replace.turnId&&pending.tailId===start.replace.expectedTailId)
      if((pending&&!finalizing)||peers.some(item=>item.state!=='preview'||item.inflight!==null||item.ownerPid!==process.pid||!verifiedPreviews.has(item.id)))
        throw new Error('Resolve the pending workspace revert before sending another message.')
      const canonical = await absoluteMentionText(start, rootForProject,(id,alias)=>history.validateAttachment(id,alias))
      canonicalText = canonical.text
      // Check account/model access before committing destructive conversation
      // replacement. Ordinary sends still persist immediately.
      if (start.replace || start.switchFromProfileId || start.followUpId) {
        connectionBeforeReplacement = await untilCancelled(getConnection(), controller.signal)
        controller.signal.throwIfAborted()
      }
      if(!pending||!finalizing)return history.begin({...start,draft:canonical.draft},start.replace||start.switchFromProfileId||start.followUpId?controller.signal:undefined,canonicalText,codeModeHistory)
      if(mutatingProjects.size>0)throw new Error('Another project change is running.')
      mutatingProjects.add(start.projectId)
      let guardId:string|undefined
      try{
        const summary = await history.revertSummary(pending.id)
        if (!summary || summary.projectId !== start.projectId || summary.threadId !== pending.threadId ||
            summary.turnId !== pending.turnId || summary.tailId !== pending.tailId || summary.state !== 'preview' ||
            summary.inflight !== null || summary.ownerPid !== process.pid || !verifiedPreviews.has(pending.id))
          throw new Error('The revert preview changed.')
        guardId=await guardPaths(owner,start.projectId,summary.paths.map(change=>rollbackDisplayPath(change)),true,controller.signal)
        if(summary.root){
          if(path.relative(summary.root,await rootForProject(start.projectId))!=='')throw new Error('The project location changed.')
          // Resend finalizes the preview; newer workspace edits are preserved.
        }
        const messages=await history.begin({...start,draft:canonical.draft},controller.signal,canonicalText,codeModeHistory)
        forgetPreview(pending.id)
        return messages
      }finally{
        if(guardId&&!owner.isDestroyed())owner.send('tidecode:ai:mutation-guard-release',guardId)
        mutatingProjects.delete(start.projectId)
      }
    })()
    run.ready=prepare;pendingStarts.add(prepare)
    let messages: AiTextMessage[]
    try { messages = await prepare }
    catch (error) { cleanup(); throw error }
    finally { pendingStarts.delete(prepare) }
    const request: AiRunRequest = { id: start.id, profileId: start.profileId, model: start.model, effort: start.effort, serviceTier: start.serviceTier, messages, codeModeHistory, terminalEnabled:process.platform==='win32', codeModeExample: await history.threadExample(start.threadId) }
    const deliver = (part: AiRunEvent) => { if (!owner.isDestroyed() && owner.mainFrame.url === url) owner.send('tidecode:ai:run-event', part) }
    let contextEstimate: AiContextEstimate | undefined
    const retainedMutationLabels:string[]=[]
    let reasoningSegments:ReasoningSegment[]=[], textSegments:AssistantTextSegment[]=[], receiptCount=0
    let dispatchedTool = false
    let text = '', reasoning = '', textAt: number | null = null, thinkingAt: number | null = null
    let timer: ReturnType<typeof setTimeout> | undefined, checkpoint = Promise.resolve(), checkpointFailed = false
    let withdrawal: { removed: boolean; threadRemoved: boolean } | undefined
    function save(terminal?: Extract<AiRunEvent,{ type: 'completed' | 'cancelled' | 'error' }>) {
      if(terminal)reasoningSegments=advanceReasoning(reasoningSegments,terminal,reasoning.length,receiptCount,Date.now())
      const snapshot = { text, reasoning, reasoningSegments, textSegments, textAt, thinkingAt, contextEstimate }
      checkpoint = checkpoint.then(async () => {
        const canWithdraw = !checkpointFailed && terminal?.type === 'cancelled' && !start.replace && !snapshot.text
        const beforeOutput = !start.switchFromProfileId && !dispatchedTool && !snapshot.reasoning && !receiptCount
        const withdrawalMode = canWithdraw && (run.withdrawEmpty === true || beforeOutput) ? run.withdrawEmpty : false
        const result = await history.checkpoint(request.id,snapshot.text,snapshot.reasoning,snapshot.textAt,snapshot.thinkingAt,terminal,
          withdrawalMode, snapshot.contextEstimate,snapshot.reasoningSegments,snapshot.textSegments)
        if (result.removed) withdrawal = result
      }).catch(() => { checkpointFailed = true; controller.abort() })
      return checkpoint
    }
    function emit(part: AiRunEvent) {
      const at=Date.now()
      textSegments=advanceAssistantText(textSegments,part,text.length,receiptCount,reasoningSegments.length)
      reasoningSegments=advanceReasoning(reasoningSegments,part,reasoning.length,receiptCount,at)
      if (part.type === 'text') { text += part.delta; textAt ??= at }
      else if (part.type === 'reasoning') { reasoning += part.delta; thinkingAt ??= at }
      else if (part.type === 'context') {if(!part.provisional)contextEstimate=part.estimate}
      else if (part.type === 'tool') {
        receiptCount+=part.receipts.length
        for(const receipt of part.receipts)if(receipt.kind==='mutation')retainedMutationLabels.push(receipt.label)
      }
      else if (part.type !== 'working' && part.type !== 'compacting' && part.type !== 'approval' && part.type !== 'approval-cleared') return
      if (!timer) timer = setTimeout(() => { timer = undefined; void save() }, 1000)
      deliver({...part,at})
    }
    const task = (async () => {
      let result: Extract<AiRunEvent,{ type: 'completed' | 'cancelled' | 'error' }>
      try {
        if (!start.contextCompaction?.enabled && (messages.length > 500 || messages.reduce((size,m) => size + m.content.length,0) > 2_000_000)) throw new Error('Conversation is too large for the current request limit.')
        controller.signal.throwIfAborted()
        const connection = connectionBeforeReplacement ?? await untilCancelled(getConnection(), controller.signal)
        controller.signal.throwIfAborted()
        // Persist each outcome immediately, but publish concurrent outcomes as a
        // single activity update. Sequential dispatches still flush individually.
        let activeDispatches=0
        let pendingReceipts:WorkspaceToolReceipt[]=[]
        const flushReceipts=()=>{
          if(activeDispatches||!pendingReceipts.length)return
          const receipts=pendingReceipts;pendingReceipts=[]
          emit({id:request.id,type:'tool',receipts})
        }
        const publishReceipt=(value:WorkspaceToolReceipt)=>{pendingReceipts.push(value);flushReceipts()}
        const receipt=async(value:WorkspaceToolReceipt)=>{
          await history.appendToolReceipt(request.id,value)
          publishReceipt(value)
        }
        const ask=async(proposal:MutationPreview,signal:AbortSignal)=>{
          signal.throwIfAborted()
          if(reviews.has(request.id))throw new Error('Another approval is pending.')
          let abort:()=>void=()=>undefined
          try{
            return await new Promise<boolean>((resolve,reject)=>{
              abort=()=>reject(signal.reason)
              reviews.set(request.id,{owner,proposalId:proposal.id,resolve})
              signal.addEventListener('abort',abort,{once:true})
              if(signal.aborted){abort();return}
              emit({id:request.id,type:'approval',proposal})
            })
          }finally{
            signal.removeEventListener('abort',abort);reviews.delete(request.id)
            emit({id:request.id,type:'approval-cleared',proposalId:proposal.id})
          }
        }
        const checkDraft=(prepared:PreparedMutation,signal:AbortSignal)=>guardPaths(owner,start.projectId,
          [prepared.preview.path,...prepared.preview.files.map(file=>file.path)],!!prepared.preview.folder,signal)
        const apply=async(prepared:PreparedMutation,signal:AbortSignal)=>{
          signal.throwIfAborted()
          if(mutatingProjects.size>0)throw new WorkspaceAccessError('Another project change is running. Retry after it finishes.')
          mutatingProjects.add(start.projectId)
          let guardId:string|undefined
          try{
            const currentWorkspace=await workspaceRoot(start.projectId)
            if(prepared.workspaceRoot!==currentWorkspace)throw new WorkspaceAccessError('The project location changed.')
            const internalPath=prepared.relative??prepared.preview.path
            const target=absoluteToolPath(prepared.root,internalPath)
            protectedMutationPath(target,currentWorkspace)
            // Do not delete/mutate another registered project's root or ancestor.
            if(listProjectRoots&&(await listProjectRoots()).some(p=>insidePath(target,p.root)))throw new WorkspaceAccessError('A saved project root or ancestor cannot be modified by file tools.')
            const peers=await history.projectRevertStatuses(start.projectId)
            if(peers.some(item=>item.state!=='preview'||item.inflight!==null||item.ownerPid!==process.pid||!verifiedPreviews.has(item.id)||item.threadId===start.threadId))
              throw new WorkspaceAccessError('Resolve the pending workspace revert before modifying files.')
            guardId=await checkDraft(prepared,signal)
            signal.throwIfAborted()
            const success=appliedReceipt(prepared.preview)
            const original=await captureSnapshot(prepared.root,internalPath,signal)
            if(prepared.preview.kind!=='delete' && snapshotHash(original)!==prepared.beforeHash)throw new WorkspaceAccessError('The file changed since preparation.')
            await history.beginMutation(request.id,prepared.root,prepared.preview,prepared.beforeHash,prepared.afterHash,success,original)
            let applied:Awaited<ReturnType<PreparedMutation['apply']>>
            let after:Awaited<ReturnType<typeof captureSnapshot>>
            try{
              applied=await prepared.apply(signal)
              after=await captureSnapshot(prepared.root,internalPath)
              if(snapshotHash(after)!==prepared.afterHash)throw new WorkspaceAccessError('Post-operation bytes could not be confirmed.')
              if(applied.createdParents?.length)after[0].createdParents=applied.createdParents

            }catch(error){
              let detail=workspaceErrorMessage(error,'The operation could not be completed. Inspect the target before retrying.')
              let state:'unchanged'|'uncertain'='uncertain'
              if(prepared.preview.kind!=='delete'){
                try{
                  const current=createHash('sha256').update((await readProjectBytes(prepared.root,internalPath)).bytes).digest('hex')
                  if(current===prepared.beforeHash)state='unchanged'
                  else if(current===prepared.afterHash)detail+=' The current bytes match the proposal; verify the file before retrying.'
                }catch(readError){if((readError as NodeJS.ErrnoException)?.code==='ENOENT'&&prepared.beforeHash===null)state='unchanged'}
              }
              const failure:WorkspaceToolReceipt={id:prepared.preview.id,kind:'error',label:'Change not confirmed: '+prepared.preview.path,message:detail}
              await history.finishMutation(request.id,prepared.preview.id,state,failure)
              publishReceipt(failure)
              if(signal.aborted)throw signal.reason
              return {status:'error',code:'MUTATION_NOT_CONFIRMED',message:detail}
            }
            // Once publication has succeeded, save the real receipt even if Stop
            // arrived meanwhile. The worker has no authority to undo it.
            await history.finishMutation(request.id,prepared.preview.id,applied.changed?'applied':'unchanged',applied.changed?success:undefined,after)
            if(applied.changed){
              publishReceipt(success)
              if(!owner.isDestroyed())await notifyChanged(owner,start.projectId,[prepared.preview.path,...prepared.preview.files.map(file=>file.path),...(applied.createdParents??[]).map(parent=>path.isAbsolute(prepared.preview.path)?absoluteToolPath(prepared.root,parent.path):parent.path)])
            }
            return {status:applied.changed?'applied':'unchanged',path:prepared.preview.path,revision:applied.revision}
          }finally{if(guardId&&!owner.isDestroyed())owner.send('tidecode:ai:mutation-guard-release',guardId);mutatingProjects.delete(start.projectId)}
        }
        const [{ runCodeMode }, { createWorkspaceRegistry }] = await Promise.all([import('./codeMode/loop'), import('./codeMode/registry')])
        controller.signal.throwIfAborted()
        const discoveryBudget=Math.min(8192,Math.max(768,Math.floor(connection.context/(connection.kind==='custom'?4:2))))
        observeTerminalOwner(owner)
        const terminal=request.terminalEnabled?{manager:terminals,scope:{owner,threadId:start.threadId,projectId:start.projectId,profileId:start.profileId,runId:start.id}}:undefined
        const registry=createWorkspaceRegistry(()=>workspaceRoot(start.projectId),receipt,{mode:start.approvalMode??'Manual',ask,apply,recycle:target=>shell.trashItem(target)},discoveryBudget,(alias,signal)=>history.readAttachment(start.threadId,alias,signal),terminal,mcp,skills)
        const dispatch:typeof registry.dispatch=async(...args)=>{
          dispatchedTool = true
          activeDispatches++
          try{return await registry.dispatch(...args)}
          finally{activeDispatches--;flushReceipts()}
        }
        // Hidden preflight uses the actual registry List and guarded Read, but no
        // receipt callback and no mutation capabilities. Do not persist the
        // app-generated tool call records as genuine model activity.
        const instructionRoot=await workspaceRoot(start.projectId)
        const hiddenRegistry=createWorkspaceRegistry(async()=>instructionRoot,undefined,{
          mode:'Manual',ask:async()=>{throw new Error('Preflight cannot request approval.')},
          apply:async()=>{throw new Error('Preflight cannot write files.')},
          recycle:async()=>{throw new Error('Preflight cannot delete files.')},
        },discoveryBudget,undefined,terminal,undefined,skills)
        const catalog=await listPreflight(hiddenRegistry.dispatch,Boolean(terminal),controller.signal,!!skills)
        const instructions=await instructionCache.read(start.threadId,instructionRoot,controller.signal)
        if(instructionRoot!==await workspaceRoot(start.projectId))throw new WorkspaceAccessError('The project location changed while reading workspace instructions.')
        controller.signal.throwIfAborted()
        const preflight=await history.prepareProviderPreflight(request.id,catalog,instructions,instructionRoot!==null)
        request.codeModePreflight=preflight.initial
        codeModeHistory.push(...preflight.update)
        controller.signal.throwIfAborted()
        const compactionSettings=start.contextCompaction
        const summarySelection=compactionSettings?.model??{profileId:start.profileId,modelId:start.model,effort:start.effort??''}
        let summaryConnection: Awaited<ReturnType<typeof resolveConnection>> | undefined
        const compaction=compactionSettings?.enabled?{
          settings:compactionSettings, model:summarySelection.modelId,
          ...(summarySelection.profileId===start.profileId&&summarySelection.modelId===start.model?{reusePrefix:{effort:summarySelection.effort||undefined}}:{}),
          summarize:async(olderHistory:ModelMessage[],signal:AbortSignal,maxSummaryTokens=1400)=>{
            summaryConnection??=compactionSettings.model?await untilCancelled(resolveConnection(summarySelection.profileId,summarySelection.modelId,summarySelection.effort,false),signal):connection
            const selected=summaryConnection
            return generateContextSummary(request.id,summarySelection,olderHistory,selected.context,
              selected.kind==='custom'?selected.model.maxOutputTokens:undefined,maxSummaryTokens,signal,
              (summaryRequest,summarySignal,summaryEmit)=>selected.kind==='custom'
                ? import('./providers/custom/client').then(module=>module.streamCustomChat(selected.profile,selected.model,summaryRequest,summarySignal,summaryEmit))
                : import('./providers/chatgpt/client').then(module=>module.streamChat(selected.token,summaryRequest,summarySignal,summaryEmit)))
          },
          save:async(projectedHistory:ModelMessage[],stepCount:number,marker:import('../../src/shared/contextCompaction').CompactionReceipt,estimate:AiContextEstimate)=>{
            controller.signal.throwIfAborted()
            // Flush older delayed UI context writes before the atomic checkpoint;
            // they must not overwrite its newly measured compacted occupancy.
            if(timer){clearTimeout(timer);timer=undefined}
            await save()
            controller.signal.throwIfAborted()
            await history.saveCompaction(request.id,request.profileId,stepCount,projectedHistory,marker,estimate)
            contextEstimate=estimate
            publishReceipt(marker)
          },
        }:undefined
        const usage = await runCodeMode(request, connection.context, connection.kind === 'custom', controller.signal, emit, dispatch,
          async (stepRequest, signal, deliverStep, step) => connection.kind === 'custom'
            ? (await import('./providers/custom/client')).streamCustomChat(connection.profile, connection.model, stepRequest, signal, deliverStep, fetch, step)
            : (await import('./providers/chatgpt/client')).streamChat(connection.token, stepRequest, signal, deliverStep, fetch, step),
          providerMessages => history.saveProviderHistory(request.id, request.profileId, providerMessages),
          async()=>history.prioritizeSteering(request.id,controller.signal),{
            saveImage:(bytes,mediaType,signal)=>history.saveReadImage(start.threadId,bytes,mediaType,signal),
            readImage:(id,signal)=>history.readReadImage(start.threadId,id,signal),
          },{...(connection.kind==='custom'&&connection.profile.preset==='deepseek'?{maxOutputTokens:connection.model.maxOutputTokens,multipartToolImages:true}:{}),compaction})
        // If no tool boundary remained, the steering message still becomes
        // the next actual turn rather than being silently left behind.
        const steered=await history.prioritizeSteering(request.id,controller.signal)
        result = { id: request.id, type: 'completed', usage, ...(steered?{steered:true}:{}) }
      } catch (error) {
        result = controller.signal.aborted ? { id: request.id, type: 'cancelled' } : { id: request.id, type: 'error', message: safeError(error) }
      } finally { if (timer) clearTimeout(timer) }
      if (checkpointFailed) result = { id: request.id, type: 'error', message: 'Chat history could not be saved.' }
      if(result.type!=='completed'){
        await terminals.stopMatching(scope=>scope.runId===start.id)
        if(contextEstimate&&retainedMutationLabels.length){
          // Cancelled turns replay an explicit receipt advisory, even if an
          // interrupted tool batch cannot be included in provider history.
          const extra=estimateTokens(JSON.stringify({role:'assistant',content:'Recorded workspace operations before the interrupted response (do not replay): '+retainedMutationLabels.join('; ')}))
          contextEstimate={...contextEstimate,usedTokens:contextEstimate.usedTokens+extra,conversationTokens:contextEstimate.conversationTokens+extra}
          deliver({id:request.id,type:'context',estimate:contextEstimate})
        }
      }
      await save(result)
      if (checkpointFailed) result = { id: request.id, type: 'error', message: 'Chat history could not be saved.' }
      try {
        if (!checkpointFailed && withdrawal?.removed) deliver({ id: request.id, type: 'withdrawn', threadId: start.threadId, threadRemoved: withdrawal.threadRemoved })
        else deliver(result)
      } finally { cleanup() }
    })()
    pendingRuns.add(task); void task.finally(() => pendingRuns.delete(task)).catch(() => undefined)
    return { text: canonicalText, codeModeExample: request.codeModeExample }
  })
  handle('cancel', async (event, id, withdrawEmpty) => {
    if (withdrawEmpty !== undefined && typeof withdrawEmpty !== 'boolean' && withdrawEmpty !== 'before-output') throw new Error('Invalid cancellation.')
    const run = typeof id === 'string' ? runs.get(id) : undefined
    if (!run || run.owner !== event.sender || run.controller.signal.aborted) return
    run.withdrawEmpty = withdrawEmpty === 'before-output' ? withdrawEmpty : withdrawEmpty === true
    run.controller.abort()
    await terminals.stopMatching(scope=>scope.runId===id)
  })
  return {
    stopWork,
    async close() {
      closing = true
      catalogRefresh?.controller.abort()
      for (const refresh of customRefreshes.values()) refresh.controller.abort()
      pendingSignIn?.abort()
      const stopping = stopWork()
      await serial
      await stopping
      await terminals.close()
      unsubscribeTerminalStatus()
      await recovery
      await Promise.allSettled([...rollbackTasks])
      await flushRevertDrafts()
      if(pendingDrafts.size)await flushRevertDrafts()
    },
  }
}
