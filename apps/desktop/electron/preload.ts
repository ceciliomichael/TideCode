import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ProjectWatchUpdate, ProjectWorkspaceBridge } from '../src/shared/projectWorkspace'
import type { TerminalProjectUpdate, TerminalWorkspaceBridge } from '../src/shared/terminalWorkspace'

contextBridge.exposeInMainWorld('tidecodeAppearance', {
  setTheme: (theme: 'light' | 'dark' | 'system') => ipcRenderer.invoke('tidecode:appearance', theme),
})

const settings: import('../src/shared/appSettings').AppSettingsBridge = {
  read: () => ipcRenderer.invoke('tidecode:settings:read'),
  write: value => ipcRenderer.invoke('tidecode:settings:write', value),
}
contextBridge.exposeInMainWorld('tidecodeSettings', settings)

const mcp: import('../src/shared/mcp').McpBridge = {
  state:()=>ipcRenderer.invoke('tidecode:mcp:state'),
  edit:id=>ipcRenderer.invoke('tidecode:mcp:edit',id),
  save:(input,id)=>ipcRenderer.invoke('tidecode:mcp:save',input,id),
  importJson:json=>ipcRenderer.invoke('tidecode:mcp:import',json),
  connect:id=>ipcRenderer.invoke('tidecode:mcp:connect',id),
  disconnect:id=>ipcRenderer.invoke('tidecode:mcp:disconnect',id),
  remove:id=>ipcRenderer.invoke('tidecode:mcp:remove',id),
  refresh:id=>ipcRenderer.invoke('tidecode:mcp:refresh',id),
  toggleTool:(id,name,enabled)=>ipcRenderer.invoke('tidecode:mcp:toggle',id,name,enabled),
  onChange:receive=>{
    const handler=(_event:Electron.IpcRendererEvent,state:import('../src/shared/mcp').McpState)=>receive(state)
    ipcRenderer.on('tidecode:mcp:changed',handler)
    return ()=>{ipcRenderer.removeListener('tidecode:mcp:changed',handler)}
  },
}
contextBridge.exposeInMainWorld('tidecodeMcp',mcp)

const skills:import('../src/shared/skills').SkillsBridge={
  state:()=>ipcRenderer.invoke('tidecode:skills:state'),
  detail:name=>ipcRenderer.invoke('tidecode:skills:detail',name),
  save:(draft,original)=>ipcRenderer.invoke('tidecode:skills:save',draft,original),
  importFolder:()=>ipcRenderer.invoke('tidecode:skills:import'),
  toggle:(name,enabled)=>ipcRenderer.invoke('tidecode:skills:toggle',name,enabled),
  openFolder:name=>ipcRenderer.invoke('tidecode:skills:open-folder',name),
}
contextBridge.exposeInMainWorld('tidecodeSkills',skills)

