import { useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { FileExplorerNode } from '../components/ui/components/file-explorer/FileExplorer'

function visibleEntries(tree: FileExplorerNode[], expanded: ReadonlySet<string>) {
  const entries = new Map<string, { node: FileExplorerNode; position: number; parent?: string }>()
  const ordered: FileExplorerNode[] = []
  function append(nodes: FileExplorerNode[], parent?: string) {
    for (const node of nodes) {
      if (node.renderInline) continue
      entries.set(node.id, { node, position: ordered.length, parent })
      ordered.push(node)
      if (node.children && expanded.has(node.id)) append(node.children, node.id)
    }
  }
  append(tree)
  return { entries, ordered }
}

interface ExplorerSelectionOptions {
  projectId: string | null
  tree: FileExplorerNode[]
  expanded: readonly string[]
  active?: string
  toggleFolder: (id: string) => void
  revealEntry: (id: string, focus?: boolean) => void
}
interface Selection { ids: ReadonlySet<string>; anchor?: string; cursor?: string }
const empty: Selection = { ids: new Set() }
const selectable = (id: string) => id !== '' && !id.startsWith(':')

export function useExplorerSelection({ projectId, tree, expanded, active, toggleFolder, revealEntry }: ExplorerSelectionOptions) {
  const [perProject, setPerProject] = useState<ReadonlyMap<string, Selection>>(() => new Map())
  const expandedSet = useMemo(() => new Set(expanded), [expanded])
  const { entries, ordered } = useMemo(() => visibleEntries(tree, expandedSet), [tree, expandedSet])
  const explicit = projectId ? perProject.get(projectId) : undefined
  const fallback = useMemo(() => active !== undefined && entries.has(active) ? { ids: new Set([active]), anchor: active, cursor: active } : empty, [active, entries])
  const state = explicit ?? fallback
  const selectedIds = useMemo(() => new Set([...state.ids].filter(id => entries.has(id))), [state.ids, entries])
  const selected = state.cursor !== undefined && entries.has(state.cursor) ? state.cursor : selectedIds.values().next().value
  const selectedNodes = useMemo(() => ordered.filter(node => selectedIds.has(node.id)), [ordered, selectedIds])

  function update(change: (current: Selection) => Selection) {
    if (!projectId) return
    setPerProject(previous => {
      const current = previous.get(projectId) ?? fallback
      const next = change(current)
      if (next === current) return previous
      const selections = new Map(previous)
      selections.set(projectId, next)
      return selections
    })
  }
  function select(id: string) { update(current => current.ids.size===1 && current.ids.has(id) && current.cursor===id && current.anchor===id ? current : ({ ids: new Set([id]), cursor: id, anchor: id })) }
  function toggle(id: string) {
    if (!selectable(id)) return
    update(current => {
      const ids = new Set([...current.ids].filter(value => entries.has(value) && selectable(value)))
      if (ids.has(id)) ids.delete(id); else ids.add(id)
      return { ids, anchor: id, cursor: id }
    })
  }
  function range(id: string, additive = false) {
    if (!selectable(id)) return
    update(current => {
      const anchor = current.anchor && entries.has(current.anchor) && selectable(current.anchor) ? current.anchor :
        current.cursor && entries.has(current.cursor) && selectable(current.cursor) ? current.cursor : id
      const from = entries.get(anchor)!.position, to = entries.get(id)!.position
      const ids = new Set(additive ? [...current.ids].filter(value => entries.has(value) && selectable(value)) : [])
      for (const node of ordered.slice(Math.min(from,to),Math.max(from,to)+1)) if (selectable(node.id)) ids.add(node.id)
      return { ids, anchor, cursor: id }
    })
  }
  function onModifierClick(event: MouseEvent<HTMLButtonElement>, id: string) {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) return
    event.preventDefault()
    if (event.shiftKey) range(id, event.ctrlKey || event.metaKey)
    else toggle(id)
  }
  function replace(id: string, next?: string, descendants = false) {
    const map = (current?: string) => current === id ? next : descendants && current?.startsWith(id + '/') ?
      next === undefined ? undefined : next + current.slice(id.length) : current
    update(current => ({ ids: new Set([...current.ids].map(map).filter((value): value is string => value !== undefined)),
      cursor: map(current.cursor), anchor: map(current.anchor) }))
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>, id?: string) {
    if (event.defaultPrevented || event.altKey) return
    const ctrl = event.ctrlKey || event.metaKey
    const { key } = event
    const current = id === undefined ? undefined : entries.get(id)
    if (ctrl && !event.shiftKey && key.toLowerCase() === 'a') {
      event.preventDefault()
      // Clicking the project root collapses its children. Selecting all from
      // that root should reveal/select the loaded entries instead of nothing.
      const rootClosed = tree.some(node => node.id === '' && node.children?.length) && !expandedSet.has('')
      const candidates = rootClosed ? visibleEntries(tree, new Set([...expandedSet, ''])).ordered : ordered
      if (rootClosed) toggleFolder('')
      const ids = new Set(candidates.filter(node => selectable(node.id)).map(node => node.id))
      update(() => ({ ids, cursor: selected && ids.has(selected) ? selected : ids.values().next().value, anchor: ids.values().next().value }))
      return
    }
    if (key === ' ' && id !== undefined && (ctrl || event.shiftKey)) {
      event.preventDefault()
      if (event.shiftKey) range(id,ctrl); else toggle(id)
      return
    }
    if (key === 'Escape' && !ctrl && !event.shiftKey && explicit !== undefined) {
      event.preventDefault(); update(() => empty); return
    }
    let target: FileExplorerNode | undefined
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (current) {
        const direction=key==='ArrowDown'?1:-1
        let next=current.position+direction
        if(event.shiftKey) while(ordered[next]&&!selectable(ordered[next].id)) next+=direction
        target=ordered[next]
      }
      else target = (selected !== undefined ? entries.get(selected)?.node : undefined) ??
        (key === 'ArrowDown' ? ordered[0] : ordered.at(-1))
    } else if (key === 'Home' || key === 'End') {
      const candidates = event.shiftKey ? ordered.filter(node => selectable(node.id)) : ordered
      target = key === 'Home' ? candidates[0] : candidates.at(-1)
    } else if (!ctrl && !event.shiftKey && current && key === 'ArrowRight') {
      if (current.node.children && !expandedSet.has(current.node.id)) {
        event.preventDefault(); select(current.node.id); toggleFolder(current.node.id); return
      }
      target = current.node.children?.[0]
    } else if (!ctrl && !event.shiftKey && current && key === 'ArrowLeft') {
      if (current.node.children && expandedSet.has(current.node.id)) {
        event.preventDefault(); select(current.node.id); toggleFolder(current.node.id); return
      }
      target = current.parent === undefined ? undefined : entries.get(current.parent)?.node
    } else return
    event.preventDefault()
    if (!target) return
    if (event.shiftKey) {
      if (!selectable(target.id)) return
      range(target.id, ctrl)
    } else if (ctrl) update(current => ({ ...current, cursor: target!.id }))
    else select(target.id)
    revealEntry(target.id, true)
  }
  return { selected, selectedIds, selectedNodes, clear: () => update(() => empty), selectionCleared: explicit !== undefined && selectedIds.size === 0, select, replace, onKeyDown, onModifierClick }
}
