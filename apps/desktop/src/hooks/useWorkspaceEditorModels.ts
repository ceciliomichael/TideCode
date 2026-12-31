import { useEffect, useLayoutEffect, useState } from 'react'
import type { editor } from 'monaco-editor'
import type { CodeEditorModelRetention } from '../components/ui/components/code-editor/CodeEditor'
import { documentKey, recentDocumentBytes } from '../shared/documentCache'
import { TabRetentionScope } from '../shared/tabRetention'
import type { ProjectTabs } from '../shared/workspaceState'

interface RetainedModel {
  model: editor.ITextModel
  viewState: editor.ICodeEditorViewState | null
  bytes: number
}

function createModelPool() {
  const models = new Map<string, RetainedModel>()
  const viewStates = new Map<string, editor.ICodeEditorViewState | null>()
  const retention = new TabRetentionScope(recentDocumentBytes)
  let open = new Set<string>()
  let active = false

  function discard(key: string) {
    retention.cancel(key)
    models.get(key)?.model.dispose()
    models.delete(key)
  }

  return {
    start() { active = true },
    protect(key?: string) { retention.protect(key) },
    stop() {
      active = false
      retention.clear()
      viewStates.clear()
      for (const key of models.keys()) discard(key)
    },
    keep(keys: Set<string>) {
      open = keys
      for (const key of models.keys()) if (!open.has(key)) discard(key)
      for (const key of viewStates.keys()) if (!open.has(key)) viewStates.delete(key)
    },
    position(key: string) {
      return viewStates.get(key)?.cursorState[0]?.position
    },
    forDocument(key: string): CodeEditorModelRetention {
      return {
        peek: () => retention.valid(key) ? models.get(key)?.model : undefined,
        acquire(create) {
          const retained = retention.valid(key) ? models.get(key) : undefined
          retention.cancel(key)
          models.delete(key)
          return retained ?? { model: create(), viewState: viewStates.get(key) ?? null }
        },
        release(model, viewState) {
          const bytes = model.getValueLength() * 2
          if (active && open.has(key)) viewStates.set(key, viewState)
          if (!active || !open.has(key) || bytes > recentDocumentBytes) {
            model.dispose()
            return
          }
          discard(key)
          models.set(key, { model, viewState, bytes })
          retention.idle(key, bytes, () => discard(key))
        },
      }
    },
  }
}

export function useWorkspaceEditorModels(projectTabs: ProjectTabs[], selected?: string) {
  const [pool] = useState(createModelPool)
  pool.protect(selected)
  useEffect(() => {
    pool.start()
    return () => pool.stop()
  }, [pool])
  useLayoutEffect(() => {
    pool.keep(new Set(projectTabs.flatMap(project => project.tabs.map(relative => documentKey(project.projectId, relative)))))
  }, [pool, projectTabs])
  return pool
}
