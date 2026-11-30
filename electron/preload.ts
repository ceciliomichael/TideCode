import { ipcRenderer, contextBridge, webUtils } from 'electron'
import { parseTideCodeLaunchRequest } from '../src/lib/appLaunchRequest'
import { parseInitialSettings } from './settings/bootstrap'
import type {
  AppendConversationMessagesInput,
  ApiKeyProviderId,
  ClaimSharedFollowUpsInput,
  AppSettings,
  AppSettingsSurface,
  ChatProviderId,
  ChatStreamEvent,
  CompactConversationInput,
  EstimateContextUsageInput,
  TideCodeChatApi,
  TideCodeAppApi,
  TideCodeGitApi,
  TideCodeModelsApi,
  TideCodeProvidersApi,
  TideCodeRunsApi,
  TideCodeTerminalApi,
  GitCommitInput,
  GitFileStageBatchInput,
  GitHistoryCommitDetailsInput,
  GitHistoryPageInput,
  GitSourceControlChangeEvent,
  GitSourceControlWatchChangesInput,
  SaveApiKeyProviderInput,
  SaveCustomModelInput,
  RenameConversationFolderInput,
  ReorderConversationFolderInput,
  ProjectFolderPrunedEvent,
  CreateConversationFolderInput,
  FolderMoveDirection,
  CreateConversationInput,
  CreateWorkspaceCheckpointInput,
  TideCodeHistoryApi,
  TideCodeSettingsApi,
  TideCodeWorkspaceApi,
  GitFileStageInput,
  GitDiffLoadOptions,
  GitHubAuthStatus,
  GitHubDeviceLoginResult,
  GitSyncInput,
  ReplaceConversationMessagesInput,
  GitPublishInput,
  GitPublishRemoteInput,

  CloseTerminalSessionInput,
  CreateTerminalSessionInput,
  OpenExternalTerminalLinkInput,
  ResizeTerminalSessionInput,
  SubmitToolDecisionInput,
  StartChatStreamInput,
  UpdateConversationRuntimeInput,
  UpdateSharedFollowUpsInput,
  UpdatePendingSteerMessagesInput,
  WorkspaceExplorerImportEntryInput,
  WorkspaceExplorerPasteClipboardImageInput,
  WorkspaceExplorerChangeEvent,
  WorkspaceRefactorCandidatesInput,
  WorkspaceExplorerWatchChangesInput,
  WriteTerminalSessionInput,
} from '../src/types/chat'
import type { TideCodeMcpApi, McpAddServerInput, McpState } from '../src/types/mcp'
import type { TideCodeSkillsApi } from '../src/types/skills'
import type { TideCodeUpdatesApi } from '../src/types/updates'
import type { RemoteBridgeEvent, TideCodeRemoteHostBridgeApi } from '../src/remote/protocol'
import type { TideCodeBrowserDevToolsApi, TideCodeBrowserFaviconsApi, TideCodeBrowserPageActionsApi } from '../src/types/browser'

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    return ipcRenderer.on(channel, (event, ...args) => listener(event, ...args))
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    return ipcRenderer.off(channel, ...omit)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },

  // You can expose other APTs you need here.
  // ...
})

