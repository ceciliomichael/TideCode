import { useLayoutEffect, useRef, useState } from 'react'
import { TabRetentionScope, tabSurfaceBudget } from '../shared/tabRetention'

export interface RetainedTab<T> { key: string; value: T; bytes: number }

/** Retain only visited surfaces. Values are updated from the active owner,
 * so inactive data and UI are not recreated by rendering unrelated tabs. */
export function useTabRetention<T>(active: RetainedTab<T> | undefined, open: ReadonlySet<string>, budget = tabSurfaceBudget, activeKey = active?.key, weights?: Readonly<Record<string, number>>, merge?: (oldValue: T, nextValue: T) => T) {
  const [scope] = useState(() => new TabRetentionScope(budget))
  const retained = useRef(new Map<string, RetainedTab<T>>())
  const [, changed] = useState(0)
  const previous = active ? retained.current.get(active.key) : undefined
  const selected = active && previous && merge ? { ...active, value: merge(previous.value, active.value) } : active
  // Keep keyed surfaces in their original DOM order; moving hidden Activity
  // nodes can otherwise reset a browser's scroll position on reactivation.
  const visible = Array.from(retained.current.values()).filter(entry => open.has(entry.key))
    .map(entry => entry.key === selected?.key ? selected : entry)
  if (selected && open.has(selected.key) && !previous) visible.push(selected)
  useLayoutEffect(() => {
    for (const key of retained.current.keys()) if (!open.has(key)) {
      scope.cancel(key)
      retained.current.delete(key)
    }
    if (activeKey) scope.cancel(activeKey)
    if (selected && open.has(selected.key)) {
      scope.cancel(selected.key)
      retained.current.set(selected.key, selected)
    }
    for (const entry of retained.current.values()) if (entry.key !== activeKey) {
      scope.idle(entry.key, weights?.[entry.key] ?? entry.bytes, () => {
        if (retained.current.delete(entry.key)) changed(value => value + 1)
      })
    }
  })
  useLayoutEffect(() => () => scope.clear(), [scope])
  return visible
}
