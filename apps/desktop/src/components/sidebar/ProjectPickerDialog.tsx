import { Archive, Check, Folder, FolderPlus, Layers } from 'lucide-react'
import { ALL_PROJECTS, ARCHIVED_PROJECT, type ChatProject } from '../../hooks/useConversations'
import { projectLocationHint } from '../../shared/projectWorkspace'
import { CommandPalette, type CommandItem } from '../ui/components/command-palette/CommandPalette'
import styles from './ChatDialogs.module.css'

interface ProjectPickerDialogProps {
  projects: ChatProject[]
  selectedId: string | null
  includeThreadFilters?: boolean
  onAddProject: () => void
  onSelect: (id: string) => void
  onClose: () => void
}

export function ProjectPickerDialog({
  projects, selectedId, includeThreadFilters = false, onSelect, onClose, onAddProject,
}: ProjectPickerDialogProps) {
  const items: CommandItem[] = projects.map(project => {
    const location = projectLocationHint(project, projects)
    const current = project.id === selectedId
    return {
      id: project.id,
      label: project.name,
      group: 'Your projects',
      icon: current ? <Check /> : <Folder />,
      current,
      trailingContent: [location, current ? 'Current project' : undefined].filter(Boolean).join(' · ') || undefined,
      keywords: location ? [location] : undefined,
      onSelect: () => onSelect(project.id),
    }
  })
  if (includeThreadFilters) {
    const filters = [
      { id: ALL_PROJECTS, label: 'All projects', icon: <Layers /> },
      { id: ARCHIVED_PROJECT, label: 'Archived', icon: <Archive /> },
    ]
    items.unshift(...filters.map(filter => ({
      ...filter,
      current: selectedId === filter.id,
      icon: selectedId === filter.id ? <Check /> : filter.icon,
      group: 'Show',
      onSelect: () => onSelect(filter.id),
    })))
  }
  items.push({
    id: 'add-project',
    label: 'Add project',
    group: projects.length ? 'Actions' : 'No projects yet',
    icon: <FolderPlus />,
    onSelect: onAddProject,
  })

  return (
    <CommandPalette
      open
      onOpenChange={(open) => { if (!open) onClose() }}
      title="Select project"
      searchLabel="Search projects"
      placeholder="Search projects"
      emptyContent={projects.length ? 'No matching projects.' : 'No projects yet'}
      items={items}
      filter="substring"
      closeOnSelect={false}
      className={`${styles.palette} ${styles.projectPalette}`}
    />
  )
}