const historyApi: TideCodeHistoryApi = {
  getDraftAgentContextPathSync: () => ipcRenderer.sendSync('history:getDraftAgentContextPathSync') as string,
  ensureDraftAgentContext: () => ipcRenderer.invoke('history:ensureDraftAgentContext'),
  cleanupDraftAgentContext: () => ipcRenderer.invoke('history:cleanupDraftAgentContext'),
  cleanupChatAttachmentScope: (scopeId) => ipcRenderer.invoke('history:cleanupChatAttachmentScope', scopeId),
  cleanupUnreferencedChatAttachments: (conversationId, paths) =>
    ipcRenderer.invoke('history:cleanupUnreferencedChatAttachments', conversationId, paths),
  pickAndStoreChatAttachmentFolder: (conversationId) =>
    ipcRenderer.invoke('history:pickAndStoreChatAttachmentFolder', conversationId),
  listChatAttachments: (conversationId) => ipcRenderer.invoke('history:listChatAttachments', conversationId),
  readChatAttachmentImagePreview: (conversationId, aliasPath) =>
    ipcRenderer.invoke('history:readChatAttachmentImagePreview', conversationId, aliasPath),
  readChatImageSource: (sourcePath) => ipcRenderer.invoke('history:readChatImageSource', sourcePath),
  storeChatAttachment: (input) => ipcRenderer.invoke('history:storeChatAttachment', input),
  storeChatImageAttachment: (input) => ipcRenderer.invoke('history:storeChatImageAttachment', input),
  listConversations: () => ipcRenderer.invoke('history:list'),
  listFolders: () => ipcRenderer.invoke('history:listFolders'),
  onProjectFolderPruned: (listener: (event: ProjectFolderPrunedEvent) => void) => {
    const wrappedListener = (_event: unknown, payload: ProjectFolderPrunedEvent) => listener(payload)
    ipcRenderer.on('history:projectFolderPruned', wrappedListener)
    return () => {
      ipcRenderer.off('history:projectFolderPruned', wrappedListener)
    }
  },
  onRemoteChange: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('history:remoteChanged', wrappedListener)
    return () => {
      ipcRenderer.off('history:remoteChanged', wrappedListener)
    }
  },
  getConversation: (conversationId: string) => ipcRenderer.invoke('history:get', conversationId),
  listCompactionMarkers: (conversationId: string) => ipcRenderer.invoke('history:listCompactionMarkers', conversationId),
  getUserMessageCheckpointHistory: (conversationId: string, messageId: string) =>
    ipcRenderer.invoke('history:getUserMessageCheckpointHistory', conversationId, messageId),
  createConversation: (input?: CreateConversationInput) => ipcRenderer.invoke('history:create', input),
  createFolder: (input: CreateConversationFolderInput) => ipcRenderer.invoke('history:createFolder', input),
  createFolderFromPath: (folderPath: string) => ipcRenderer.invoke('history:createFolderFromPath', folderPath),
  createFolderPickerDirectory: (parentPath, folderName) =>
    ipcRenderer.invoke('history:createFolderPickerDirectory', parentPath, folderName),
  deleteFolderPickerDirectory: (folderPath) =>
    ipcRenderer.invoke('history:deleteFolderPickerDirectory', folderPath),
  getFolderPickerRoots: () => ipcRenderer.invoke('history:getFolderPickerRoots'),
  listFolderPickerDirectory: (folderPath) => ipcRenderer.invoke('history:listFolderPickerDirectory', folderPath),
  pasteFolderPickerClipboard: (targetDirectoryPath) =>
    ipcRenderer.invoke('history:pasteFolderPickerClipboard', targetDirectoryPath),
  renameFolderPickerDirectory: (folderPath, folderName) =>
    ipcRenderer.invoke('history:renameFolderPickerDirectory', folderPath, folderName),
  writeFolderPickerClipboard: (folderPath, mode) =>
    ipcRenderer.invoke('history:writeFolderPickerClipboard', folderPath, mode),
  moveFolder: (folderId: string, direction: FolderMoveDirection) =>
    ipcRenderer.invoke('history:moveFolder', folderId, direction),
  reorderFolder: (input: ReorderConversationFolderInput) => ipcRenderer.invoke('history:reorderFolder', input),
  renameFolder: (input: RenameConversationFolderInput) => ipcRenderer.invoke('history:renameFolder', input),
  deleteFolder: (folderId: string) => ipcRenderer.invoke('history:deleteFolder', folderId),
  pickFolder: () => ipcRenderer.invoke('history:pickFolder'),
  openFolderPath: (folderPath: string) => ipcRenderer.invoke('history:openFolderPath', folderPath),
  appendMessages: (input: AppendConversationMessagesInput) => ipcRenderer.invoke('history:appendMessages', input),
  replaceMessages: (input: ReplaceConversationMessagesInput) =>
    ipcRenderer.invoke('history:replaceMessages', input),
  updateConversationTitle: (conversationId: string, title: string) =>
    ipcRenderer.invoke('history:updateTitle', conversationId, title),
  updateConversationArchived: (conversationId: string, isArchived: boolean) =>
    ipcRenderer.invoke('history:updateArchived', conversationId, isArchived),
  updateConversationPinned: (conversationId: string, isPinned: boolean) =>
    ipcRenderer.invoke('history:updatePinned', conversationId, isPinned),
  deleteConversation: (conversationId: string) => ipcRenderer.invoke('history:delete', conversationId),
}

