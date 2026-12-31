import { useState } from 'react'
import { Archive, ArchiveRestore, Trash2, ChevronRight, Folder, FolderPlus, History, MessageSquareText, Pin, PinOff, Settings, SquarePen } from 'lucide-react'
import { ALL_PROJECTS, UNASSIGNED_PROJECT, type ChatProject, type Conversation } from '../../hooks/useConversations'
import type { AppLanguage } from '../../hooks/useAppSettings'
import { projectLocationHint } from '../../shared/projectWorkspace'
import { CommandPalette, type CommandItem } from '../ui/components/command-palette/CommandPalette'
import styles from './ChatDialogs.module.css'

type Page = 'commands' | 'projects' | 'history'

interface NewChatDialogProps {
  conversations: Conversation[]
  projects: ChatProject[]
  projectId: string
  currentProjectId?: string
  editorView: boolean
  initialPage?: 'commands' | 'history'
  language: AppLanguage
  onNewChat: (id: string) => void
  onChooseProject: () => void
  onSelectChat: (id: string) => void
  activeThreadId?: string
  onPinThread: (id: string) => void
  onArchiveThread: (id: string) => void
  onDeleteThread: (id: string) => void
  onAddProject: () => void
  onOpenSettings: () => void
  onClose: () => void
}

export function NewChatDialog({
  conversations, projects, projectId, currentProjectId, language, editorView, initialPage = 'commands',
  onNewChat, onChooseProject, onSelectChat, activeThreadId, onPinThread, onArchiveThread, onDeleteThread, onAddProject, onOpenSettings, onClose,
}: NewChatDialogProps) {
  const [page, setPage] = useState<Page>(initialPage)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const choosingProject = page === 'projects'
  const showingHistory = page === 'history'
  const target = projects.find(project => project.id === projectId)
  // In Chat View the sidebar filter is not the open thread's workspace.
  const activeProjectId = conversations.find(thread => thread.id === activeThreadId)?.projectId
  const newThreadTarget = editorView ? target : projects.find(project => project.id === (activeProjectId ?? (currentProjectId && currentProjectId !== UNASSIGNED_PROJECT ? currentProjectId : projectId)))
  const historySearchLabel = target ? 'Search chat history in ' + target.name : 'Search chat history'
  const launcherSearchLabel = editorView ? 'Search commands and threads' : 'Search commands, projects, and threads'
  const recent = conversations.filter(conversation => !conversation.archived &&
    (!editorView || conversation.projectId === target?.id))
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const dateFormat = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' })
  const relativeFormat = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  function formatUpdatedAt(timestamp: number) {
    const minutes = Math.floor(Math.max(0, Date.now() - timestamp) / 60_000)
    if (minutes === 0) return 'Just now'
    if (minutes < 60) return relativeFormat.format(-minutes, 'minute')
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return relativeFormat.format(-hours, 'hour')
    const days = Math.floor(hours / 24)
    return days < 7 ? relativeFormat.format(-days, 'day') : dateFormat.format(timestamp)
  }
  const recentResults = query.trim() ? recent : recent.slice(0, 10)

  function chooseProject() {
    setQuery('')
    setPage('projects')
  }

  function threadItem(conversation: Conversation, group: string): CommandItem {
    return {
      id: 'thread-' + conversation.id,
      label: conversation.title,
      current: conversation.id === activeThreadId,
      description: editorView ? undefined : projects.find(project => project.id === conversation.projectId)?.rootPath ?? 'Unassigned',
      descriptionTruncate: editorView ? undefined : 'middle',
      trailingContent: editorView ? undefined : formatUpdatedAt(conversation.updatedAt),
      icon: <MessageSquareText />,
      group,
      onSelect: () => onSelectChat(conversation.id),
    }
  }

  const items: CommandItem[] = [
    ...(editorView || newThreadTarget ? [{
      id: 'new-thread',
      label: 'New thread',
      icon: <SquarePen />,
      group: 'Actions',
      onSelect: () => onNewChat(newThreadTarget?.id ?? UNASSIGNED_PROJECT),
    }] : []),
    ...(!editorView && projectId === ALL_PROJECTS ? [{
      id: 'new-thread-unassigned',
      label: 'New thread without project',
      icon: <SquarePen />,
      group: 'Actions',
      onSelect: () => onNewChat(UNASSIGNED_PROJECT),
    }] : []),
    ...(!editorView ? [{
      id: 'choose-project',
      label: 'New thread in...',
      trailingContent: <ChevronRight size={18} strokeWidth={2} />,
      icon: <SquarePen />,
      group: 'Actions',
      keywords: ['choose project'],
      onSelect: chooseProject,
    }] : []),
    ...(!editorView ? [{
      id: 'add-project', label: 'Add project', icon: <FolderPlus />, group: 'Actions', onSelect: onAddProject,
    }] : []),
    { id: 'settings', label: 'Open settings', icon: <Settings />, group: 'Actions', onSelect: onOpenSettings },
    ...recentResults.map(conversation => threadItem(conversation, 'Recent threads')),
  ]

  const projectItems: CommandItem[] = projects.map(project => ({
    id: project.id,
    label: project.name,
    current: project.id === projectId,
    group: 'Projects',
    icon: <Folder />,
    trailingContent: projectLocationHint(project, projects),
    onSelect: () => onNewChat(project.id),
  }))
  if (choosingProject) {
    projectItems.push({ id: 'add-project', label: 'Add project', icon: <FolderPlus />, group: projects.length ? 'Actions' : 'No projects yet', onSelect: onAddProject })
  }

  const historyItems: CommandItem[] = []
  if (showingHistory) {
    if (target) {
      historyItems.push({
        id: 'history-view',
        label: archived ? 'Show recent threads' : 'Show archived threads',
        icon: archived ? <History /> : <Archive />,
        group: 'Actions',
        onSelect: () => setArchived(current => !current),
      })
      const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const threads = conversations.filter(conversation => conversation.projectId === target.id &&
        conversation.archived === archived && terms.every(term => conversation.title.toLowerCase().includes(term)))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
      const group = archived ? 'Archived threads' : 'Recent threads'
      for (const thread of threads) {
        historyItems.push({
          id: 'thread-' + thread.id,
          label: thread.title,
          current: thread.id === activeThreadId,
          icon: <MessageSquareText />,
          group,
          onSelect: () => onSelectChat(thread.id),
        })
        if (!archived) {
          historyItems.push(
            {
              id: 'pin-thread-' + thread.id,
              label: (thread.pinned ? 'Unpin thread ' : 'Pin thread ') + thread.title,
              icon: thread.pinned ? <PinOff data-history-pinned /> : <Pin />,
              group,
              onSelect: () => onPinThread(thread.id),
            },
            {
              id: 'archive-thread-' + thread.id,
              label: 'Archive thread ' + thread.title,
              icon: <Archive />,
              group,
              onSelect: () => onArchiveThread(thread.id),
            },
          )
        } else {
          historyItems.push(
            { id: 'restore-thread-' + thread.id, label: 'Restore thread ' + thread.title, icon: <ArchiveRestore />, group, onSelect: () => onArchiveThread(thread.id) },
            { id: 'delete-thread-' + thread.id, label: 'Delete thread ' + thread.title, icon: <Trash2 />, group, onSelect: () => onDeleteThread(thread.id) },
          )
        }
      }
      if (!threads.length) {
        historyItems.push({ id: 'history-empty', group, disabled: true,
          label: terms.length ? 'No matching threads' : archived ? 'No archived threads' : 'No conversations yet',
          onSelect: () => {} })
      }
    } else {
      historyItems.push({
        id: 'history-project',
        label: projects.length ? 'Choose project' : 'Add project',
        icon: projects.length ? <Folder /> : <FolderPlus />,
        group: projects.length ? 'No project selected' : 'No projects yet',
        onSelect: projects.length ? onChooseProject : onAddProject,
      })
    }
  }

  return (
    <CommandPalette
      open
      onOpenChange={(open) => { if (!open) onClose() }}
      onCancel={(event) => {
        if (choosingProject) {
          event.preventDefault()
          setQuery('')
          setPage('commands')
        }
      }}
      title={showingHistory ? 'Chat history' : choosingProject ? 'New thread in project' : 'Commands, projects, and threads'}
      searchLabel={showingHistory ? historySearchLabel : choosingProject ? 'Search projects' : launcherSearchLabel}
      placeholder={showingHistory ? historySearchLabel
        : choosingProject ? 'Search projects...' : editorView ? launcherSearchLabel : launcherSearchLabel + '...'}
      value={query}
      onValueChange={setQuery}
      items={showingHistory ? historyItems : choosingProject ? projectItems : items}
      emptyContent={choosingProject ? 'No matching projects.' : 'No matching commands or threads.'}
      filter={showingHistory ? 'external' : 'substring'}
      closeOnSelect={false}
      className={[
        styles.palette,
        editorView && styles.editorPalette,
        editorView && page === 'commands' && styles.editorLauncher,
        showingHistory && styles.historyPalette,
      ].filter(Boolean).join(' ')}
    />
  )
}
