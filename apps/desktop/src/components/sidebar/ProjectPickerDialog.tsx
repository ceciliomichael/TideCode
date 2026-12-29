import { Check, Folder, FolderPlus } from 'lucide-react'
import type { ChatProject } from '../../hooks/useConversations'
import { projectLocationHint } from '../../shared/projectWorkspace'
import { CommandPalette, type CommandItem } from '../ui/components/command-palette/CommandPalette'
import styles from './ChatDialogs.module.css'

interface ProjectPickerDialogProps {
  projects: ChatProject[]
  selectedId: string | null
  onAddProject: () => void
  onSelect: (id: string) => void
  onClose: () => void
}

export function ProjectPickerDialog({
  projects, selectedId, onSelect, onClose, onAddProject,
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
