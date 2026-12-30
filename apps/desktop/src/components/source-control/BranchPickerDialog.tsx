import { useEffect, useState } from 'react'
import { Check, Cloud, GitBranch, GitCommitHorizontal, GitBranchPlus, Tag } from 'lucide-react'
import type { GitBranchChoice, GitBranchList, GitBranchOperation } from '../../shared/projectGit'
import type { WorkspaceResult } from '../../shared/projectWorkspace'
import { useNotificationMessage } from '../../hooks/useNotificationMessage'
import { CommandPalette, type CommandItem } from '../ui/components/command-palette/CommandPalette'
import styles from '../sidebar/ChatDialogs.module.css'

interface BranchPickerDialogProps {
  projectId: string
  onSwitch: (operation: GitBranchOperation) => Promise<WorkspaceResult<unknown>>
  onClose: () => void
}

type Start = { ref: string; commit: string; name: string }
type Step = 'branches' | 'source' | 'name' | 'detached'

export function BranchPickerDialog({ projectId, onSwitch, onClose }: BranchPickerDialogProps) {
  const [listed, setListed] = useState<GitBranchList>()
  const [error, setError] = useState('')
  useNotificationMessage('Source Control', !listed ? error : undefined, 'error', projectId)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState<Step>('branches')
  const [query, setQuery] = useState('')
  const [start, setStart] = useState<Start>()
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

  function navigate(next: Step, selected?: Start) {
    setStep(next)
    setStart(selected)
    setQuery('')
    setError('')
  }

  async function choose(kind: GitBranchOperation['kind'], selected: Start, name?: string) {
    if (!listed || busy) return
    if (kind === 'switch-branch' && selected.ref === listed.current) { onClose(); return }
    setBusy(true)
    const base = { ref: selected.ref, commit: selected.commit, current: listed.current, head: listed.head }
    const operation: GitBranchOperation = kind === 'create-branch' ? { ...base, kind, name: name ?? '' } : { ...base, kind }
    try {
      const result = await onSwitch(operation)
      if (result.ok) onClose()
      else setError(result.message)
    } catch { setError('Could not complete the Git branch operation.') }
    finally { setBusy(false) }
  }

  const head: Start | undefined = listed?.head ? { ref: 'HEAD', commit: listed.head,
    name: listed.current ? listed.current.slice('refs/heads/'.length) : 'Detached HEAD' } : undefined
  const branches = listed ? [...listed.branches].sort((a, b) =>
    Number(b.ref === listed.current) - Number(a.ref === listed.current)) : []
  const refItem = (branch: GitBranchChoice): CommandItem => {
    const current = branch.ref === listed?.current
    return {
      id: branch.ref, label: branch.name, current,
      description: [branch.author, branch.commit.slice(0, 8), branch.subject].filter(Boolean).join(' · '),
      keywords: [branch.commit, branch.relativeTime, branch.upstream ?? ''],
      group: branch.tag ? 'Tags' : branch.remote ? 'Remote branches' : 'Local branches',
      icon: current ? <Check /> : branch.tag ? <Tag /> : branch.remote ? <Cloud /> : <GitBranch />,
      trailingContent: [current ? 'Current' : '', branch.relativeTime].filter(Boolean).join(' · '),
      onSelect: () => {
        if (step === 'source') navigate('name', branch)
        else void choose(step === 'detached' || branch.tag ? 'detach-head' : 'switch-branch', branch)
      },
    }
  }
  const back: CommandItem = { id: 'back', label: 'Back to branches', onSelect: () => navigate('branches') }
  let items: CommandItem[] = []
  if (listed && !error) {
    if (step === 'branches') {
      items = [
        { id: 'create', label: 'Create branch', icon: <GitBranchPlus />, group: 'Actions', disabled: !head,
          description: 'Create and switch from the current commit', onSelect: () => navigate('name', head) },
        { id: 'create-from', label: 'Create branch from…', icon: <GitBranchPlus />, group: 'Actions',
          description: 'Choose a local branch, remote branch, or tag', disabled: !branches.length, onSelect: () => navigate('source') },
        { id: 'detach', label: 'Checkout detached…', icon: <GitCommitHorizontal />, group: 'Actions',
          description: 'Checkout a commit without switching to a branch', disabled: !head && !branches.length, onSelect: () => navigate('detached') },
        ...branches.filter(branch => !branch.tag).map(refItem),
      ]
    } else if (step === 'name') {
      items = [{ id: 'create-name', label: query ? 'Create branch ' + query : 'Enter a branch name', icon: <GitBranchPlus />,
        description: 'From ' + (start?.name ?? 'HEAD'), disabled: !query.trim() || !start,
        onSelect: () => { if (start) void choose('create-branch', start, query) } }, back]
    } else {
      items = [back, ...(step === 'detached' && head ? [{ id: 'head', label: 'Current commit (' + head.commit.slice(0, 8) + ')',
        icon: <GitCommitHorizontal />, group: 'Current commit', onSelect: () => { void choose('detach-head', head) } }] : []), ...branches.map(refItem)]
    }
  }
  const label = step === 'name' ? 'Branch name' : step === 'source' ? 'Choose starting ref' : step === 'detached' ? 'Checkout detached' : 'Search branches'
  return <CommandPalette
    open
    onOpenChange={open => { if (!open && !busy) onClose() }}
    title={step === 'branches' ? 'Switch branch' : label}
    searchLabel={label}
    placeholder={label}
    value={query}
    onValueChange={value => { setQuery(value); if (error && listed) setError('') }}
    items={items}
    loading={busy || (!listed && !error)}
    emptyContent={error || (listed?.branches.length ? 'No matching refs.' : 'No branches yet.')}
    filter={step === 'name' ? 'external' : 'substring'}
    closeOnSelect={false}
    className={`${styles.palette} ${styles.projectPalette}`}
  />
}