const settingsApi: TideCodeSettingsApi = {
  getInitialSettings: () => parseInitialSettings(ipcRenderer.sendSync('settings:getInitialSettings')),
getSettings: (surface?: AppSettingsSurface) => ipcRenderer.invoke('settings:get', surface),
  onRemoteChange: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('settings:remoteChanged', wrappedListener)
    return () => {
      ipcRenderer.off('settings:remoteChanged', wrappedListener)
    }
  },
  updateSettings: (input: Partial<AppSettings>, surface?: AppSettingsSurface) =>
    ipcRenderer.invoke('settings:update', input, surface),
}

const appApi: TideCodeAppApi = {
  getInitialLaunchRequest: () => parseTideCodeLaunchRequest(process.argv),
  consumeApiKeyHandoff: (token: string) => ipcRenderer.invoke('app:consumeApiKeyHandoff', token),
  onLaunchRequest: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('app:launchRequest', wrappedListener)
    return () => {
      ipcRenderer.off('app:launchRequest', wrappedListener)
    }
  },
}

const updatesApi: TideCodeUpdatesApi = {
  checkForUpdates: () => ipcRenderer.invoke('updates:checkForUpdates'),
  downloadUpdate: (version: string) => ipcRenderer.invoke('updates:downloadUpdate', version),
  getCachedUpdate: () => ipcRenderer.invoke('updates:getCachedUpdate'),
  getCurrentVersion: () => ipcRenderer.invoke('updates:getCurrentVersion'),
  onUpdateState: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('updates:stateChanged', wrappedListener)
    return () => {
      ipcRenderer.off('updates:stateChanged', wrappedListener)
    }
  },
  openLatestRelease: () => ipcRenderer.invoke('updates:openLatestRelease'),
  restartToUpdate: () => ipcRenderer.invoke('updates:restartToUpdate'),
}

