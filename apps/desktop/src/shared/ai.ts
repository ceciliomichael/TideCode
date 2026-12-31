import type { CustomProvider, CustomProviderInput, CustomReasoningDraft, ReasoningType, ProviderPreset } from './customProviders'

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
export const serviceTiers = ['standard', 'fast'] as const
export type ServiceTier = typeof serviceTiers[number]
export interface AiModel {
  id: string; name: string; efforts: string[]; enabled: boolean
  contextWindowTokens?: number
  supportsFastTier?: boolean
  profileId?: string; providerKind?: 'custom'; providerPreset?: ProviderPreset; providerName?: string; defaultEffort?: string; reasoningMode?: ReasoningType
}
export const aiModelKey = (model: Pick<AiModel,'id'|'profileId'|'providerKind'>) =>
  model.providerKind === 'custom' ? model.profileId + ':' + model.id : model.id
export interface AiProfile { id: string; label: string; email?: string; connected: boolean; planEnabled: boolean }
export interface AiProviderState { profiles: AiProfile[]; activeId?: string; models: AiModel[]; customProviders?: CustomProvider[] }
export interface AiTextMessage { role: 'user' | 'assistant'; content: string }
export interface AiRunRequest { id: string; profileId: string; model: string; effort?: string; serviceTier?: ServiceTier; messages: AiTextMessage[]; system?: string; terminalEnabled?:boolean; task?: true; taskOutputTokens?:number; codeModeHistory?: import('ai').ModelMessage[]; codeModeExample?: import('./codeModePrompt').CodeModeExample; codeModePreflight?: import('ai').ModelMessage[] }
export interface AiContextEstimate { usedTokens: number; conversationTokens: number; systemTokens: number; preflightTokens?: number; contextWindowTokens?: number; characterEstimate?: true; canonicalSystemEstimate?: true; compacted?: true }
export interface WorkspaceDiff { filename: string; oldContent: string; newContent: string; status: 'modified' | 'added' | 'deleted' }
export interface MutationFile { path: string; binary?: boolean; addedLines: number; removedLines: number }
export interface MutationPreview {
  id: string; kind: 'edit' | 'create' | 'delete' | 'inspect' | 'command' | 'mcp'; path: string; folder?: boolean; summary: string; command?: string
  files: MutationFile[]; diffs: WorkspaceDiff[]
}
export interface MutationGuardRequest { id: string; projectId: string; paths: string[]; targets?: {projectId:string;paths:string[]}[]; folder: boolean; batch?: boolean }
export interface ReadImageMetadata { kind:'image'; path:string; mediaType:string; width:number; height:number; byteLength:number }
export interface DiscoveryReceiptEntry { name: string; usage?: string; signature?: string; inputSchema?: Record<string,unknown>; category?: string; parameters?: Record<string, string | undefined>; description?: string; result?: string; example?: import('./codeModePrompt').CodeModeInput }
export interface TerminalToolResult { id:string; status:'starting'|'running'|'exited'|'stopped'|'failed'; exitCode:number|null; shell:string; cwd:string; shellNotice?:string; screen?:string; output:{stream:'stdout'|'stderr';text:string}[]; nextCursor:string; hasMore:boolean; truncated:boolean }
export interface TerminalLiveStatus { status: TerminalToolResult['status'] | 'unavailable'; exitCode: number | null }
export interface TerminalStatusEvent extends TerminalLiveStatus { threadId: string; id: string }
export type WorkspaceToolReceipt = { id: string; label: string; limited?: boolean } & (
  ReadImageMetadata |
  import('./contextCompaction').CompactionReceipt |
  { kind: 'steer'; text: string; draft: import('./composerMentions').ComposerDraft } |
  { kind: 'discovery'; entries: DiscoveryReceiptEntry[] } |
  { kind:'skill-list'; skills:{name:string;description:string;path?:string;totalLines?:number}[] } |
  { kind:'skill-loaded'; name:string;path:string;instructions:string } |
  { kind: 'read'; path: string; startLine: number; endLine: number; text: string } |
  { kind: 'list'; path: string; entries: string[]; lineCounts?: Record<string,number> } |
  { kind: 'search'; summary: string; matches: { path: string; line?: number; text?: string }[] } |
  { kind: 'error'; message: string; internalDiscovery?:true } |
  { kind: 'mutation'; action: 'edit' | 'create' | 'delete'; path: string; folder?: boolean; files: MutationFile[]; addedLines: number; removedLines: number } |
  { kind:'terminal'; process:TerminalToolResult; command?:string } |
  { kind:'mcp'; server:string; tool:string; status:string; output:string; format?:'markdown' } |
  { kind: 'denied'; message: string }
)
export type AiRunEvent = ({ id: string; type: 'text' | 'reasoning'; delta: string }
  | { id: string; type: 'working' }
  | { id: string; type: 'compacting' }
  | { id: string; type: 'context'; estimate: AiContextEstimate; provisional?: true }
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
  previewSystemContext(projectId:string,threadId:string,beforeTurnId?:string,includeHistory?:boolean):Promise<AiResult<{systemTokens:number;preflightTokens:number;conversationTokens?:number;compacted?:true}>>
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
  enqueueFollowUp(runId: string, input: {id:string;text:string;draft:import('./composerMentions').ComposerDraft;behavior:'queue'|'steer';model?:string;effort?:string;approvalMode?:ApprovalMode;serviceTier?:ServiceTier;contextCompaction?:import('./contextCompaction').ContextCompactionSettings}): Promise<AiResult<import('./chatHistory').FollowUpEntry>>
  removeFollowUp(id:string):Promise<AiResult<void>>
  moveFollowUp(id:string,beforeId:string|null):Promise<AiResult<void>>
  cancel(id: string, withdrawEmpty?: boolean | 'before-output'): Promise<AiResult<void>>
  previewRevert(threadId:string,turnId:string,tailId:string,draft?:import('./composerMentions').ComposerDraft):Promise<AiResult<RevertPreview>>
  saveRevertDraft(id:string,draft:import('./composerMentions').ComposerDraft):Promise<AiResult<void>>
  redoRevert(id:string):Promise<AiResult<void>>
  pendingReverts():Promise<AiResult<RevertPreview[]>>
  terminalStatus(threadId:string,id:string):Promise<AiResult<TerminalLiveStatus>>
  onTerminalStatus(receive:(event:TerminalStatusEvent)=>void):()=>void
  terminateTerminal(threadId:string,id:string):Promise<AiResult<Pick<TerminalToolResult,'status'|'exitCode'>>>
  decideApproval(runId: string, proposalId: string, decision: 'approved' | 'denied'): Promise<AiResult<void>>
  onMutationGuardRelease(receive:(id:string)=>void):()=>void
  onMutationGuard(receive: (request: MutationGuardRequest) => boolean): () => void
  onWorkspaceChanged(receive: (projectId: string, paths: string[]) => void): () => void
  readToolDiff(runId: string, receiptId: string, path: string): Promise<AiResult<WorkspaceDiff>>
  onRunEvent(receive: (event: AiRunEvent) => void): () => void
}
