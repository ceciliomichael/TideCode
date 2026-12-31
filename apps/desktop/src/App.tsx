import { Activity, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArchiveRestore } from 'lucide-react'
import { useMessageEdit } from './hooks/useMessageEdit'
import { EditorWorkspace } from './components/layout/EditorWorkspace'
import { ChatWorkspacePanelActions, type ChatWorkspaceTool } from './components/layout/ChatWorkspacePanels'
import { ChatComposer, type ChatComposerHandle } from './components/chat/ChatComposer'
import { useAiProvider, type AiProviderController } from './hooks/useAiProvider'
import { aiModelKey, type AiModelSelection, type ServiceTier } from './shared/ai'
import { chatModelPreference } from './shared/chatModelPreference'
import { type ComposerDraft } from './shared/composerMentions'
import { useContextEstimate } from './hooks/useContextEstimate'
import { chatHistoryBytes } from './shared/chatMemory'
import { ChatHeader } from './components/chat/ChatHeader'
import { EditorChatTabHeader } from './components/chat/EditorChatTabHeader'
import { ChatMessages, mockRunEndAt, type ChatMessagesHandle } from './components/chat/ChatMessages'
import { WorkspaceShell } from './components/layout/WorkspaceShell'
import { ChatSidebar } from './components/sidebar/ChatSidebar'
import { NewChatDialog } from './components/sidebar/NewChatDialog'
import { ProjectPickerDialog } from './components/sidebar/ProjectPickerDialog'
import { Dialog } from './components/ui/components/dialog/Dialog'
import { Button } from './components/ui/components/button/Button'
import { Card } from './components/ui/components/card/Card'
import identity from './shared/IdentityCard.module.css'
import { SettingsScreen } from './components/settings/SettingsScreen'
import { SettingsSidebar } from './components/settings/SettingsSidebar'
import { ALL_PROJECTS, ARCHIVED_PROJECT, useConversations } from './hooks/useConversations'
import { useAppSettings, type AppSettings } from './hooks/useAppSettings'
import { useSaveWorkspace, useWorkspaceStartup, useWorkspaceState } from './hooks/useWorkspaceState'
import { useTabRetention } from './hooks/useTabRetention'
import { loadEditorEngine } from './components/ui/components/code-editor/editorEngine'
import styles from './App.module.css'

interface ContextSwitch {
  run: () => void
  cancel?: () => void
}

export default function App() {
  const appSettings = useAppSettings()
  const startup = useWorkspaceStartup(window.tidecodeProjects)
  const ai = useAiProvider()
  if (!startup || !ai.ready) return <main aria-busy="true" />
  return <AppWorkspace startup={startup} ai={ai} {...appSettings} />
}

interface AppWorkspaceProps {
  startup: NonNullable<ReturnType<typeof useWorkspaceStartup>>
  ai: AiProviderController
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => void
}