const mcpApi: TideCodeMcpApi = {
  addServer: (input: McpAddServerInput, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:addServer', input, workspacePath),
  connectServer: (serverId: string, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:connectServer', serverId, workspacePath),
  disconnectServer: (serverId: string, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:disconnectServer', serverId, workspacePath),
  getState: (workspacePath?: string | null) => ipcRenderer.invoke('mcp:getState', workspacePath),
  onStateChange: (listener: (payload: { state: McpState; workspacePath: string | null }) => void) => {
    const wrappedListener = (_event: unknown, payload: { state: McpState; workspacePath: string | null }) =>
      listener(payload)
    ipcRenderer.on('mcp:stateChanged', wrappedListener)
    return () => {
      ipcRenderer.off('mcp:stateChanged', wrappedListener)
    }
  },
  releaseWorkspace: (workspacePath?: string | null) => ipcRenderer.invoke('mcp:releaseWorkspace', workspacePath),
  removeServer: (serverId: string, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:removeServer', serverId, workspacePath),
  refreshServer: (serverId: string, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:refreshServer', serverId, workspacePath),
  updateServer: (serverId: string, input: McpAddServerInput, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:updateServer', serverId, input, workspacePath),
  toggleTool: (serverId: string, toolName: string, enabled: boolean, workspacePath?: string | null) =>
    ipcRenderer.invoke('mcp:toggleTool', serverId, toolName, enabled, workspacePath),
}

const skillsApi: TideCodeSkillsApi = {
  createSkill: (input, workspacePath) => ipcRenderer.invoke('skills:createSkill', input, workspacePath),
  loadSkill: (skillName, workspacePath) => ipcRenderer.invoke('skills:loadSkill', skillName, workspacePath),
  listSkills: (workspacePath?: string | null) => ipcRenderer.invoke('skills:list', workspacePath),
  updateSkill: (location, input, workspacePath) =>
    ipcRenderer.invoke('skills:updateSkill', location, input, workspacePath),
}

const providersApi: TideCodeProvidersApi = {
  getProvidersState: (hydrate = false) => ipcRenderer.invoke('providers:state', hydrate),
  addCodexAccountWithOAuth: () => ipcRenderer.invoke('providers:codex:addAccountOauth'),
  connectCodexWithOAuth: () => ipcRenderer.invoke('providers:codex:connectOauth'),
  disconnectCodex: () => ipcRenderer.invoke('providers:codex:disconnect'),
  onStateChange: (listener: () => void) => {
    const wrappedListener = () => listener()
    ipcRenderer.on('providers:stateChanged', wrappedListener)
    return () => {
      ipcRenderer.off('providers:stateChanged', wrappedListener)
    }
  },
  saveApiKeyProvider: (input: SaveApiKeyProviderInput) => ipcRenderer.invoke('providers:apikey:save', input),
  removeApiKeyProvider: (providerId: ApiKeyProviderId) =>
    ipcRenderer.invoke('providers:apikey:remove', providerId),
  removeCodexAccount: (accountKey: string) => ipcRenderer.invoke('providers:codex:removeAccount', accountKey),
  switchCodexAccount: (accountKey: string) => ipcRenderer.invoke('providers:codex:switchAccount', accountKey),
}

const modelsApi: TideCodeModelsApi = {
  listCustomModels: () => ipcRenderer.invoke('models:custom:list'),
  listProviderModels: (providerId: ChatProviderId) => ipcRenderer.invoke('models:provider:list', providerId),
  saveCustomModel: (input: SaveCustomModelInput) => ipcRenderer.invoke('models:custom:save', input),
  removeCustomModel: (modelId: string) => ipcRenderer.invoke('models:custom:remove', modelId),
}

const runsApi: TideCodeRunsApi = {
  compactConversation: (input: CompactConversationInput) => ipcRenderer.invoke('chat:compactConversation', input),
  getCompactionState: (conversationId: string) => ipcRenderer.invoke('runs:getCompactionState', conversationId),
  getConversationRuntime: (conversationId: string, surface?: AppSettingsSurface) =>
    ipcRenderer.invoke('runs:getConversationRuntime', conversationId, surface),
  getPendingFollowUps: (streamId: string) => ipcRenderer.invoke('runs:getPendingFollowUps', streamId),
  getRunProjection: (runId: string) => ipcRenderer.invoke('runs:getProjection', runId),
  listActiveRuns: () => ipcRenderer.invoke('runs:listActive'),
  claimPendingFollowUps: (input: ClaimSharedFollowUpsInput) => ipcRenderer.invoke('runs:claimPendingFollowUps', input),
  onEvent: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('run-service:event', wrappedListener)
    return () => {
      ipcRenderer.off('run-service:event', wrappedListener)
    }
  },
  updateConversationRuntime: (input: UpdateConversationRuntimeInput) =>
    ipcRenderer.invoke('runs:updateConversationRuntime', input),
  updatePendingFollowUps: (input: UpdateSharedFollowUpsInput) =>
    ipcRenderer.invoke('runs:updatePendingFollowUps', input),
}

const chatApi: TideCodeChatApi = {
  cancelStream: (streamId: string, cancellation) => ipcRenderer.invoke('chat:stream:cancel', streamId, cancellation),
  compactConversation: (input: CompactConversationInput) => ipcRenderer.invoke('chat:compactConversation', input),
  estimateContextUsage: (input: EstimateContextUsageInput) => ipcRenderer.invoke('chat:context-usage:estimate', input),
  onStreamEvent: (listener: (event: ChatStreamEvent) => void) => {
    const wrappedListener = (_event: unknown, payload: ChatStreamEvent) => listener(payload)
    ipcRenderer.on('chat:stream:event', wrappedListener)
    return () => {
      ipcRenderer.off('chat:stream:event', wrappedListener)
    }
  },
  submitToolDecision: (input: SubmitToolDecisionInput) => ipcRenderer.invoke('chat:stream:submitToolDecision', input),
  startStream: (input: StartChatStreamInput) => ipcRenderer.invoke('chat:stream:start', input),
  updatePendingSteerMessages: (input: UpdatePendingSteerMessagesInput) =>
    ipcRenderer.invoke('chat:stream:updatePendingSteerMessages', input),
}

const gitApi: TideCodeGitApi = {
  checkoutBranch: (input) => ipcRenderer.invoke('git:checkoutBranch', input),
  commit: (input: GitCommitInput) => ipcRenderer.invoke('git:commit', input),
  createAndCheckoutBranch: (input) => ipcRenderer.invoke('git:createAndCheckoutBranch', input),
  discardFileChanges: (input: GitFileStageInput) => ipcRenderer.invoke('git:discardFileChanges', input),
  getBranches: (workspacePath: string) => ipcRenderer.invoke('git:getBranches', workspacePath),
  getHistoryCommitDetails: (input: GitHistoryCommitDetailsInput) => ipcRenderer.invoke('git:getHistoryCommitDetails', input),
  getDiffs: (workspacePath: string, options?: GitDiffLoadOptions) =>
    ipcRenderer.invoke('git:getDiffs', { options, workspacePath }),
  getHistoryPage: (input: GitHistoryPageInput) => ipcRenderer.invoke('git:getHistoryPage', input),
  getGitHubAuthStatus: (): Promise<GitHubAuthStatus> => ipcRenderer.invoke('git:getGitHubAuthStatus'),
  connectGitHub: (): Promise<GitHubDeviceLoginResult> => ipcRenderer.invoke('git:connectGitHub'),
  completeGitHubDeviceLogin: (): Promise<GitHubAuthStatus> => ipcRenderer.invoke('git:completeGitHubDeviceLogin'),
  onSourceControlChange: (listener: (event: GitSourceControlChangeEvent) => void) => {
    const wrappedListener = (_event: unknown, payload: GitSourceControlChangeEvent) => listener(payload)
    ipcRenderer.on('git:sourceControl:changed', wrappedListener)
    return () => {
      ipcRenderer.off('git:sourceControl:changed', wrappedListener)
    }
  },
  getStatus: (workspacePath: string) => ipcRenderer.invoke('git:getStatus', workspacePath),
  sync: (input: GitSyncInput) => ipcRenderer.invoke('git:sync', input),
  unwatchSourceControlChanges: (input: GitSourceControlWatchChangesInput) =>
    ipcRenderer.invoke('git:sourceControl:unwatch', input),
  watchSourceControlChanges: (input: GitSourceControlWatchChangesInput) =>
    ipcRenderer.invoke('git:sourceControl:watch', input),
  stageFiles: (input: GitFileStageBatchInput) => ipcRenderer.invoke('git:stageFiles', input),
  stageFile: (input: GitFileStageInput) => ipcRenderer.invoke('git:stageFile', input),
  unstageFiles: (input: GitFileStageBatchInput) => ipcRenderer.invoke('git:unstageFiles', input),
  unstageFile: (input: GitFileStageInput) => ipcRenderer.invoke('git:unstageFile', input),
  initRepository: (workspacePath: string) => ipcRenderer.invoke('git:init', workspacePath),
  publishToGitHub: (input: GitPublishInput) => ipcRenderer.invoke('git:publishToGitHub', input),
  publishToRemote: (input: GitPublishRemoteInput) => ipcRenderer.invoke('git:publishToRemote', input),
}


const workspaceApi: TideCodeWorkspaceApi = {
  createCheckpoint: (input: CreateWorkspaceCheckpointInput) => ipcRenderer.invoke('workspace:checkpoint:create', input),
  createRedoCheckpointFromSource: (sourceCheckpointId: string) =>
    ipcRenderer.invoke('workspace:checkpoint:createRedoFromSource', sourceCheckpointId),
  createRedoCheckpointFromSources: (sourceCheckpointIds: string[]) =>
    ipcRenderer.invoke('workspace:checkpoint:createRedoFromSources', sourceCheckpointIds),
  createEntry: (input) => ipcRenderer.invoke('workspace:explorer:createEntry', input),
  deleteEntry: (input) => ipcRenderer.invoke('workspace:explorer:deleteEntry', input),
  importEntry: (input: WorkspaceExplorerImportEntryInput) =>
    ipcRenderer.invoke('workspace:explorer:importEntry', input),
  pasteClipboardImage: (input: WorkspaceExplorerPasteClipboardImageInput) =>
    ipcRenderer.invoke('workspace:explorer:pasteClipboardImage', input),
  onExplorerChange: (listener: (event: WorkspaceExplorerChangeEvent) => void) => {
    const wrappedListener = (_event: unknown, payload: WorkspaceExplorerChangeEvent) => listener(payload)
    ipcRenderer.on('workspace:explorer:changed', wrappedListener)
    return () => {
      ipcRenderer.off('workspace:explorer:changed', wrappedListener)
    }
  },
  listDirectory: (input) => ipcRenderer.invoke('workspace:explorer:listDirectory', input),
  listRefactorCandidates: (input: WorkspaceRefactorCandidatesInput) =>
    ipcRenderer.invoke('workspace:refactorCandidates:list', input),
  readFile: (input) => ipcRenderer.invoke('workspace:explorer:readFile', input),
  readToolImagePreview: (absolutePath: string) => ipcRenderer.invoke('workspace:toolImagePreview:read', absolutePath),
  getTypeScriptProject: (input) => ipcRenderer.invoke('workspace:typescript:getProject', input),
  renameEntry: (input) => ipcRenderer.invoke('workspace:explorer:renameEntry', input),
  unwatchExplorerChanges: (input: WorkspaceExplorerWatchChangesInput) =>
    ipcRenderer.invoke('workspace:explorer:unwatch', input),
  updateExplorerWatchPaths: (input: WorkspaceExplorerWatchChangesInput) =>
    ipcRenderer.invoke('workspace:explorer:updateWatchPaths', input),
  transferEntry: (input) => ipcRenderer.invoke('workspace:explorer:transferEntry', input),
  watchExplorerChanges: (input: WorkspaceExplorerWatchChangesInput) =>
    ipcRenderer.invoke('workspace:explorer:watch', input),
  writeFile: (input) => ipcRenderer.invoke('workspace:explorer:writeFile', input),
  restoreCheckpoint: (checkpointId: string) => ipcRenderer.invoke('workspace:checkpoint:restore', checkpointId),
  restoreCheckpointSequence: (checkpointIds: string[]) =>
    ipcRenderer.invoke('workspace:checkpoint:restoreSequence', checkpointIds),
}

const fileDropApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
}

const clipboardApi = {
  clear: () => ipcRenderer.invoke('clipboard:clear'),
  isWorkspaceFilesCurrent: (input: {
    mode: 'copy' | 'cut'
    relativePaths: string[]
    workspaceRootPath: string
  }) => ipcRenderer.invoke('clipboard:isWorkspaceFilesCurrent', input),
  readFiles: () => ipcRenderer.invoke('clipboard:readFiles'),
  readWorkspaceFiles: () => ipcRenderer.invoke('clipboard:readWorkspaceFiles'),
  startWorkspaceFileDrag: (input: {
    mode: 'copy' | 'cut'
    relativePaths: string[]
    workspaceRootPath: string
  }) => ipcRenderer.invoke('workspace:explorer:startNativeDrag', input),
  writeWorkspaceFiles: (input: {
    mode: 'copy' | 'cut'
    relativePaths: string[]
    workspaceRootPath: string
  }) => ipcRenderer.invoke('clipboard:writeWorkspaceFiles', input),
}

const browserDevToolsApi: TideCodeBrowserDevToolsApi = {
  close: (input) => ipcRenderer.invoke('browser:closeDevTools', input),
  onClosed: (listener) => {
    const wrappedListener = (_event: unknown, webContentsId: number) => listener(webContentsId)
    ipcRenderer.on('browser:devToolsClosed', wrappedListener)
    return () => {
      ipcRenderer.off('browser:devToolsClosed', wrappedListener)
    }
  },
  onShortcut: (listener) => {
    const wrappedListener = (_event: unknown, webContentsId: number) => listener(webContentsId)
    ipcRenderer.on('browser:devToolsShortcut', wrappedListener)
    return () => {
      ipcRenderer.off('browser:devToolsShortcut', wrappedListener)
    }
  },
  open: (input) => ipcRenderer.invoke('browser:openDevTools', input),
}

const agentFrames = new Map<string, import('../src/types/browser').AgentBrowserFrame>()
ipcRenderer.on('browser:agentFrame', (_event, input: import('../src/types/browser').AgentBrowserFrame) => {
  agentFrames.set(input.tabId, input)
})
ipcRenderer.on('browser:terminateAgentTab', (_event, input: { tabId: string }) => {
  agentFrames.delete(input.tabId)
})
ipcRenderer.on('browser:agentCursor', (_event, input: { tabId: string; cursor: import('../src/types/browser').AgentBrowserCursor }) => {
  const frame = agentFrames.get(input.tabId)
  if (frame) agentFrames.set(input.tabId, { ...frame, cursor: input.cursor })
})
const browserPageActionsApi: TideCodeBrowserPageActionsApi = {
  onAgentCursor: (listener) => {
    const wrapped = (_event: unknown, input: Parameters<typeof listener>[0]) => listener(input)
    ipcRenderer.on('browser:agentCursor', wrapped)
    return () => ipcRenderer.off('browser:agentCursor', wrapped)
  },
  closeAgentTab: (input) => ipcRenderer.invoke('browser:closeAgentTab', input),
  listOpenAgentTabs: (input) => ipcRenderer.invoke('browser:listOpenAgentTabs', input),
  setAgentPreviewVisible: (input) => ipcRenderer.invoke('browser:setAgentPreviewVisible', input),
  getAgentFrame: (tabId) => agentFrames.get(tabId) ?? null,
  onAgentFrame: (listener) => {
    const wrapped = (_event: unknown, input: Parameters<typeof listener>[0]) => listener(input)
    ipcRenderer.on('browser:agentFrame', wrapped)
    return () => ipcRenderer.off('browser:agentFrame', wrapped)
  },
  onUrlOpen: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, request: Parameters<typeof listener>[0]) => listener(request)
    ipcRenderer.on('browser:openUrl', wrapped)
    return () => ipcRenderer.off('browser:openUrl', wrapped)
  },
  onZoomRequest: (listener) => {
    const wrapped = (_event: unknown, webContentsId: number, direction: 'in' | 'out') => listener(webContentsId, direction)
    ipcRenderer.on('browser:zoomRequested', wrapped)
    return () => ipcRenderer.off('browser:zoomRequested', wrapped)
  },
  onAgentTabOpen: (listener) => {
    const wrapped = (_event: unknown, input: { tabId: string; projectPath: string; url: string }) => listener(input)
    ipcRenderer.on('browser:openAgentTab', wrapped)
    return () => ipcRenderer.off('browser:openAgentTab', wrapped)
  },
  listAnnotations: (input) => ipcRenderer.invoke('browser:listAnnotations', input),
  saveAnnotation: (input) => ipcRenderer.invoke('browser:saveAnnotation', input),
  removeAnnotation: (input) => ipcRenderer.invoke('browser:removeAnnotation', input),
  registerAgentTab: (input) => ipcRenderer.invoke('browser:registerAgentTab', input),
  onAgentTabTermination: (listener) => {
    const wrappedListener = (_event: unknown, payload: { tabId: string; projectPath: string }) => {
      agentFrames.delete(payload.tabId)
      listener(payload)
    }
    ipcRenderer.on('browser:terminateAgentTab', wrappedListener)
    return () => ipcRenderer.off('browser:terminateAgentTab', wrappedListener)
  },
  createIncognitoTab: (input) => ipcRenderer.invoke('browser:createIncognitoTab', input),
  releaseIncognitoTab: (input) => ipcRenderer.invoke('browser:releaseIncognitoTab', input),
  screenshotAction: (input) => ipcRenderer.invoke('browser:screenshotAction', input),
  captureScreenshot: (input) => ipcRenderer.invoke('browser:captureScreenshot', input),
  getZoom: (input) => ipcRenderer.invoke('browser:getZoom', input),
  setZoom: (input) => ipcRenderer.invoke('browser:setZoom', input),
  clearCookies: (input) => ipcRenderer.invoke('browser:clearCookies', input),
  clearCache: (input) => ipcRenderer.invoke('browser:clearCache', input),
}

const browserFaviconsApi: TideCodeBrowserFaviconsApi = {
  get: (webContentsId) => ipcRenderer.invoke('browser:getFavicon', webContentsId),
}

const terminalApi: TideCodeTerminalApi = {
  attachSession: (input) => ipcRenderer.invoke('terminal:attachSession', input),
  closeSession: (input: CloseTerminalSessionInput) => ipcRenderer.invoke('terminal:closeSession', input),
  createSession: (input: CreateTerminalSessionInput) => ipcRenderer.invoke('terminal:createSession', input),
  detachSession: (input) => ipcRenderer.invoke('terminal:detachSession', input),
  getSession: (input) => ipcRenderer.invoke('terminal:getSession', input),
  getEnvironmentSnapshot: (workspaceRootPath) => ipcRenderer.invoke('terminal:getEnvironmentSnapshot', workspaceRootPath),
  listSessions: () => ipcRenderer.invoke('terminal:listSessions'),
  openExternalLink: (input: OpenExternalTerminalLinkInput) => ipcRenderer.invoke('terminal:openExternalLink', input),
  onData: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('terminal:session:data', wrappedListener)
    return () => {
      ipcRenderer.off('terminal:session:data', wrappedListener)
    }
  },
  onExit: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('terminal:session:exit', wrappedListener)
    return () => {
      ipcRenderer.off('terminal:session:exit', wrappedListener)
    }
  },
  onTabClosed: (listener) => {
    const wrappedListener = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)
    ipcRenderer.on('terminal:remoteTabClosed', wrappedListener)
    return () => {
      ipcRenderer.off('terminal:remoteTabClosed', wrappedListener)
    }
  },
  resizeSession: (input: ResizeTerminalSessionInput) => ipcRenderer.invoke('terminal:resizeSession', input),
  writeToSession: (input: WriteTerminalSessionInput) => ipcRenderer.invoke('terminal:writeToSession', input),
}

