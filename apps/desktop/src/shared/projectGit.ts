export interface GitFile {
  path: string
  status: 'A' | 'M' | 'D' | 'R' | 'U'
  previousPath?: string
  untracked?: boolean
}

export interface GitCommit {
  id: string
  parents: string[]
  subject: string
  body: string
  author: string
  authoredAt: string
}

export interface GitChanges {
  staged: GitFile[]
  unstaged: GitFile[]
  version: string
  limited: boolean
}

export type GitSnapshot<History = GitCommit[]> =
  | { kind: 'not-repository' | 'git-unavailable' }
  | ({ kind: 'repository'; branch: string; head: string; hasRemote: boolean; upstream: string;
      canPush: boolean; canOpenPullRequest: boolean; ahead: number; behind: number; historyKey?: string; history: History } & GitChanges)

export type GitDiffRequest =
  | { kind: 'staged' | 'unstaged'; path: string }
  | { kind: 'commit'; commit: string; path: string }

export interface GitDiff {
  before: string
  after: string
}

export interface GitDiscardReview {
  version: string
  paths: string[]
}

export type GitCommitStep = 'commit' | 'push' | 'pull-request'

export type GitAction =
  | { kind: 'stage' | 'unstage' | 'discard'; paths: string[]; version: string }
  | { kind: 'commit'; message: string; branch: string; step: GitCommitStep; version: string; expectedBranch?: string }
  | { kind: 'fetch' | 'pull' | 'push' }
  | { kind: 'sync'; id: string; branch: string; upstream: string; version: string }

export interface GitCommitDetails {
  id?: string
  branch: string
  stagedFiles: number
  message: string
  pushStatus: 'local' | 'pushed' | 'failed'
  destination?: string
}

export interface GitSyncDetails {
  branch: string
  upstream: string
  pulled: number
  pushed: number
  stopped: boolean
}

export interface GitActionResult {
  syncDetails?: GitSyncDetails
  commitDetails?: GitCommitDetails
  message: string
  committed?: boolean
  pullRequest?: string
}
