import type { AiResult } from './ai'
import type { ComposerDraft } from './composerMentions'

export interface ChatThreadMetadata {
  id: string; title: string; projectId: string; updatedAt: number; providerProfileId: string; pinned: boolean; archived: boolean
}
export interface StoredChatMessage {
  role: 'user' | 'assistant'; text: string
  turnId?: string
  draft?: ComposerDraft
  live?: { id: string; status: 'running' | 'completed' | 'cancelled' | 'error'; reasoning: string; reasoningSegments?: import('./reasoningTimeline').ReasoningSegment[]; model: string; startedAt: number; reasoningStartedAt?: number; firstTextAt?: number; finishedAt?: number; error?: string; contextEstimate?: import('./ai').AiContextEstimate; toolReceipts?: import('./ai').WorkspaceToolReceipt[]; usage?: { inputTokens: number; outputTokens: number } }
}
export interface ChatStartRequest {
  id: string; threadId: string; projectId: string; title: string; profileId: string; model: string; effort?: string; text: string
  draft?: ComposerDraft
  approvalMode?: import('./ai').ApprovalMode
  /** Original thread provider, supplied only after explicit transfer confirmation. */
  switchFromProfileId?: string
  replace?: { turnId: string; expectedTailId: string; revertId?: string }
}
export type ChatThreadPatch = { title: string } | { pinned: boolean } | { archived: boolean }
export interface ChatHistoryBridge {
  list(): Promise<AiResult<ChatThreadMetadata[]>>
  read(id: string): Promise<AiResult<StoredChatMessage[]>>
  branch(id: string, turnId: string): Promise<AiResult<ChatThreadMetadata>>
  update(id: string, patch: ChatThreadPatch): Promise<AiResult<ChatThreadMetadata>>
  deleteArchived(id: string): Promise<AiResult<void>>
}
