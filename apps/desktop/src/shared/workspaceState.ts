export type WorkspaceView = 'chat' | 'editor'
export type EditorSection = 'explorer' | 'search' | 'source-control' | null

export interface WorkspaceLayout {
  editorSection: EditorSection
  editorSidebarWidth: number
  editorChatOpen: boolean
  editorChatWidth: number | null
  chatSidebarOpen: boolean
  chatSidebarWidth: number
}

export interface ProjectTabs {
  projectId: string
  tabs: string[]
  active: string | null
  /** Omitted for the default (open root); [] explicitly means the root is closed. */
  expanded?: string[]
}

/** Lightweight chat tabs: drafts store identity only, not unsent text. */
export interface EditorChatTabSnapshot {
  projectId: string
  tabs: { id: string; draft: boolean }[]
  active: string
}
export interface WorkspaceState {
  view: WorkspaceView
  layout: WorkspaceLayout
  projectId: string | null
  /** Chat View list filter, independent of the open workspace or draft. */
  chatFilterId?: string
  projectTabs: ProjectTabs[]
  /** The last selected saved conversation, not a transient draft tab. */
  activeChatId?: string | null
  editorChatTabs?: EditorChatTabSnapshot[]
}

export const maxWorkspaceTabs = 64
export const maxExpandedFolders = 16
// Expanded folders, source/diff tab parents, root, and the selected path.
export const maxWorkspaceWatchers = maxExpandedFolders + maxWorkspaceTabs * 2 + 2
export const maxWorkspaceProjects = 32
export const maxPanelWidth = 4096
export const minimumChatSidebarWidth = 240
export const defaultWorkspaceLayout: WorkspaceLayout = {
  editorSection: 'explorer',
  editorSidebarWidth: 248,
  editorChatOpen: true,
  editorChatWidth: null,
  chatSidebarOpen: true,
  chatSidebarWidth: 352,
}

export function defaultWorkspaceState(view: WorkspaceView): WorkspaceState {
  return { view, layout: defaultWorkspaceLayout, projectId: null, projectTabs: [] }
}