function AppWorkspace({ startup, ai, settings: appSettings, updateSettings: updateAppSettings }: AppWorkspaceProps) {
  // Start the shared editor engine just after the initial workspace frame.
  // No document/model or language worker is needed until a real file opens.
  useEffect(() => {
    let timer: number | undefined
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        void loadEditorEngine().then(() => {
          performance.mark('tidecode:editor-warm-ready')
        }).catch(() => undefined) // Opening a file can retry a failed prewarm.
      }, 0)
    })
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [])
  const { workspace, setView, updateLayout, updateProjectTabs } = useWorkspaceState(startup.state, appSettings.workspaceView)
  const settings = { ...appSettings, workspaceView: workspace.view }
  const editorView = settings.workspaceView === 'editor'
  const chat = useConversations(startup.projects, workspace.projectId, editorView, startup.state?.activeChatId, startup.state?.editorChatTabs, workspace.layout.editorChatOpen, () => updateLayout({ editorChatOpen: false }), settings.chatApprovalMode, settings.contextCompaction)
  const activeChatTab = editorView && workspace.layout.editorChatOpen ? chat.editorTabs.activeId : undefined
  // Weight rich output conservatively by source size; never evict the active surface.
  const chatBytes = useMemo(() => 64 * 1024 + chatHistoryBytes(chat.active?.messages ?? []) * 6, [chat.active?.messages])
  const retainedChats = useTabRetention(activeChatTab ? { key: activeChatTab, value: activeChatTab, bytes: chatBytes } : undefined,
    new Set(chat.editorTabs.allIds))
  const composer = useRef<ChatComposerHandle>(null)
  const activeMessages = useRef<ChatMessagesHandle>(null)
  const [composerMenuOpen, setComposerMenuOpen] = useState(false)
  const editing = useMessageEdit(chat.active, editorView, chat.cancelThread, startup.reverts)
  const releaseReverts=startup.releaseReverts
  useLayoutEffect(()=>{releaseReverts?.()},[releaseReverts])
  useLayoutEffect(() => { if (chat.focusComposer) composer.current?.focus() }, [chat.focusComposer])
  const boundProfile = chat.active?.providerProfileId
  const modelOptions = ai.state.models.filter(model => model.enabled).map(model => ({
    value: aiModelKey(model), id: model.id, profileId: model.profileId ?? ai.state.activeId ?? '',
    label: model.name, provider: model.providerName ?? 'ChatGPT', providerKind: model.providerKind,
    providerLabel: model.providerName ?? ai.state.profiles.find(profile => profile.id === (model.profileId ?? ai.state.activeId))?.email ?? 'ChatGPT',
    efforts: model.efforts, supportsFastTier: model.supportsFastTier === true && model.providerKind !== 'custom', reasoningMode: model.reasoningMode, contextWindowTokens: model.contextWindowTokens,
    defaultEffort: model.defaultEffort ?? (model.efforts.includes('medium') ? 'medium' : model.efforts[0] ?? ''),
  }))
  const [threadChoice, setThreadChoice] = useState<{ threadId: string; selection: AiModelSelection } | null>(null)
  const explicitChoice = threadChoice && threadChoice.threadId === chat.composerThreadId ? threadChoice.selection : undefined
  let recentModelId: string | undefined
  if (settings.defaultChatModel && chat.active) {
    for (let index = chat.active.messages.length - 1; index >= 0; index--) {
      const message = chat.active.messages[index]
      if (message.role === 'assistant' && message.live?.model) { recentModelId = message.live.model; break }
    }
  }
  const { chosen: chosenModel, preferred: preferredModel, waitingForDefault } = chatModelPreference(
    modelOptions, settings.chatModelSelection, explicitChoice, settings.defaultChatModel, boundProfile, recentModelId)
  const boundModel = modelOptions.find(model => model.profileId === boundProfile)
  // Keep the last choice until its account and catalog can be validated. Do not
  // paint (or send with) a substitute while a startup refresh can still find it.
  const modelsLoading = (!chat.historyReady && !!startup.state?.activeChatId) ||
    (!!settings.defaultChatModel && !!chat.active && chat.historyLoading && !explicitChoice) ||
    (ai.initialRefreshing && (waitingForDefault || !modelOptions.length || (!!chosenModel.model && !preferredModel)))
  const selectedModel = modelsLoading ? undefined : preferredModel ?? boundModel ?? modelOptions[0]
  const modelSelection = selectedModel ? { model: selectedModel.value, effort: selectedModel === preferredModel && selectedModel.efforts.includes(chosenModel.effort) ? chosenModel.effort : selectedModel.defaultEffort } : { model: '', effort: '' }
  const setModelSelection = (selection: AiModelSelection) => {
    setThreadChoice({ threadId: chat.composerThreadId, selection })
    if (settings.chatModelSelection.model !== selection.model || settings.chatModelSelection.effort !== selection.effort) updateAppSettings({ chatModelSelection: selection })
  }
  const serviceTier: ServiceTier = selectedModel?.supportsFastTier ? settings.chatServiceTier : 'standard'
  const switchFromProfileId = boundProfile && selectedModel && boundProfile !== selectedModel.profileId ? boundProfile : undefined
  const [providerTransfer, setProviderTransfer] = useState<{ threadId: string; previous: string; model: string; profileId: string; effort: string; serviceTier: ServiceTier; text: string; draft: ComposerDraft } | null>(null)
  const liveRun = chat.active?.messages.find(message => message.live?.status === 'running')?.live
  const running = !!liveRun
  // Composer selections apply to the next message; show the active run's
  // measured input and actual budget while the provider is still working.
  const runningModel = liveRun && modelOptions.find(model => model.id === liveRun.model && model.profileId === boundProfile)
  // Revert keeps the original transcript visible and durable, but the
  // replacement request will use only the history before the edited turn.
  const revertedTurn = editing.edit?.preview ? editing.edit.turnId : undefined
  const contextMessages = useMemo(() => {
    const messages = chat.active?.messages
    if (!messages || !revertedTurn) return messages
    const target = messages.findIndex(message => message.role === 'user' && message.turnId === revertedTurn)
    return target < 0 ? messages : messages.slice(0, target)
  }, [chat.active?.messages, revertedTurn])
  const contextUsage = useContextEstimate(chat.active?.id, runningModel?.value ?? modelSelection.model, contextMessages, runningModel?.id ?? selectedModel?.id, chat.activeExample, /Win/i.test(navigator.platform), { projectId:chat.currentProjectId,threadId:chat.composerThreadId,beforeTurnId:revertedTurn,sameProvider:!!boundProfile&&((runningModel??selectedModel)?.profileId===boundProfile) })
  const pickingProject = useRef(false)
  const [pendingSwitch, setPendingSwitch] = useState<ContextSwitch | null>(null)
  const [deletingThread, setDeletingThread] = useState<string | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [projectsError, setProjectsError] = useState(startup.projectsError)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsLayout, setSettingsLayout] = useState(() => ({ ...workspace.layout, chatSidebarOpen: true }))
  const lastWorkspaceFocus = useRef<HTMLElement | null>(null)
  const restoreWorkspaceFocus = useRef(false)
  useLayoutEffect(() => {
    if (settingsOpen || !restoreWorkspaceFocus.current) return
    restoreWorkspaceFocus.current = false
    const target = lastWorkspaceFocus.current
    if (target?.isConnected && target.getClientRects().length) target.focus({ preventScroll: true })
  }, [settingsOpen])
  const [settingsPage, setSettingsPage] = useState('general')
  const [chatTool, setChatTool] = useState<ChatWorkspaceTool | null>(null)
  const [chatSourceOpen, setChatSourceOpen] = useState(false)
  const openChatSourcePanel = () => { setChatSourceOpen(true); setChatTool('source') }
  const [dialog, setDialog] = useState<'projects' | 'editorProjects' | 'newChat' | 'history' | null>(null)
  const [sidebarQuery, setSidebarQuery] = useState('')
  const editorProject = chat.projects.find(project => project.id === chat.currentProjectId)
  const hasProjects = chat.projects.length > 0
  useEffect(() => {
    if (!editorView || settingsOpen || dialog || pendingSwitch) return
    const openProjectPicker = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.getModifierState('AltGraph') ||
          !event.altKey || !(event.ctrlKey || event.metaKey) || event.shiftKey ||
          event.key.toLowerCase() !== 'p' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      setDialog('editorProjects')
    }
    window.addEventListener('keydown', openProjectPicker, true)
    return () => window.removeEventListener('keydown', openProjectPicker, true)
  }, [editorView, settingsOpen, dialog, pendingSwitch])
  const bridge = window.tidecodeProjects
  useSaveWorkspace(workspace, editorProject?.id ?? null, chat.historyReady ? chat.active?.id ?? null : undefined, chat.historyReady ? chat.tabSnapshots : undefined)

  function updateSettings(patch: Partial<AppSettings>) {
    if (patch.workspaceView) setView(patch.workspaceView)
    updateAppSettings(patch)
  }

  function openSettings() {
    setDialog(null)
    restoreWorkspaceFocus.current = true
    setSettingsOpen(true)
  }

  function cancelSwitch() {
    pendingSwitch?.cancel?.()
    setPendingSwitch(null)
  }

  function switchEditorProject(id: string) {
    setDialog(null)
    if (id === editorProject?.id) return
    chat.switchProject(id)
    setSidebarQuery('')
  }

  function startChat(projectId: string) {
    if (!editorView && !chat.projects.some(project => project.id === projectId)) return
    chat.newChat(projectId)
    setSidebarQuery('')
    setDialog(null)
  }

  function openRecentChat(id: string) {
    const conversation = chat.conversations.find(item => item.id === id)
    if (!conversation) return
    if (id === chat.active?.id) {
      setDialog(null)
      return
    }
    const threadFilter = chat.projects.some(project => project.id === conversation.projectId)
      ? conversation.projectId : ALL_PROJECTS
    if (editorView) {
      chat.setProjectId(threadFilter)
    } else if (conversation.archived) {
      chat.setProjectId(ARCHIVED_PROJECT)
    } else if (chat.projectId !== ALL_PROJECTS) {
      chat.setProjectId(threadFilter)
    }
    chat.selectChat(id)
    setSidebarQuery('')
    setDialog(null)
  }

  async function addProject() {
    if (!bridge) {
      setProjectsError('Open TideCode Desktop to choose a project folder.')
      return
    }
    if (pickingProject.current || pendingSwitch) return
    pickingProject.current = true
    const api = bridge
    function release() { pickingProject.current = false }

    async function selectProject(token: string) {
      try {
        const result = await api.saveProject(token)
        if (!result.ok) {
          setProjectsError(result.message)
          return
        }
        chat.rememberProject(result.value)
        chat.switchProject(result.value.id)
        setSidebarQuery('')
        setDialog(null)
      } catch {
        setProjectsError('This folder could not be added. Choose it again to retry.')
      } finally {
        release()
      }
    }

    try {
      const result = await api.pickProject()
      if (!result.ok) {
        setProjectsError(result.message)
      } else if (result.value) {
        const { token, existingProjectId } = result.value
        if (existingProjectId === chat.currentProjectId) {
          await api.cancelProject(token)
          setDialog(null)
        } else if (!editorView && (composer.current?.hasDraft || chat.draftTitle.trim())) {
          setPendingSwitch({
            run: () => { void selectProject(token) },
            cancel: () => { void api.cancelProject(token).catch(() => undefined).finally(release) },
          })
          return
        } else {
          await selectProject(token)
        }
      }
    } catch {
      setProjectsError('The folder chooser is unavailable. Try opening it again.')
    }
    release()
  }

  function toggleEditorArchive(id: string) {
    const action = () => {
      if (id === chat.active?.id) chat.setProjectId(editorProject?.id ?? ALL_PROJECTS)
      chat.toggleArchive(id)
    }
    const draft = chat.editorTabs.draftFor(id)
    if (draft.text.trim() || draft.title.trim()) setPendingSwitch({ run: action })
    else action()
  }

  function isRecentHistoryThread(id: string) {
    const thread = chat.conversations.find(item => item.id === id)
    return editorView && dialog === 'history' && editorProject && thread &&
      !thread.archived && thread.projectId === editorProject.id
  }

  function pinHistoryThread(id: string) {
    if (isRecentHistoryThread(id)) chat.togglePin(id)
  }

  function archiveHistoryThread(id: string) {
    if (chat.conversations.some(thread => thread.id === id && thread.projectId === editorProject?.id)) toggleEditorArchive(id)
  }

  function closeChatTab(id: string) {
    const draft = chat.editorTabs.draftFor(id)
    if (draft.text.trim() || draft.title.trim()) {
      setPendingSwitch({ run: () => chat.editorTabs.close(id) })
    } else chat.editorTabs.close(id)
  }

  function renameChatTab(id: string, title: string) {
    if (chat.conversations.some(thread => thread.id === id)) chat.renameChat(id, title)
    else chat.editorTabs.renameDraft(id, title)
  }

  const chatTabs = chat.editorTabs.ids.map(id => {
    const thread = chat.conversations.find(item => item.id === id)
    const draft = chat.editorTabs.draftFor(id)
    return {
      id,
      label: thread?.title ?? (draft.title || 'New conversation'),
      runningUntil: thread?.messages.reduce((end, message) => message.demo ? Math.max(end, mockRunEndAt(message.demo)) : message.live?.status === 'running' ? Infinity : end, 0) ?? 0,
    }
  })

  const composerProps = {
    models: modelOptions, modelsLoading, historyLoading: chat.historyLoading, contextUsage, runningContextLimit: liveRun?.contextEstimate?.contextWindowTokens ?? runningModel?.contextWindowTokens, sendOnEnter: settings.sendMessageOnEnter,
    projectId: chat.projects.find(project => project.id === chat.currentProjectId)?.id,
    threadId: chat.composerThreadId,
    attachmentHistoryRevision: [chat.active?.messages.at(-1)?.live?.id??'',editing.edit?.preview?.id??'',...chat.pendingFollowUps.map(entry=>entry.id)].join(':'),
    approvalMode: settings.chatApprovalMode, onApprovalMode: (mode: AppSettings['chatApprovalMode']) => updateAppSettings({ chatApprovalMode: mode }), modelSelection, onModelSelection: setModelSelection, serviceTier, onServiceTier: (tier: ServiceTier) => updateAppSettings({ chatServiceTier: tier }),
    onStop: () => { activeMessages.current?.pauseFollow(); chat.cancelActive() },
    followUpBehavior:settings.followUpBehavior, pendingFollowUps:chat.pendingFollowUps.map(entry=>({...entry,text:entry.draft.text})), followUpsPaused:chat.followUpsPaused,
    onRemoveFollowUp:chat.removeFollowUp, onMoveFollowUp:chat.moveFollowUp, onResumeFollowUps:chat.resumeFollowUps,
  }
  const editProps = {
    onBranchMessage: chat.active && typeof window.tidecodeChatHistory?.branch === 'function'
      ? (turnId: string) => chat.branchChat(chat.active!.id,turnId) : undefined,
    onEditMessage: chat.active && !chat.active.archived && !editing.edit?.busy && !editing.editUnavailable ? editing.begin : undefined,
    onRevertMessage: chat.active && !chat.active.archived ? editing.beginRevert : undefined,
    actionsBusy: !!editing.edit?.busy || editing.editUnavailable,
    editingTurnId: editing.edit?.turnId,
    revertPreview: !!editing.edit?.preview,
    editComposer: editing.edit && !editing.edit.preparing ? <ChatComposer key={editing.edit.turnId} {...composerProps} running={false}
      draft={{ ...editing.edit.draft, onChange: editing.change }} onSend={editing.request} onCancelEdit={editing.dismiss}
      editingDialogOpen={editing.edit.confirming} historyLoading={chat.historyLoading || editing.edit.busy} /> : undefined,
  }
  const history = (
    <ChatSidebar
      conversations={chat.conversations} projects={chat.projects} projectId={chat.projectId}
      activeId={chat.active?.id} language={settings.language} onPin={chat.togglePin} onArchive={chat.toggleArchive} onDelete={setDeletingThread}
      query={sidebarQuery} onQueryChange={setSidebarQuery} onOpenProjects={() => setDialog('projects')}
      onSelectChat={chat.selectChat} onFilterChange={chat.setProjectId}
      onAddProject={addProject} onOpenSettings={openSettings}
    />
  )

  return (
    <div className={styles.appFrame}>
      <div className={styles.workspaceLayer} data-covered={settingsOpen} inert={settingsOpen} aria-hidden={settingsOpen || undefined}
        onFocusCapture={event => {
          const target = event.target
          if (!(target instanceof HTMLElement) || target.closest('dialog')) return
          const button = target.closest('button')
          if (button?.getAttribute('aria-label') === 'Settings' || button?.textContent?.trim() === 'Settings') return
          lastWorkspaceFocus.current = target
        }}>
    <WorkspaceShell
      layout={workspace.layout}
      onLayoutChange={updateLayout}
      sidebarTitle={editorView ? 'Workspace' : 'Chats'}
      compact={editorView}
      onNewChat={editorView ? undefined : () => setDialog('newChat')}
      sidebar={editorView ? null : history}
    >
      <EditorWorkspace project={editorProject} hasProjects={hasProjects} gitTaskModel={settings.gitTaskModel} revertedDiffs={editing.revertedDiffs}
        layout={workspace.layout} onLayoutChange={updateLayout}
        projectTabs={workspace.projectTabs} onChangeProjectTabs={updateProjectTabs}
        onProjects={() => setDialog('editorProjects')} onAddProject={addProject}
        wordWrap={settings.editorWordWrap} enabled={editorView} covered={settingsOpen}
        onManageUsage={selectedModel && selectedModel.providerKind !== 'custom' ? () => void ai.manageUsage() : undefined}
        onSettings={openSettings} onNewChat={() => startChat(chat.currentProjectId)} onHistory={() => setDialog('history')}
        chatViewActions={<ChatWorkspacePanelActions active={chatTool}
          onToggle={() => {
            if (chatTool) setChatTool(null)
            else openChatSourcePanel()
          }} />}
        chatTool={chatTool} chatSourceOpen={chatSourceOpen} onSelectChatTool={setChatTool}
        onOpenChatSourcePanel={openChatSourcePanel}
        onCloseChatSourceTab={hasDiff => {
          setChatSourceOpen(false)
          setChatTool(previous => previous === 'source' ? (hasDiff ? 'diff' : null) : previous)
        }}
        onOpenChatDiffPanel={() => { setChatSourceOpen(true); setChatTool('diff') }}
        onCloseChatDiffPanel={() => setChatTool(previous => previous === 'diff' ? (chatSourceOpen ? 'source' : null) : previous)}
        renderHeader={actions => editorView
          ? <EditorChatTabHeader tabs={chatTabs} active={chat.editorTabs.activeId} actions={actions}
              onSelect={chat.editorTabs.select} onClose={closeChatTab} onRename={renameChatTab} />
          : <ChatHeader key={chat.active?.id ?? 'new'} actions={actions}
              title={chat.active?.title ?? (chat.draftTitle || 'New conversation')}
              onRenameTitle={chat.active ? (title) => chat.renameChat(chat.active!.id, title) : chat.setDraftTitle} />}>
      <div className={styles.chatScreen}>
        <main className={styles.chat}>
          {retainedChats.map(({ key: id }) => {
            const selected = editorView && id === activeChatTab
            const thread = chat.conversations.find(item => item.id === id)
            return <Activity key={id} mode={selected ? 'visible' : 'hidden'}>
              <ChatMessages showDiscovery={settings.debugShowDiscovery} showFailedCalls={settings.debugShowFailedCalls} ref={selected ? activeMessages : undefined} messages={thread?.messages ?? []} loading={thread?.loaded === false} visible={selected} tabId={id} threadId={id} projectId={thread?.projectId}
                {...(selected ? editProps : {})}
                onDecision={chat.decideMockAction} onRealDecision={chat.decideRealApproval}
                composerMenuOpen={selected && composerMenuOpen} scrollState={chat.editorTabs.scrollFor(id)} approvalState={chat.editorTabs.approvalFor(id)}
                compact emptyStateFolderName={chat.projects.find(project => project.id === chat.editorTabs.projectFor(id))?.name} />
            </Activity>
          })}
          {!editorView && <ChatMessages showDiscovery={settings.debugShowDiscovery} showFailedCalls={settings.debugShowFailedCalls} ref={activeMessages} threadId={chat.composerThreadId} projectId={chat.active?.projectId} key={chat.active?.id ?? 'new'} messages={chat.active?.messages ?? []} loading={chat.historyLoading}
            emptyStateFolderName={editorProject?.name}
            {...editProps}
            onDecision={chat.decideMockAction} onRealDecision={chat.decideRealApproval}
            composerMenuOpen={composerMenuOpen} approvalState={chat.active ? chat.editorTabs.approvalFor(chat.active.id) : undefined} />}
          <footer className={styles.footer}>

            {chat.historyError && !editing.edit?.preview && <div role="alert" className={styles.historyNotice} data-chat-history-notice><span>{chat.historyError}</span><Button size="sm" className={styles.historyDismiss} variant="ghost" onClick={chat.retryHistory}>Dismiss</Button></div>}
            {chat.active?.archived ? (
              <Card variant="outline" className={styles.archivedThread} data-archived-thread>
                <div className={identity.identity} role="status">
                  <span className={identity.logo} aria-hidden="true"><Archive /></span>
                  <div className={identity.copy}><strong className={identity.title}>Archived thread</strong><span className={identity.subtitle}>Restore to continue chatting.</span></div>
                </div>
                <Button size="sm" variant="ghost" className={styles.restoreThread} leadingIcon={<ArchiveRestore size={15} />}
                  onClick={() => (editorView ? toggleEditorArchive : chat.toggleArchive)(chat.active!.id)}>Restore thread</Button>
              </Card>
            ) : (
              <>
                <ChatComposer ref={composer} key={editorView ? chat.editorTabs.activeId : chat.draftVersion}
                  {...composerProps} running={running} historyLoading={chat.historyLoading || !!editing.edit?.busy}
                  onSend={(text,draft) => {
                    if (!running && !selectedModel) return false
                    if (!running && switchFromProfileId && chat.active && selectedModel) {
                      setProviderTransfer({ threadId: chat.active.id, previous: switchFromProfileId, model: selectedModel.id, profileId: selectedModel.profileId, effort: modelSelection.effort, serviceTier, text, draft })
                      return false
                    }
                    const send = () => {
                      if(running){
                        const next=selectedModel?.profileId===boundProfile?selectedModel:undefined
                        return chat.enqueueFollowUp(text,draft,settings.followUpBehavior,next?.id,next?modelSelection.effort||undefined:undefined,next?serviceTier:undefined)
                      }
                      if(!selectedModel)return false
                      const accepted=chat.send(text,draft,selectedModel.profileId,selectedModel.id,modelSelection.effort || undefined,undefined,serviceTier)
                      if(accepted)setModelSelection(modelSelection)
                      return accepted
                    }
                    if(!editing.edit)return send()
                    void (async()=>{
                      if(await editing.dismiss()&&send())chat.clearSentDraft(draft)
                    })()
                    return false
                  }}
                  draft={chat.composerDraft} onMenuOpenChange={setComposerMenuOpen} />
              </>
            )}
          </footer>
        </main>
      </div>
      </EditorWorkspace>
      {(dialog === 'projects' || dialog === 'editorProjects') && (
        <ProjectPickerDialog
          projects={chat.projects}
          includeThreadFilters={dialog === 'projects'}
          selectedId={dialog === 'editorProjects' ? editorProject?.id ?? null : chat.projectId}
          onSelect={dialog === 'editorProjects' ? switchEditorProject : id => {
            chat.setProjectId(id)
            setDialog(null)
          }}
          onAddProject={addProject}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog === 'newChat' || dialog === 'history') && (
        <NewChatDialog
          editorView={editorView} initialPage={dialog === 'history' ? 'history' : 'commands'}
          conversations={chat.conversations}
          projects={chat.projects}
          projectId={editorView ? editorProject?.id ?? ALL_PROJECTS : chat.projectId}
          language={settings.language}
          onNewChat={startChat}
          onChooseProject={() => setDialog('editorProjects')}
          onSelectChat={openRecentChat}
          activeThreadId={chat.active?.id}
          onPinThread={pinHistoryThread}
          onArchiveThread={archiveHistoryThread} onDeleteThread={setDeletingThread}
          onAddProject={addProject}
          onOpenSettings={openSettings}
          onClose={() => setDialog(null)}
        />
      )}
      {providerTransfer && chat.active?.id === providerTransfer.threadId && <Dialog open role="alertdialog" title="Switch provider?" size="sm" hideClose
        description={'This conversation’s history, including any mentioned paths, will be sent to ' + (selectedModel?.providerLabel ?? 'the selected provider') + ' when you continue.'}
        onOpenChange={open => { if (!open) setProviderTransfer(null) }} actions={<>
          <Button autoFocus variant="ghost" onClick={() => setProviderTransfer(null)}>Cancel</Button>
          <Button variant="primary" onClick={() => {
            const transfer = providerTransfer
            setProviderTransfer(null)
            if (chat.active?.id !== transfer.threadId || boundProfile !== transfer.previous || selectedModel?.profileId !== transfer.profileId || selectedModel.id !== transfer.model || modelSelection.effort !== transfer.effort || serviceTier !== transfer.serviceTier) return
            void (async()=>{
              if(editing.edit&&!await editing.dismiss())return
              if(chat.send(transfer.text,transfer.draft,transfer.profileId,transfer.model,transfer.effort || undefined,transfer.previous,transfer.serviceTier)){
                chat.clearSentDraft(transfer.draft)
                setModelSelection(modelSelection)
              }
            })()
          }}>Switch and send</Button>
        </>} />}
      {(editing.error || (editing.edit?.preview && chat.historyError)) && !editing.edit?.confirming && <Dialog open role="alertdialog" title="Workspace revert" description={editing.error ?? chat.historyError} size="sm" hideClose
        onOpenChange={open=>{if(!open&&!editing.recovering){editing.clearError();if(chat.historyError)chat.retryHistory()}}} actions={<>
          <Button variant="ghost" disabled={editing.recovering} onClick={()=>{editing.clearError();if(chat.historyError)chat.retryHistory()}}>Close</Button>
          {editing.recoveryTarget && <Button variant="primary" disabled={editing.recovering} onClick={()=>void editing.retryRecovery(editing.recoveryTarget!.id)}>Restore workspace</Button>}
        </>} />}
      {editing.edit?.confirming && <Dialog open role="alertdialog" title="Replace this message?"
        description={"TideCode will undo tool changes from this message onward, then replace it and remove its later replies. Conflicting file changes will block the resend." + (switchFromProfileId ? ' The remaining conversation history, including mentioned paths, will be sent to ' + selectedModel?.providerLabel + '.' : '')} size="sm" hideClose
        onOpenChange={open => { if (!open) editing.cancelConfirmation() }} actions={<>
          <Button autoFocus variant="ghost" disabled={editing.edit.busy} onClick={editing.cancelConfirmation}>Cancel</Button>
          <Button variant="destructive" disabled={editing.edit.busy} onClick={() => { void editing.confirm(async (text,draft,guard) => {
            const accepted = !!selectedModel && await chat.replaceTurn(text,draft,selectedModel.profileId,selectedModel.id,modelSelection.effort || undefined,guard,switchFromProfileId,serviceTier)
            if (accepted) setModelSelection(modelSelection)
            return accepted
          }) }}>Replace and send</Button>
        </>} />}
      {deletingThread && <Dialog open role="alertdialog" title="Permanently delete thread?" description="This chat and its messages will be permanently removed from TideCode. This cannot be undone." size="sm" hideClose
        onOpenChange={open => { if (!open && !deleteBusy) setDeletingThread(null) }} actions={<>
          <Button autoFocus variant="ghost" disabled={deleteBusy} onClick={() => setDeletingThread(null)}>Cancel</Button>
          <Button variant="destructive" disabled={deleteBusy} onClick={async () => { setDeleteBusy(true); if (await chat.deleteArchived(deletingThread)) editing.forgetThread(deletingThread); setDeleteBusy(false); setDeletingThread(null) }}>Delete permanently</Button>
        </>} />}
      {projectsError && (
        <Dialog open role="alertdialog" title="Projects unavailable" description={projectsError} size="sm" hideClose
          onOpenChange={open => { if (!open) setProjectsError(undefined) }}
          actions={<Button autoFocus onClick={() => setProjectsError(undefined)}>OK</Button>} />
      )}
      {pendingSwitch && (
        <Dialog open role="alertdialog" title="Discard unsent message?" size="sm" hideClose
          description="Your message won’t be carried into the next conversation."
          onOpenChange={open => { if (!open) cancelSwitch() }}
          actions={<>
            <Button autoFocus variant="ghost" onClick={cancelSwitch}>Cancel</Button>
            <Button variant="primary" onClick={() => {
              setPendingSwitch(null)
              pendingSwitch.run()
            }}>Discard</Button>
          </>}
        />
      )}
    </WorkspaceShell>
      </div>
      {settingsOpen && <div className={styles.settingsLayer}>
        <WorkspaceShell layout={settingsLayout} onLayoutChange={patch => setSettingsLayout(previous => ({ ...previous, ...patch }))}
          sidebarTitle="Settings" sidebar={<SettingsSidebar activeId={settingsPage} onSelect={setSettingsPage} onBack={() => setSettingsOpen(false)} />}>
          <SettingsScreen pageId={settingsPage} settings={settings} onUpdate={updateSettings} ai={ai} />
        </WorkspaceShell>
      </div>}
    </div>
  )
}
