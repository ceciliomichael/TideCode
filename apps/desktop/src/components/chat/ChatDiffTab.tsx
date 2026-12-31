import type { editor as Monaco } from 'monaco-editor'
import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DiffViewer } from '../ui/components/diff-viewer/DiffViewer'
import type { PreviewFileDiff } from './FileDiffPreview'
import type { ChatDiffSnapshot } from './chatDiffSnapshot'
import styles from '../source-control/SourceControlPanel.module.css'

export const ChatDiffTabHost = createContext<((id: string, file: PreviewFileDiff, proposed?: boolean) => void) | null>(null)
export const ChatFolderRevealHost = createContext<((path: string) => void) | null>(null)

interface TabProps { hideUnchanged: boolean; selected?: boolean; viewState?: { current?: Monaco.IDiffEditorViewState | null }; onCacheBytes?: (bytes: number) => void }

export function SnapshotChatDiffTab({ snapshot, selected = true, ...props }: TabProps & { snapshot: ChatDiffSnapshot }) {
  const [file, setFile] = useState(() => snapshot.current())
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!selected || file) return
    let current = true
    void snapshot.read().then(value => { if (current) setFile(value) }, () => { if (current) setFailed(true) })
    return () => { current = false }
  }, [snapshot, selected, file])
  return file ? <ChatDiffTab {...props} file={file} selected={selected}/> : <section aria-label="Chat change diff" data-editor-chat-diff={selected || undefined} className={styles.editorDiff}>{failed && <p role="alert">Saved diff is unavailable.</p>}</section>
}

export function ChatDiffTab({ file, hideUnchanged, selected = true, viewState }: TabProps & { file: PreviewFileDiff }) {
  const surface = useRef<HTMLElement>(null)
  const [height, setHeight] = useState(480)
  useLayoutEffect(() => {
    const body = surface.current
    if (!body || !selected) return
    const measure = () => { if (body.clientHeight > 0) setHeight(Math.max(100, body.clientHeight)) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [selected])
  return <section ref={surface} aria-label="Chat change diff" data-editor-chat-diff={selected || undefined} className={styles.editorDiff}>
    <DiffViewer {...file} layout="stacked" mode="inline" hideUnchangedRegions={hideUnchanged} maxHeight={height}
      showHeader={false} copy={false} loadingFallback={null} viewState={viewState} />
  </section>
}