const projects: ProjectWorkspaceBridge = {
  gitSnapshot: (id, knownHistory) => ipcRenderer.invoke('tidecode:projects:git-snapshot', id, knownHistory),
  gitBranch: id => ipcRenderer.invoke('tidecode:projects:git-branch', id),
  gitBranches: id => ipcRenderer.invoke('tidecode:projects:git-branches', id),
  gitCommitFiles: (id, commit) => ipcRenderer.invoke('tidecode:projects:git-commit-files', id, commit),
  gitDiff: (id, request) => ipcRenderer.invoke('tidecode:projects:git-diff', id, request),
  prepareGitDiscard: (id, paths) => ipcRenderer.invoke('tidecode:projects:git-prepare-discard', id, paths),
  gitAction: (id, request) => ipcRenderer.invoke('tidecode:projects:git-action', id, request),
  cancelGitSync: async (id, request) => { await ipcRenderer.invoke('tidecode:projects:cancel-git-sync', id, request) },
  replaceProjectMatches: (id, request) => ipcRenderer.invoke('tidecode:projects:replace-matches', id, request),
  searchProject: (id, request, query, options) => ipcRenderer.invoke('tidecode:projects:search', id, request, query, options),
  cancelSearch: async request => { await ipcRenderer.invoke('tidecode:projects:cancel-search', request) },
  listProjects: () => ipcRenderer.invoke('tidecode:projects:list'),
  readWorkspaceState: () => ipcRenderer.invoke('tidecode:projects:read-workspace-state'),
  saveWorkspaceState: state => ipcRenderer.invoke('tidecode:projects:save-workspace-state', state),
  pickProject: () => ipcRenderer.invoke('tidecode:projects:pick'),
  saveProject: token => ipcRenderer.invoke('tidecode:projects:save', token),
  cancelProject: async token => { await ipcRenderer.invoke('tidecode:projects:cancel', token) },
  findMentionFiles: (id, request, query) => ipcRenderer.invoke('tidecode:projects:mention-files', id, request, query),
  cancelMentionFiles: request => ipcRenderer.invoke('tidecode:projects:cancel-mention', request),
  inspectFiles: (id, paths) => ipcRenderer.invoke('tidecode:projects:inspect-files', id, paths),
  listDirectory: (id, relative, after) => ipcRenderer.invoke('tidecode:projects:directory', id, relative, after),
  readTextFile: (id, relative) => ipcRenderer.invoke('tidecode:projects:file', id, relative),
  watchDirectories: (id, subscription, directories) => ipcRenderer.invoke('tidecode:projects:watch', id, subscription, directories),
  stopWatching: async subscription => { await ipcRenderer.invoke('tidecode:projects:unwatch', subscription) },
  onProjectChange: receive => {
    const handle = (_event: Electron.IpcRendererEvent, update: ProjectWatchUpdate) => receive(update)
    ipcRenderer.on('tidecode:projects:changed', handle)
    return () => { ipcRenderer.removeListener('tidecode:projects:changed', handle) }
  },
  captureEntries: (id, entries, slot) => ipcRenderer.invoke('tidecode:projects:capture-entries', id, entries, slot),
  pasteClipboard: (id, directory, token) => ipcRenderer.invoke('tidecode:projects:paste-clipboard', id, directory, token),
  nativeFileDragSupported: process.platform === 'win32',
  startNativeDrag: (id, token) => ipcRenderer.invoke('tidecode:projects:start-native-drag', id, token),
  getDroppedPaths: files => files.slice(0, 129).map(file => webUtils.getPathForFile(file)),
  transferEntries: (id, token, directory, move) => ipcRenderer.invoke('tidecode:projects:transfer-entries', id, token, directory, move),
  recycleEntries: (id, token) => ipcRenderer.invoke('tidecode:projects:recycle-entries', id, token),
  listUndoEntries: id => ipcRenderer.invoke('tidecode:projects:list-undo-entries',id),
  undoRecycleEntries: (id,expected) => ipcRenderer.invoke('tidecode:projects:undo-recycle-entries', id,expected),
  captureFile: (id, relative, slot) => ipcRenderer.invoke('tidecode:projects:capture', id, relative, slot),
  transferFile: (id, token, folder, move) => ipcRenderer.invoke('tidecode:projects:transfer', id, token, folder, move),
  importDroppedEntries: (id, folder, files) => {
    const paths = files.slice(0, 129).map(file => webUtils.getPathForFile(file)).filter(Boolean)
    return ipcRenderer.invoke('tidecode:projects:import-drop', id, folder, paths)
  },
  copyPath: (id, reference, relative) => ipcRenderer.invoke('tidecode:projects:copy-path', id, reference, relative),
  captureFolder: (id, relative, slot = 'mutation') => ipcRenderer.invoke('tidecode:projects:capture', id, relative, slot, true),
  renameFolder: (id, token, name) => ipcRenderer.invoke('tidecode:projects:rename-folder', id, token, name),
  moveFolder: (id, token, directory) => ipcRenderer.invoke('tidecode:projects:rename-folder', id, token, undefined, directory),
  renameFile: (id, token, name) => ipcRenderer.invoke('tidecode:projects:rename-file', id, token, name),
  recycleFile: (id, token, confirmedName) => ipcRenderer.invoke('tidecode:projects:recycle-file', id, token, confirmedName),
  undoRecycleFile: id => ipcRenderer.invoke('tidecode:projects:undo-recycle', id),
  createEntry: (id, folder, name, directory) => ipcRenderer.invoke('tidecode:projects:create-entry', id, folder, name, directory),
  openMarkdownWebLink: (id, url) => ipcRenderer.invoke('tidecode:projects:markdown-web-link', id, url),
  readImage: (id, relative) => ipcRenderer.invoke('tidecode:projects:image', id, relative),
  readDocument: (id, relative, purpose) => ipcRenderer.invoke('tidecode:projects:document', id, relative, purpose),
  saveDocument: (id, relative, expected, text) => ipcRenderer.invoke('tidecode:projects:save-document', id, relative, expected, text),
}

