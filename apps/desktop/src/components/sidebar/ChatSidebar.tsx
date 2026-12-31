import { useState } from 'react'
import { Archive, ChevronDown, Folder, FolderPlus, ListFilter, MessageCircle, Search, Settings } from 'lucide-react'
import { Button, IconButton } from '../ui/components/button/Button'
import { DropdownMenu } from '../ui/components/dropdown-menu/DropdownMenu'
import { EmptyState } from '../ui/components/empty-state/EmptyState'
import { Input } from '../ui/components/input/Input'
import { SidebarContent, SidebarFooter, SidebarHeader, SidebarItem } from '../ui/components/sidebar/Sidebar'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { ALL_PROJECTS, ARCHIVED_PROJECT, type ChatProject, type Conversation } from '../../hooks/useConversations'
import type { AppLanguage } from '../../hooks/useAppSettings'
import { ThreadItem } from './ThreadItem'
import styles from './ChatSidebar.module.css'
import compactField from '../../shared/CompactField.module.css'

export interface ThreadListProps {
  conversations: Conversation[]
  activeId: string | undefined
  language: AppLanguage
  onPin: (id: string) => void
  onArchive: (id: string) => void
  onDelete: (id: string) => void
  onSelectChat: (id: string) => void
}

interface ConversationRowsProps extends ThreadListProps {
  archived: boolean
  searching: boolean
}

export function ConversationRows({
  conversations, activeId, language, onPin, onArchive, onDelete, onSelectChat, archived, searching,
}: ConversationRowsProps) {
  return (
    <SidebarContent aria-label="Conversation history" className={styles.history}>
      {conversations.map(conversation => (
        <ThreadItem
          key={conversation.id}
          conversation={conversation}
          active={conversation.id === activeId}
          language={language}
          onSelect={() => onSelectChat(conversation.id)}
          onPin={() => onPin(conversation.id)}
          onArchive={() => onArchive(conversation.id)} onDelete={() => onDelete(conversation.id)}
        />
      ))}
      {!conversations.length && (
        <EmptyState
          size="compact"
          className={styles.empty}
          title={searching ? 'No matching threads' : archived ? 'No archived threads' : 'No conversations yet'}
          description={searching ? 'Try a different search.' : archived ? 'Archived threads appear here.' : 'Start a new chat to see it here.'}
          icon={searching ? <Search size={16} /> : archived ? <Archive size={16} /> : <MessageCircle size={16} />}
        />
      )}
    </SidebarContent>
  )
}

interface ChatSidebarProps extends ThreadListProps {
  projects: ChatProject[]
  projectId: string
  query: string
  onQueryChange: (query: string) => void
  onFilterChange: (id: string) => void
  onOpenProjects: () => void
  onAddProject: () => void
  onOpenSettings: () => void
}

export function ChatSidebar({
  conversations, projects, projectId, query, onQueryChange, onFilterChange,
  onOpenProjects, onAddProject, onOpenSettings, ...threadActions
}: ChatSidebarProps) {
  const [sortByTitle, setSortByTitle] = useState(false)
  const archived = projectId === ARCHIVED_PROJECT
  const projectLabel = projects.find(project => project.id === projectId)?.name
  const filterLabel = archived ? 'Archived' : 'All threads'
  const search = query.trim().toLowerCase()
  const visible = conversations
    .filter(conversation => {
      const name = projects.find(project => project.id === conversation.projectId)?.name ?? 'Unassigned'
      const inScope = projectId === ALL_PROJECTS || archived || conversation.projectId === projectId
      return inScope && conversation.archived === archived &&
        (!search || conversation.title.toLowerCase().includes(search) || name.toLowerCase().includes(search))
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
      (sortByTitle ? a.title.localeCompare(b.title, threadActions.language) : b.updatedAt - a.updatedAt))

  return (
    <>
      <SidebarHeader className={styles.header}>
        <Input
          aria-label="Search threads and projects"
          placeholder="Search threads and projects"
          leadingIcon={<Search size={16} />}
          value={query}
          onValueChange={onQueryChange}
          variant="outline"
          className={compactField.field}
        />
        <div className={styles.projectRow}>
          <DropdownMenu
            className={styles.filterMenu}
            label="Filter threads"
            iconOnly
            triggerContent={<ListFilter size={16} />}
            triggerProps={{ variant: 'ghost', size: 'md' }}
            items={[
              { id: 'all', label: 'All threads', group: 'Show', onSelect: () => onFilterChange(ALL_PROJECTS) },
              { id: 'archived', label: 'Archived', group: 'Show', onSelect: () => onFilterChange(ARCHIVED_PROJECT) },
              { id: 'recent', label: 'Most recent' + (sortByTitle ? '' : ' (selected)'), group: 'Sort', onSelect: () => setSortByTitle(false) },
              { id: 'title', label: 'Title' + (sortByTitle ? ' (selected)' : ''), group: 'Sort', onSelect: () => setSortByTitle(true) },
            ]}
          />
          <div className={styles.projectSelector}>
            <Button
              aria-label={projectLabel ? 'Projects: ' + projectLabel : 'Projects (' + filterLabel + ')'}
              aria-haspopup="dialog"
              leadingIcon={<Folder size={16} />}
              trailingIcon={<ChevronDown size={16} />}
              variant="ghost"
              align="start"
              onClick={onOpenProjects}
            >
              {projectLabel ?? filterLabel}
            </Button>
          </div>
          <Tooltip content="Add project" side="bottom">
            <IconButton variant="ghost" label="Add project" onClick={onAddProject}>
              <FolderPlus size={16} />
            </IconButton>
          </Tooltip>
        </div>
      </SidebarHeader>

      <ConversationRows {...threadActions} conversations={visible} archived={archived} searching={Boolean(search)} />

      <SidebarFooter className={styles.footer}>
        <SidebarItem icon={<Settings size={16} />} onClick={onOpenSettings}>Settings</SidebarItem>
      </SidebarFooter>
    </>
  )
}
