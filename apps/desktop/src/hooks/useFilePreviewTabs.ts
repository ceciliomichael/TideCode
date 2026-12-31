import { useState } from 'react'
import { sourcePreviewType } from '../shared/projectPreview'

export interface FilePreviewTab {
  projectId: string
  source: string
  path: string
  kind: 'svg' | 'markdown'
}

export function filePreviewTabId(tab: FilePreviewTab) { return tab.kind + '-preview:' + tab.source }

export function useFilePreviewTabs(projectId: string | null, sources: readonly string[], activeSource?: string) {
  const [previews, setPreviews] = useState<FilePreviewTab[]>([])
  const [selected, setSelected] = useState<{ projectId: string; source: string }>()
  const tabs = previews.filter(tab => tab.projectId === projectId && sources.includes(tab.source))
  const active = selected && selected.projectId === projectId && selected.source === activeSource
    ? tabs.find(tab => tab.source === selected.source) : undefined

  function show(source: string, reset = false) {
    const kind = sourcePreviewType(source)
    if (!projectId || !kind) return
    setPreviews(previous => {
      const entry = previous.find(tab => tab.projectId === projectId && tab.source === source)
      if (!entry) return [...previous, { projectId, source, path: source, kind }]
      return reset && entry.path !== source ? previous.map(tab => tab === entry ? { ...tab, path: source } : tab) : previous
    })
    setSelected({ projectId, source })
  }

  function close(source: string, descendants = false) {
    const matches = (tab: { projectId: string; source: string }) => tab.projectId === projectId &&
      (tab.source === source || (descendants && tab.source.startsWith(source + '/')))
    setPreviews(previous => previous.filter(tab => !matches(tab)))
    setSelected(previous => previous && matches(previous) ? undefined : previous)
  }

  function closeProjectPaths(id: string, paths: ReadonlySet<string>) {
    const matches = (tab: { projectId: string; source: string }) =>
      tab.projectId === id && paths.has(tab.source)
    setPreviews(previous => previous.filter(tab => !matches(tab)))
    setSelected(previous => previous && matches(previous) ? undefined : previous)
  }

  function page(path: string) {
    if (active?.kind !== 'svg') return
    setPreviews(previous => previous.map(tab => tab === active ? { ...tab, path } : tab))
  }

  return { tabs, allTabs: previews, active, show, close, closeProjectPaths, page, deselect: () => setSelected(undefined) }
}
