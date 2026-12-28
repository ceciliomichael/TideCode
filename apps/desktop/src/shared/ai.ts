import type { CustomProvider, CustomProviderInput, CustomReasoningDraft, ReasoningType } from './customProviders'

export function formatReasoningEffort(effort: string): string {
  return !effort ? 'Default' : effort === 'xhigh' ? 'Extra High' : /^\d+$/.test(effort) ? Number(effort).toLocaleString('en-US') + ' tokens' : effort.charAt(0).toUpperCase() + effort.slice(1)
}
export interface AiModelSelection { model: string; effort: string }
export interface AiTaskModelSelection { profileId: string; modelId: string; effort: string }
export const gitTaskContextLimit = 32_768
export interface GitMessageRequest {
  id: string; projectId: string; version: string; branch: string; selection: AiTaskModelSelection
}
export const approvalModes = ['Manual', 'Approve for me', 'Full access'] as const
export type ApprovalMode = typeof approvalModes[number]
export interface AiModel {
  id: string; name: string; efforts: string[]; enabled: boolean
  contextWindowTokens?: number
  profileId?: string; providerKind?: 'custom'; providerName?: string; defaultEffort?: string; reasoningMode?: ReasoningType
}
export const aiModelKey = (model: Pick<AiModel,'id'|'profileId'|'providerKind'>) =>
  model.providerKind === 'custom' ? model.profileId + ':' + model.id : model.id
export interface AiProfile { id: string; label: string; email?: string; connected: boolean; planEnabled: boolean }
export interface AiProviderState { profiles: AiProfile[]; activeId?: string; models: AiModel[]; customProviders?: CustomProvider[] }
export interface AiTextMessage { role: 'user' | 'assistant'; content: string }
export interface AiRunRequest { id: string; profileId: string; model: string; effort?: string; messages: AiTextMessage[]; system?: string; task?: true; codeModeHistory?: import('ai').ModelMessage[]; codeModeExample?: import('./codeModePrompt').CodeModeExample }
export interface AiContextEstimate { usedTokens: number; conversationTokens: number; systemTokens: number; contextWindowTokens?: number }
export interface WorkspaceDiff { filename: string; oldContent: string; newContent: string; status: 'modified' | 'added' | 'deleted' }
export interface MutationFile { path: string; binary?: boolean; addedLines: number; removedLines: number }
export interface MutationPreview {
  id: string; kind: 'edit' | 'create' | 'delete' | 'inspect'; path: string; folder?: boolean; summary: string
  files: MutationFile[]; diffs: WorkspaceDiff[]
}
export interface MutationGuardRequest { id: string; projectId: string; paths: string[]; folder: boolean; batch?: boolean }
export interface ReadImageMetadata { kind:'image'; path:string; mediaType:string; width:number; height:number; byteLength:number }
export interface DiscoveryReceiptEntry { name: string; parameters?: Record<string, string | undefined>; description?: string }
export type WorkspaceToolReceipt = { id: string; label: string; limited?: boolean } & (
  ReadImageMetadata |
  { kind: 'steer'; text: string; draft: import('./composerMentions').ComposerDraft } |
  { kind: 'discovery'; entries: DiscoveryReceiptEntry[] } |
  { kind: 'read'; path: string; startLine: number; endLine: number; text: string } |
  { kind: 'list'; path: string; entries: string[] } |
  { kind: 'search'; summary: string; matches: { path: string; line?: number; text?: string }[] } |
  { kind: 'error'; message: string } |
  { kind: 'mutation'; action: 'edit' | 'create' | 'delete'; path: string; folder?: boolean; files: MutationFile[]; addedLines: number; removedLines: number } |
  { kind: 'denied'; message: string }
)
export type AiRunEvent = ({ id: string; type: 'text' | 'reasoning'; delta: string }
  | { id: string; type: 'working' }
  | { id: string; type: 'context'; estimate: AiContextEstimate }
  | { id: string; type: 'tool'; receipts: WorkspaceToolReceipt[] }
  | { id: string; type: 'approval'; proposal: MutationPreview }
  | { id: string; type: 'approval-cleared'; proposalId: string }
  | { id: string; type: 'completed'; steered?: true; usage?: { inputTokens: number; outputTokens: number } }
  | { id: string; type: 'cancelled' }
  | { id: string; type: 'withdrawn'; threadId: string; threadRemoved: boolean }
  | { id: string; type: 'error'; message: string }) & { at?: number }
