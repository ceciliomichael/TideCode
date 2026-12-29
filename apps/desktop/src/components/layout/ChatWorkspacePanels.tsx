import { Activity, type ReactNode } from 'react'
import { Code, Files, GitBranch, GitCompareArrows, PanelRight, Search } from 'lucide-react'
import { IconButton } from '../ui/components/button/Button'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './ChatWorkspacePanels.module.css'
import type { GitDiffRequest } from '../../shared/projectGit'
import type { AiTaskModelSelection } from '../../shared/ai'
import type { ProjectGitReader } from '../source-control/projectGitReader'
import { SourceControlPanel, type HistoryDiffLabel, type SourceControlViewState } from '../source-control/SourceControlPanel'

const panels = {
  source: { title: 'Source Control', Icon: GitBranch },
  explorer: { title: 'Explorer', Icon: Files },
  search: { title: 'Search', Icon: Search },
  file: { title: 'File', Icon: Code },
  diff: { title: 'Diff', message: 'Select a file change in chat to review its diff.', Icon: GitCompareArrows },
}

export type ChatWorkspaceTool = keyof typeof panels

export function ChatWorkspacePanelActions({ active, onToggle }: {
  active: ChatWorkspaceTool | null
  onToggle: () => void
}) {
  const label = active === null ? 'Open side panel' : 'Collapse side panel'
  return (
    <Tooltip content={label} side="bottom">
      <IconButton label={label} aria-expanded={active !== null} size="sm" variant="ghost" onClick={onToggle}>
        <PanelRight size={17} />
      </IconButton>
    </Tooltip>
  )
}

export function ChatWorkspacePanel({ gitTaskModel, tool, sourceOpen, sourceState, tabs, projectId, hasDraft, onFilesChanged, diffContent, navigationContent, fileContent, onOpenDiff, reader }: {
  gitTaskModel: AiTaskModelSelection | null
  tool: ChatWorkspaceTool | null; projectId?: string
  reader?: ProjectGitReader
  sourceOpen: boolean
  sourceState?: SourceControlViewState
  tabs: ReactNode
  diffContent?: ReactNode
  navigationContent?: ReactNode
  fileContent?: ReactNode
  onOpenDiff?: (request: GitDiffRequest, historyLabel?: HistoryDiffLabel) => void
  hasDraft?: (paths?: readonly string[]) => boolean; onFilesChanged?: (paths?: string[]) => void
}) {
  const { title } = panels[tool ?? 'source']
  const { message, Icon } = panels.diff
  return (
    <aside className={styles.panel} aria-label={tool ? title + ' panel' : undefined} data-chat-workspace-panel={tool ? '' : undefined}>
      {tabs}
      {sourceOpen && <Activity mode={tool === 'source' ? 'visible' : 'hidden'}>
        <div className={styles.content}>
          <SourceControlPanel key={projectId ?? 'none'} projectId={projectId} gitTaskModel={gitTaskModel} viewState={sourceState} reader={reader} quietInitialRead alwaysShowChanges hasDraft={hasDraft} onFilesChanged={onFilesChanged} onOpenDiff={onOpenDiff} />
        </div>
      </Activity>}
      {navigationContent}
      {fileContent}
      {diffContent ?? (tool === 'diff' && <div className={styles.empty}>
        <EmptyState size="compact" icon={<Icon size={24} />} title={title} description={message} />
      </div>)}
    </aside>
  )
}