const remoteHostApi: TideCodeRemoteHostBridgeApi = {
  clearWebCredentials: () => ipcRenderer.invoke('remote:host:clearWebCredentials'),
  emitEvent: (event: RemoteBridgeEvent) => ipcRenderer.send('remote:bridge:event', event),
  getConfiguration: () => ipcRenderer.invoke('remote:host:getConfiguration'),
  getStatus: () => ipcRenderer.invoke('remote:host:getStatus'),
  onStatus: (listener) => {
    const wrappedListener = (_event: unknown, status: Parameters<typeof listener>[0]) => listener(status)
    ipcRenderer.on('remote:host:status', wrappedListener)
    return () => {
      ipcRenderer.off('remote:host:status', wrappedListener)
    }
  },
  updateNetwork: (input) => ipcRenderer.invoke('remote:host:updateNetwork', input),
  updateWebAuth: (input) => ipcRenderer.invoke('remote:host:updateWebAuth', input),
}

contextBridge.exposeInMainWorld('tidecodeHistory', historyApi)
contextBridge.exposeInMainWorld('tidecodeApp', appApi)
contextBridge.exposeInMainWorld('tidecodeModels', modelsApi)
contextBridge.exposeInMainWorld('tidecodeMcp', mcpApi)
contextBridge.exposeInMainWorld('tidecodeSettings', settingsApi)
contextBridge.exposeInMainWorld('tidecodeUpdates', updatesApi)
contextBridge.exposeInMainWorld('tidecodeProviders', providersApi)
contextBridge.exposeInMainWorld('tidecodeSkills', skillsApi)
contextBridge.exposeInMainWorld('tidecodeChat', chatApi)
contextBridge.exposeInMainWorld('tidecodeRuns', runsApi)
contextBridge.exposeInMainWorld('tidecodeGit', gitApi)
contextBridge.exposeInMainWorld('tidecodeBrowserDevTools', browserDevToolsApi)
contextBridge.exposeInMainWorld('tidecodeBrowserFavicons', browserFaviconsApi)
contextBridge.exposeInMainWorld('tidecodeBrowserPageActions', browserPageActionsApi)
contextBridge.exposeInMainWorld('tidecodeFileDrop', fileDropApi)
contextBridge.exposeInMainWorld('tidecodeClipboard', clipboardApi)
contextBridge.exposeInMainWorld('tidecodeWorkspace', workspaceApi)
contextBridge.exposeInMainWorld('tidecodeTerminal', terminalApi)
contextBridge.exposeInMainWorld('tidecodeRemoteHost', remoteHostApi)
