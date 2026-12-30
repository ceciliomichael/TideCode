import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GitAction, GitActionResult, GitSnapshot } from '../../shared/projectGit'
import type { WorkspaceResult } from '../../shared/projectWorkspace'

import { ProjectGitReader } from './projectGitReader'

export function useProjectGit(projectId?: string, onBranchRead?: (id: string, name: string | null) => void, sharedReader?: ProjectGitReader) {
  const reader = useMemo(() => sharedReader ?? (projectId ? new ProjectGitReader(projectId) : undefined), [projectId, sharedReader])
  const [snapshot, setSnapshot] = useState<GitSnapshot | undefined>(() => reader?.snapshot)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inAction = useRef(false)
  const reading = useRef(false)
  const revision = useRef(0)
  const mountedProject = useRef<string | undefined>(undefined)
  const invalidateReads = useCallback(() => {
    revision.current++
    reading.current = false
  }, [])

  const refresh = useCallback(async (force = false, acceptFresh = false) => {
    const bridge = window.tidecodeProjects
    if (!projectId || mountedProject.current !== projectId || !bridge || !reader || inAction.current || (reading.current && !force)) return
    const request = ++revision.current
    reading.current = true
    const recoverBranch = async () => {
      // Status can exceed its safety limits even in a valid repo. Keep the
      // footer independent on this error path without a second normal poll.
      if (!onBranchRead) return
      const fallback = await bridge.gitBranch(projectId).catch(() => undefined)
      if (revision.current === request) onBranchRead(projectId, fallback?.ok ? fallback.value : null)
    }
    try {
      // Mount and idle warm-up share a request. Manual/post-action refreshes
      // bypass it and request a fresh log even when HEAD is unchanged.
      const result = await reader.read(force, acceptFresh)
      if (revision.current !== request) return
      if (result.ok) {
        const next = result.value
        onBranchRead?.(projectId, next.kind === 'repository' ? next.branch || 'Detached HEAD' : null)
        setSnapshot(next)
        setError('')
      } else {
        setSnapshot(undefined)
        setError(result.message)
        await recoverBranch()
      }
    } catch {
      if (revision.current === request) {
        setError('Could not refresh Source Control.')
        await recoverBranch()
      }
    } finally {
      if (revision.current === request) reading.current = false
    }
  }, [projectId, onBranchRead, reader])

  useEffect(() => {
    if (!projectId) return
    mountedProject.current = projectId
    const whenVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    void refresh(false, true)
    const timer = window.setInterval(whenVisible, 8_000)
    window.addEventListener('focus', whenVisible)
    return () => {
      mountedProject.current = undefined
      invalidateReads()
      clearInterval(timer)
      window.removeEventListener('focus', whenVisible)
    }
  }, [projectId, refresh, invalidateReads])

  // The status-bar branch picker uses the same reader, so a completed
  // external Source Control action updates a mounted panel immediately.
  useEffect(() => reader?.subscribe(() => {
    const next = reader.snapshot
    if (!next || !projectId || inAction.current || mountedProject.current !== projectId) return
    invalidateReads()
    setSnapshot(next)
    setError('')
    onBranchRead?.(projectId, next.kind === 'repository' ? next.branch || 'Detached HEAD' : null)
  }), [reader, projectId, onBranchRead, invalidateReads])

  async function run(action: GitAction): Promise<WorkspaceResult<GitActionResult>> {
    if (!projectId || !window.tidecodeProjects || inAction.current) {
      return { ok: false, message: 'Wait for the current Git action to finish.' }
    }
    inAction.current = true
    invalidateReads()
    setBusy(true)
    try { return await window.tidecodeProjects.gitAction(projectId, action) }
    catch { return { ok: false, message: 'Could not complete this Git action.' } }
    finally {
      inAction.current = false
      setBusy(false)
      await refresh(true)
    }
  }

  return { snapshot, error, busy, refresh, run }
}
