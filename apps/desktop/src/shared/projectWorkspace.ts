import type { ProjectImage } from './projectPreview'
import type { WorkspaceState } from './workspaceState'
import type { GitAction, GitActionResult, GitBranchList, GitCommit, GitDiff, GitDiffRequest, GitDiscardReview, GitFile, GitSnapshot } from './projectGit'

export interface WorkspaceProject {
  id: string
  name: string
  locationHint: string
  rootPath: string
}

export function projectAbsolutePath(project: WorkspaceProject | undefined, relative: string) {
  const root = project?.rootPath
  if (!root) return relative
  const separator = root.startsWith('/') ? '/' : '\\'
  return root + (root.endsWith(separator) ? '' : separator) + relative.split('/').join(separator)
}

export function projectLocationHint(project: WorkspaceProject, projects: readonly WorkspaceProject[]) {
  return projects.some(item => item.id !== project.id && item.name.toLowerCase() === project.name.toLowerCase())
    ? project.locationHint : undefined
}

export interface ProjectSelection {
  token: string
  existingProjectId?: string
}

export interface WorkspaceEntry {
  name: string
  kind: 'directory' | 'file'
}

export interface ProjectMentionEntry { path: string; kind: WorkspaceEntry['kind'] }

const directoryCollator = new Intl.Collator()
export function compareWorkspaceEntries(a: WorkspaceEntry, b: WorkspaceEntry) {
  if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
  return directoryCollator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

export const directoryPageSize = 512

export interface DirectoryListing {
  entries: WorkspaceEntry[]
  limited: boolean
}

export type WorkspaceResult<T> = { ok: true; value: T } | { ok: false; message: string }

export interface ProjectChange {
  directory: string
  /** Null means the watcher did not name a single changed entry. */
  names: string[] | null
}

export interface ProjectWatchUpdate {
  projectId: string
  subscription: string
  changes: ProjectChange[]
  unavailable: string[]
}

export interface ProjectTransferSource {
  token: string
}

export interface ProjectDocument {
  text: string
  version: string
  readOnlyReason?: string
  largePreview?: true
}

export interface ProjectDocumentFailure {
  ok: false
  message: string
  conflict?: boolean
}

export type ProjectDocumentResult = { ok: true; value: ProjectDocument } | ProjectDocumentFailure

export interface ProjectSearchOptions {
  matchCase: boolean
  wholeWord: boolean
  regex: boolean
}

export interface ProjectSearchMatch {
  path: string
  line: number
  column: number
  length: number
  before: string
  match: string
  after: string
}

export interface ProjectSearchResults {
  matches: ProjectSearchMatch[]
  limited: boolean
}

export interface ProjectReplaceRequest {
  searchRequest: string
  target: Pick<ProjectSearchMatch, 'path' | 'line' | 'column'> | 'all'
  replacement: string
  preserveCase: boolean
}

export interface ProjectReplaceOutcome {
  changed: string[]
  replaced: number
  skipped: { path: string; reason: string }[]
}

export interface ProjectBatchEntry { path: string; folder: boolean }
export type ProjectClipboardPaste = { kind: 'internal' } | { kind: 'imported'; count: number } | { kind: 'empty' }
export interface ProjectBatchOutcome { completed: (ProjectBatchEntry & { destination?: string })[]; error?: string }

export interface ProjectWorkspaceBridge {
  gitSnapshot: (projectId: string, knownHistory?: string) => Promise<WorkspaceResult<GitSnapshot<GitCommit[] | null>>>
  gitBranch: (projectId: string) => Promise<WorkspaceResult<string | null>>
  gitBranches: (projectId: string) => Promise<WorkspaceResult<GitBranchList>>
  gitCommitFiles: (projectId: string, commit: GitCommit['id']) => Promise<WorkspaceResult<GitFile[]>>
  gitDiff: (projectId: string, request: GitDiffRequest) => Promise<WorkspaceResult<GitDiff>>
  prepareGitDiscard: (projectId: string, paths: string[]) => Promise<WorkspaceResult<GitDiscardReview>>
  gitAction: (projectId: string, request: GitAction) => Promise<WorkspaceResult<GitActionResult>>
  cancelGitSync: (projectId: string, request: string) => Promise<void>
  replaceProjectMatches: (projectId: string, request: ProjectReplaceRequest) => Promise<WorkspaceResult<ProjectReplaceOutcome>>
  searchProject: (id: string, request: string, query: string, options: ProjectSearchOptions) => Promise<WorkspaceResult<ProjectSearchResults>>
  cancelSearch: (request: string) => Promise<void>
  listProjects: () => Promise<WorkspaceResult<WorkspaceProject[]>>
  readWorkspaceState: () => Promise<WorkspaceResult<WorkspaceState | null>>
  saveWorkspaceState: (state: WorkspaceState) => Promise<WorkspaceResult<void>>
  pickProject: () => Promise<WorkspaceResult<ProjectSelection | null>>
  saveProject: (token: string) => Promise<WorkspaceResult<WorkspaceProject>>
  cancelProject: (token: string) => Promise<void>
  findMentionFiles: (projectId: string, request: string, query: string) => Promise<WorkspaceResult<{ entries: ProjectMentionEntry[]; limited: boolean }>>
  cancelMentionFiles: (request: string) => Promise<void>
  inspectFiles: (projectId: string, paths: string[]) => Promise<WorkspaceResult<{ present: string[]; missing: string[] }>>
  listDirectory: (projectId: string, relativePath: string, after?: WorkspaceEntry) => Promise<WorkspaceResult<DirectoryListing>>
  readTextFile: (projectId: string, relativePath: string) => Promise<WorkspaceResult<string>>
  watchDirectories: (projectId: string, subscription: string, directories: string[]) => Promise<WorkspaceResult<void>>
  stopWatching: (subscription: string) => Promise<void>
  onProjectChange: (receive: (update: ProjectWatchUpdate) => void) => () => void
  captureEntries: (projectId: string, entries: ProjectBatchEntry[], slot: 'clipboard' | 'mutation' | 'drag') => Promise<WorkspaceResult<ProjectTransferSource>>
  pasteClipboard: (projectId: string, directory: string, token?: string) => Promise<WorkspaceResult<ProjectClipboardPaste>>
  nativeFileDragSupported: boolean
  startNativeDrag: (projectId: string, token: string) => Promise<WorkspaceResult<void>>
  getDroppedPaths: (files: File[]) => string[]
  transferEntries: (projectId: string, token: string, directory: string, move: boolean) => Promise<WorkspaceResult<ProjectBatchOutcome>>
  recycleEntries: (projectId: string, token: string) => Promise<WorkspaceResult<ProjectBatchOutcome>>
  listUndoEntries: (projectId: string) => Promise<WorkspaceResult<string[]>>
  undoRecycleEntries: (projectId: string, expected: string[]) => Promise<WorkspaceResult<ProjectBatchOutcome>>
  captureFile: (projectId: string, relativePath: string, slot: 'clipboard' | 'drag' | 'mutation') => Promise<WorkspaceResult<ProjectTransferSource>>
  transferFile: (projectId: string, token: string, directory: string, move: boolean) => Promise<WorkspaceResult<string>>
  importDroppedEntries: (projectId: string, directory: string, files: File[]) => Promise<WorkspaceResult<number>>
  copyPath: (projectId: string, relativePath: string, relative: boolean) => Promise<WorkspaceResult<void>>
  captureFolder: (projectId: string, relativePath: string, slot?: 'mutation' | 'clipboard') => Promise<WorkspaceResult<ProjectTransferSource>>
  renameFolder: (projectId: string, token: string, basename: string) => Promise<WorkspaceResult<string>>
  moveFolder: (projectId: string, token: string, directory: string) => Promise<WorkspaceResult<string>>
  renameFile: (projectId: string, token: string, basename: string) => Promise<WorkspaceResult<string>>
  recycleFile: (projectId: string, token: string, confirmedName: string) => Promise<WorkspaceResult<void>>
  undoRecycleFile: (projectId: string) => Promise<WorkspaceResult<string>>
  createEntry: (projectId: string, parent: string, name: string, folder: boolean) => Promise<WorkspaceResult<string>>
  openMarkdownWebLink: (projectId: string, url: string) => Promise<WorkspaceResult<void>>
  readImage: (projectId: string, relativePath: string) => Promise<WorkspaceResult<ProjectImage>>
  readDocument: (projectId: string, relativePath: string, purpose?: 'editor-preview') => Promise<WorkspaceResult<ProjectDocument>>
  saveDocument: (projectId: string, relativePath: string, expected: string, draft: string) => Promise<ProjectDocumentResult>
}
