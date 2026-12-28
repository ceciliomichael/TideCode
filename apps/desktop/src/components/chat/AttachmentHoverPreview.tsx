import { useEffect, useState } from 'react'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './ChatComposer.module.css'

interface Props { threadId: string; path: string; target: HTMLElement }

/** Load only the currently hovered attachment, never the whole chat library. */
export function AttachmentHoverPreview({ threadId, path, target }: Props) {
  const [preview, setPreview] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const bridge = window.tidecodeChatHistory
    if (!bridge?.attachmentPreview) return
    void bridge.attachmentPreview(threadId, path).then(result => {
      if (!live) return
      if (result.ok && /^data:image\/(?:png|jpeg|gif|webp);base64,/.test(result.value)) setPreview(result.value)
      else setFailed(true)
    }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [threadId, path])
  return <Tooltip target={target} side="top" stableSide content={
    preview && !failed ? <img className={styles.attachmentPreview} src={preview} alt={path.split('/').at(-1) ?? 'Attachment'} decoding="async"
      onError={() => setFailed(true)} /> : <span>{failed ? 'Image unavailable' : 'Loading image...'}</span>
  } />
}