contextBridge.exposeInMainWorld('tidecodeProjects', projects)

const terminal: TerminalWorkspaceBridge = {
  open: (id, size, request) => ipcRenderer.invoke('tidecode:terminal:open', id, size, request),
  ready: (project, id) => ipcRenderer.invoke('tidecode:terminal:ready', project, id),
  input: (project, id, data) => ipcRenderer.invoke('tidecode:terminal:input', project, id, data),
  resize: (project, id, size) => ipcRenderer.invoke('tidecode:terminal:resize', project, id, size),
  acknowledge: (project, id, sequence) => ipcRenderer.invoke('tidecode:terminal:acknowledge', project, id, sequence),
  end: (project, id) => ipcRenderer.invoke('tidecode:terminal:end', project, id),
  onUpdate: receive => {
    const handle = (_event: Electron.IpcRendererEvent, update: TerminalProjectUpdate) => receive(update)
    ipcRenderer.on('tidecode:terminal:update', handle)
    return () => { ipcRenderer.removeListener('tidecode:terminal:update', handle) }
  },
}
contextBridge.exposeInMainWorld('tidecodeTerminal', terminal)

// One IPC listener regardless of how many historical terminal blocks are open.
const terminalStatusListeners = new Set<(event:import('../src/shared/ai').TerminalStatusEvent)=>void>()
const terminalStatusChanged = (_event:Electron.IpcRendererEvent, state:import('../src/shared/ai').TerminalStatusEvent) => {
  for (const receive of terminalStatusListeners) receive(state)
}
const ai: import('../src/shared/ai').AiBridge = {
  state: () => ipcRenderer.invoke('tidecode:ai:state'),
  previewSystemContext: (projectId,threadId,beforeTurnId,includeHistory) => ipcRenderer.invoke('tidecode:ai:preview-system-context',projectId,threadId,beforeTurnId,includeHistory),
  signIn: id => ipcRenderer.invoke('tidecode:ai:sign-in', id),
  cancelSignIn: () => ipcRenderer.invoke('tidecode:ai:cancel-sign-in'),
  select: id => ipcRenderer.invoke('tidecode:ai:select', id),
  disconnect: id => ipcRenderer.invoke('tidecode:ai:disconnect', id),
  refreshModels: () => ipcRenderer.invoke('tidecode:ai:refresh-models'),
  setModelEnabled: (id, enabled, profileId) => ipcRenderer.invoke('tidecode:ai:set-model-enabled', id, enabled, profileId),
  saveCustomProvider: input => ipcRenderer.invoke('tidecode:ai:save-custom-provider', input),
  updateCustomModel: (profileId, modelId, reasoning, contextWindowTokens) => ipcRenderer.invoke('tidecode:ai:update-custom-model', profileId, modelId, reasoning, contextWindowTokens),
  removeCustomProvider: id => ipcRenderer.invoke('tidecode:ai:remove-custom-provider', id),
  refreshCustomProvider: id => ipcRenderer.invoke('tidecode:ai:refresh-custom-provider', id),
  manageUsage: () => ipcRenderer.invoke('tidecode:ai:manage-usage'),
  generateGitMessage: request => ipcRenderer.invoke('tidecode:ai:generate-git-message', request),
  cancelGitMessage: id => ipcRenderer.invoke('tidecode:ai:cancel-git-message', id),
  start: request => ipcRenderer.invoke('tidecode:ai:start', request),
  followUps: () => ipcRenderer.invoke('tidecode:ai:follow-ups'),
  enqueueFollowUp: (runId,input) => ipcRenderer.invoke('tidecode:ai:enqueue-follow-up',runId,input),
  removeFollowUp: id => ipcRenderer.invoke('tidecode:ai:remove-follow-up',id),
  moveFollowUp: (id,beforeId) => ipcRenderer.invoke('tidecode:ai:move-follow-up',id,beforeId),
  cancel: (id, withdrawEmpty) => ipcRenderer.invoke('tidecode:ai:cancel', id, withdrawEmpty),
  terminalStatus:(threadId,id)=>ipcRenderer.invoke('tidecode:ai:terminal-status',threadId,id),
  onTerminalStatus:receive=>{
    if(!terminalStatusListeners.size)ipcRenderer.on('tidecode:ai:terminal-status-changed',terminalStatusChanged)
    terminalStatusListeners.add(receive)
    return ()=>{
      terminalStatusListeners.delete(receive)
      if(!terminalStatusListeners.size)ipcRenderer.removeListener('tidecode:ai:terminal-status-changed',terminalStatusChanged)
    }
  },
  terminateTerminal:(threadId,id)=>ipcRenderer.invoke('tidecode:ai:terminate-terminal',threadId,id),
  decideApproval: (runId,proposalId,decision) => ipcRenderer.invoke('tidecode:ai:decide-approval',runId,proposalId,decision),
  onMutationGuardRelease:receive=>{
    const handle=(_event:Electron.IpcRendererEvent,id:string)=>receive(id)
    ipcRenderer.on('tidecode:ai:mutation-guard-release',handle)
    return ()=>ipcRenderer.removeListener('tidecode:ai:mutation-guard-release',handle)
  },
  onMutationGuard: receive => {
    const handle=(_event:Electron.IpcRendererEvent,request:import('../src/shared/ai').MutationGuardRequest)=>{
      let safe=false
      try{safe=receive(request)}catch{/* Fail closed. */}
      void ipcRenderer.invoke('tidecode:ai:mutation-guard-reply',request.id,safe)
    }
    ipcRenderer.on('tidecode:ai:mutation-guard',handle)
    return ()=>ipcRenderer.removeListener('tidecode:ai:mutation-guard',handle)
  },
  onWorkspaceChanged: receive=>{
    const handle=(_event:Electron.IpcRendererEvent,projectId:string,paths:string[])=>receive(projectId,paths)
    ipcRenderer.on('tidecode:ai:workspace-changed',handle)
    return ()=>ipcRenderer.removeListener('tidecode:ai:workspace-changed',handle)
  },
  readToolDiff:(runId,receiptId,relative)=>ipcRenderer.invoke('tidecode:ai:read-tool-diff',runId,receiptId,relative),
  previewRevert:(threadId,turnId,tailId,draft)=>ipcRenderer.invoke('tidecode:ai:preview-revert',threadId,turnId,tailId,draft),
  saveRevertDraft:(id,draft)=>ipcRenderer.invoke('tidecode:ai:save-revert-draft',id,draft),
  redoRevert:id=>ipcRenderer.invoke('tidecode:ai:redo-revert',id),
  pendingReverts:()=>ipcRenderer.invoke('tidecode:ai:pending-reverts'),
  onRunEvent: receive => {
    const handler = (_event: Electron.IpcRendererEvent, part: import('../src/shared/ai').AiRunEvent) => receive(part)
    ipcRenderer.on('tidecode:ai:run-event', handler)
    return () => { ipcRenderer.removeListener('tidecode:ai:run-event', handler) }
  },
}
contextBridge.exposeInMainWorld('tidecodeAi', ai)

const chatHistory: import('../src/shared/chatHistory').ChatHistoryBridge = {
  attachImage: (id,input) => ipcRenderer.invoke('tidecode:chat:attach-image',id,input),
  discardAttachments: (id,aliases) => ipcRenderer.invoke('tidecode:chat:discard-attachments',id,aliases),
  listAttachments: id => ipcRenderer.invoke('tidecode:chat:list-attachments',id),
  attachmentPreview: (id,alias) => ipcRenderer.invoke('tidecode:chat:attachment-preview',id,alias),
  list: () => ipcRenderer.invoke('tidecode:chat:list'),
  read: (id,defer) => ipcRenderer.invoke('tidecode:chat:read',id,defer),
  readActivity: (id,runId) => ipcRenderer.invoke('tidecode:chat:read-activity',id,runId),
  branch: (id,turnId) => ipcRenderer.invoke('tidecode:chat:branch',id,turnId),
  update: (id,patch) => ipcRenderer.invoke('tidecode:chat:update',id,patch),
  deleteArchived: id => ipcRenderer.invoke('tidecode:chat:delete',id),
}
contextBridge.exposeInMainWorld('tidecodeChatHistory',chatHistory)
