import { useEffect, useState } from 'react'
import { Check, GitBranch } from 'lucide-react'
import type { GitBranchChoice, GitBranchList } from '../../shared/projectGit'
import type { WorkspaceResult } from '../../shared/projectWorkspace'
import { CommandPalette, type CommandItem } from '../ui/components/command-palette/CommandPalette'
import styles from '../sidebar/ChatDialogs.module.css'

interface BranchPickerDialogProps {
  projectId: string
  onSwitch: (branch: GitBranchChoice, listed: GitBranchList) => Promise<WorkspaceResult<unknown>>
  onClose: () => void
}

export function BranchPickerDialog({ projectId, onSwitch, onClose }: BranchPickerDialogProps) {
  const [listed, setListed] = useState<GitBranchList>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    const bridge = window.tidecodeProjects
    if (!bridge) { setError('Git is unavailable.'); return }
    void bridge.gitBranches(projectId).then(result => {
      if (!active) return
      if (result.ok) setListed(result.value)
      else setError(result.message)
    }).catch(() => { if (active) setError('Could not list Git branches.') })
    return () => { active = false }
  }, [projectId])

  async function choose(branch: GitBranchChoice) {
    if (!listed || busy) return
    if (branch.ref === listed.current) { onClose(); return }
    setBusy(true)
    try {
      const result = await onSwitch(branch, listed)
      if (result.ok) onClose()
      else setError(result.message)
    } catch { setError('Could not switch branches.') }
    finally { setBusy(false) }
  }

  const branches = listed ? [...listed.branches].sort((a, b) =>
    Number(b.ref === listed.current) - Number(a.ref === listed.current)) : []
  const items: CommandItem[] = error ? [] : branches.map(branch => {
    const current = branch.ref === listed?.current
    return {
      id: branch.ref, label: branch.name, current,
      group: branch.remote ? 'Remote branches' : 'Local branches',
      icon: current ? <Check /> : <GitBranch />,
      trailingContent: current ? 'Current branch' : branch.remote ? 'Create tracking branch' : undefined,
      onSelect: () => { void choose(branch) },
    }
  })
  return <CommandPalette
    open
    onOpenChange={open => { if (!open && !busy) onClose() }}
    title="Switch branch"
    searchLabel="Search branches"
    placeholder="Search branches"
    items={items}
    loading={busy || (!listed && !error)}
    emptyContent={error || (listed?.branches.length ? 'No matching branches.' : 'No branches yet.')}
    filter="substring"
    closeOnSelect={false}
    className={`${styles.palette} ${styles.projectPalette}`}
  />
}
