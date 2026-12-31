import { useEffect, useState } from 'react'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './ChatComposer.module.css'
import { isAttachmentPath } from '../../shared/composerMentions'
import { rasterMediaType } from '../../shared/projectPreview'
import { hoverImageBlob, hoverSize, validHoverDimensions } from './hoverThumbnail'

export function canPreviewMention(path: string, kind: string, threadId?: string, projectId?: string) {
  return kind === 'file' && !!rasterMediaType(path) && (isAttachmentPath(path) ? !!threadId : !!projectId)
}

interface Props { threadId?: string; projectId?: string; path: string; target: HTMLElement }
type Preview = { source: string; path: string } & ({ src: string; width: number; height: number } | { unavailable: true })

/** Load only the hovered image before mounting the floating layer. A tiny
 * loading placeholder would lock the placement before the real image size
 * was known, leaving a tall preview on the wrong side of its anchor. */
export function AttachmentHoverPreview({ threadId, projectId, path, target }: Props) {
  const [preview, setPreview] = useState<Preview>()
  const attachment = isAttachmentPath(path)
  const source = attachment ? 'attachment:' + threadId : 'workspace:' + projectId
  useEffect(() => {
    let live = true
    let objectUrl: string | undefined
    let cancelImage: (()=>void) | undefined
    const release = () => { if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = undefined } }
    const unavailable = () => { release(); if (live) setPreview({ source, path, unavailable: true }) }
    void (async () => {
      const result = attachment
        ? threadId && await window.tidecodeChatHistory?.attachmentPreview(threadId, path)
        : projectId && await window.tidecodeProjects?.readImage(projectId, path)
      if (!live) return
      if (!result || !result.ok || result.value.mime !== rasterMediaType(path)) { unavailable(); return }
      const image = await hoverImageBlob(result.value, window.devicePixelRatio || 1)
      if (!live) return
      const src = objectUrl = URL.createObjectURL(image.blob)
      // The load event exposes the final intrinsic dimensions without
      // waiting for a detached image's background decode to be scheduled.
      // Explicit dimensions reserve the tooltip box before its first paint.
      const size = await new Promise<{width:number;height:number}|undefined>(resolve => {
        const image = new Image()
        let settled = false
        const finish = (loaded:boolean) => {
          if(settled)return
          settled=true;clearTimeout(timer);image.onload=null;image.onerror=null;cancelImage=undefined
          resolve(loaded?{width:image.naturalWidth,height:image.naturalHeight}:undefined)
        }
        const timer=setTimeout(()=>finish(false),5000)
        cancelImage=()=>{finish(false);image.removeAttribute('src')}
        image.onload=()=>finish(true)
        image.onerror=()=>finish(false)
        image.src=src
        if(image.complete)finish(!!image.naturalWidth)
      })
      if (!live) return
      if (!size || !validHoverDimensions(size.width, size.height)) { unavailable(); return }
      setPreview({ source, path, src, ...(image.size ?? hoverSize(size.width, size.height)) })
    })().catch(unavailable)
    return () => { live = false; cancelImage?.(); release() }
  }, [threadId, projectId, path, attachment, source])

  if (!preview || preview.source !== source || preview.path !== path) return null
  return <Tooltip target={target} side="top" stableSide content={
    'src' in preview ? <img className={styles.attachmentPreview} src={preview.src} width={preview.width} height={preview.height}
      alt={path.split('/').at(-1) ?? 'Image'} onError={() => setPreview({ source, path, unavailable: true })} />
      : <span>Image unavailable</span>
  } />
}