export type AiResult<T> = { ok: true; value: T } | { ok: false; message: string }
export interface RevertPreview {
  id: string; threadId: string; turnId: string; tailId: string; projectId: string
  paths: string[]; state: 'undoing' | 'preview' | 'redoing' | 'blocked'
  resumable?: boolean
  draft?: import('./composerMentions').ComposerDraft
}
export interface AiBridge {
  state(): Promise<AiResult<AiProviderState>>
  signIn(profileId?: string): Promise<AiResult<AiProviderState>>
  cancelSignIn(): Promise<AiResult<void>>
  select(profileId: string): Promise<AiResult<AiProviderState>>
  disconnect(profileId: string): Promise<AiResult<AiProviderState>>
  refreshModels(): Promise<AiResult<AiProviderState>>
  setModelEnabled(modelId: string, enabled: boolean, profileId?: string): Promise<AiResult<AiProviderState>>
  saveCustomProvider(input: CustomProviderInput): Promise<AiResult<AiProviderState>>
  updateCustomModel(profileId: string, modelId: string, reasoning: CustomReasoningDraft, contextWindowTokens: number | null): Promise<AiResult<AiProviderState>>
  removeCustomProvider(id: string): Promise<AiResult<AiProviderState>>
  refreshCustomProvider(id: string): Promise<AiResult<AiProviderState>>
  manageUsage(): Promise<AiResult<void>>
  generateGitMessage(request: GitMessageRequest): Promise<AiResult<{ message: string }>>
  cancelGitMessage(id: string): Promise<AiResult<void>>
  start(request: import('./chatHistory').ChatStartRequest): Promise<AiResult<{ text: string; codeModeExample?: import('./codeModePrompt').CodeModeExample }>>
  followUps(): Promise<AiResult<import('./chatHistory').FollowUpEntry[]>>
  enqueueFollowUp(runId: string, input: {id:string;text:string;draft:import('./composerMentions').ComposerDraft;behavior:'queue'|'steer';model?:string;effort?:string;approvalMode?:ApprovalMode}): Promise<AiResult<import('./chatHistory').FollowUpEntry>>
  removeFollowUp(id:string):Promise<AiResult<void>>
  moveFollowUp(id:string,beforeId:string|null):Promise<AiResult<void>>
  cancel(id: string, withdrawEmpty?: boolean): Promise<AiResult<void>>
  previewRevert(threadId:string,turnId:string,tailId:string,draft?:import('./composerMentions').ComposerDraft):Promise<AiResult<RevertPreview>>
  saveRevertDraft(id:string,draft:import('./composerMentions').ComposerDraft):Promise<AiResult<void>>
  redoRevert(id:string):Promise<AiResult<void>>
  pendingReverts():Promise<AiResult<RevertPreview[]>>
  decideApproval(runId: string, proposalId: string, decision: 'approved' | 'denied'): Promise<AiResult<void>>
  onMutationGuardRelease(receive:(id:string)=>void):()=>void
  onMutationGuard(receive: (request: MutationGuardRequest) => boolean): () => void
  onWorkspaceChanged(receive: (projectId: string, paths: string[]) => void): () => void
  readToolDiff(runId: string, receiptId: string, path: string): Promise<AiResult<WorkspaceDiff>>
  onRunEvent(receive: (event: AiRunEvent) => void): () => void
}
