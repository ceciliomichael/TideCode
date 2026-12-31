import type { WorkspaceResult } from './projectWorkspace'

export interface TerminalSize {
  columns: number
  rows: number
}

export type TerminalPhase = 'starting' | 'running' | 'ended' | 'error'

export const terminalLimits = {
  minColumns: 2,
  maxColumns: 400,
  minRows: 2,
  maxRows: 200,
  maxInput: 16_384,
}

export type TerminalUpdate =
  | { sessionId: string; type: 'output'; sequence: number; data: string }
  | { sessionId: string; type: 'exit'; code: number }
  | { sessionId: string; type: 'error'; message: string }

export type TerminalProjectUpdate = TerminalUpdate & { projectId: string }

export interface TerminalWorkspaceBridge {
  open: (projectId: string, size: TerminalSize, requestId: string) => Promise<WorkspaceResult<string>>
  ready: (projectId: string, sessionId: string) => Promise<WorkspaceResult<void>>
  input: (projectId: string, sessionId: string, data: string) => Promise<WorkspaceResult<void>>
  resize: (projectId: string, sessionId: string, size: TerminalSize) => Promise<WorkspaceResult<void>>
  acknowledge: (projectId: string, sessionId: string, sequence: number) => Promise<WorkspaceResult<void>>
  end: (projectId: string, sessionId: string) => Promise<WorkspaceResult<void>>
  onUpdate: (receive: (update: TerminalProjectUpdate) => void) => () => void
}
