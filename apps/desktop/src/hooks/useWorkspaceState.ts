import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ProjectWorkspaceBridge, WorkspaceProject } from '../shared/projectWorkspace'
import type { RevertPreview } from '../shared/ai'
import {
  defaultWorkspaceState, maxWorkspaceProjects,
  type ProjectTabs, type EditorChatTabSnapshot, type WorkspaceLayout, type WorkspaceState, type WorkspaceView,
} from '../shared/workspaceState'

interface WorkspaceStartup {
  state: WorkspaceState | null
  projects: WorkspaceProject[]
  projectsError?: string
  reverts?: RevertPreview[]
  resumeRevert?: RevertPreview
  releaseReverts?: () => void
}

const browserStartup: WorkspaceStartup = { state: null, projects: [] }

export function useWorkspaceStartup(bridge: ProjectWorkspaceBridge | undefined) {
  const [startup, setStartup] = useState<WorkspaceStartup | null>(() => bridge ? null : browserStartup)
  const releaseReverts=useCallback(()=>{
    setStartup(previous=>previous?.reverts?.length?{...previous,reverts:undefined,resumeRevert:undefined}:previous)
  },[])
  useEffect(() => {
    if (!bridge) return
    let live = true
    const projects = bridge.listProjects().catch(() => ({ ok: false as const, message: 'Saved projects could not be loaded.' }))
    const workspace = bridge.readWorkspaceState().catch(() => ({ ok: true as const, value: null }))
    // Resolve stable rollback ownership before mounting a resumed editor. A
    // journaled preview takes precedence over a stale layout saved before exit.
    const reverts = window.tidecodeAi?.pendingReverts?.().catch(() => undefined)
    void Promise.all([projects, workspace, reverts]).then(([catalog, state, pending]) => {
      if (!live) return
      const saved = state.ok ? state.value : null
      const sessions = pending?.ok ? pending.value : []
      const ready = sessions.filter(item => item.state === 'preview' && item.resumable)
      const resumeRevert = ready.find(item => item.threadId === saved?.activeChatId) ?? ready[0]
      const projectId = catalog.ok && resumeRevert && catalog.value.some(project => project.id === resumeRevert.projectId) ? resumeRevert.projectId : null
      const restored = resumeRevert ? saved ?? defaultWorkspaceState('editor') : saved
      setStartup({
        state: resumeRevert && restored ? { ...restored, projectId, activeChatId: resumeRevert.threadId,
          layout: { ...restored.layout, editorChatOpen: true } } : restored,
        projects: catalog.ok ? catalog.value : [],
        projectsError: catalog.ok ? undefined : catalog.message,
        reverts: sessions, resumeRevert, releaseReverts,
      })
    })
    return () => { live = false }
  }, [bridge, releaseReverts])
  return startup
}

export type UpdateProjectTabs = (
  projectId: string, change: (previous: ProjectTabs) => ProjectTabs,
) => void

export function useWorkspaceState(initial: WorkspaceState | null, legacyView: WorkspaceView) {
  const [workspace, setWorkspace] = useState(() => initial ?? defaultWorkspaceState(legacyView))

  function setView(view: WorkspaceView) {
    setWorkspace(previous => previous.view === view ? previous : { ...previous, view })
  }

  function updateLayout(patch: Partial<WorkspaceLayout>) {
    setWorkspace(previous => ({ ...previous, layout: { ...previous.layout, ...patch } }))
  }

  const updateProjectTabs: UpdateProjectTabs = (projectId, change) => {
    setWorkspace(previous => {
      const tabs = previous.projectTabs.find(project => project.projectId === projectId)
      const updated = change(tabs ?? { projectId, tabs: [], active: null })
      const hasState = updated.tabs.length > 0 || updated.expanded !== undefined
      if (tabs ? tabs.active === updated.active && tabs.tabs === updated.tabs && tabs.expanded === updated.expanded : !hasState) return previous
      const remaining = previous.projectTabs.filter(project => project.projectId !== projectId)
      if (hasState) remaining.unshift(updated)
      return { ...previous, projectTabs: remaining }
    })
  }

  return { workspace, setView, updateLayout, updateProjectTabs }
}

export function useSaveWorkspace(workspace: WorkspaceState, currentProjectId: string | null, activeChatId: string | null | undefined, editorChatTabs: EditorChatTabSnapshot[] | undefined) {
  const bridge = window.tidecodeProjects
  const { view, layout, projectTabs } = workspace
  const previous = useRef({ view, layout, projectTabs, projectId: currentProjectId, activeChatId: workspace.activeChatId ?? null, editorChatTabs: workspace.editorChatTabs })
  useLayoutEffect(() => {
    const last = previous.current
    // History metadata is asynchronous. Do not erase the saved selection before it is loaded.
    const selectedChat = activeChatId === undefined ? last.activeChatId : activeChatId
    const chatTabs = editorChatTabs === undefined ? last.editorChatTabs : editorChatTabs
    const sameChatTabs = JSON.stringify(last.editorChatTabs) === JSON.stringify(chatTabs)
    if (last.view === view && last.layout === layout && last.projectTabs === projectTabs && last.projectId === currentProjectId && last.activeChatId === selectedChat && sameChatTabs) return
    const next = { view, layout, projectTabs, projectId: currentProjectId, activeChatId: selectedChat, editorChatTabs: chatTabs }
    previous.current = next
    const selected = projectTabs.find(tabs => tabs.projectId === currentProjectId)
    const recent = selected ? [selected, ...projectTabs.filter(tabs => tabs !== selected)] : projectTabs
    void bridge?.saveWorkspaceState({ ...next, projectTabs: recent.slice(0, maxWorkspaceProjects) }).catch(() => undefined)
  }, [bridge, view, layout, projectTabs, currentProjectId, activeChatId, editorChatTabs])
}
