import { useCallback, useEffect, useRef, useState } from 'react'
import { rasterMediaType, sourcePreviewType } from '../../shared/projectPreview'
import { resolveMarkdownTarget } from '../../shared/markdownLinks'
import mediaStyles from '../ui/components/markdown/media/MarkdownMedia.module.css'
import styles from './WorkspaceFilePreview.module.css'

// This is a resource budget, not a limit on the document's number of images.
// Images only load as they approach the selected preview's visible viewport.
const imageBudgetBytes = 48 * 1024 * 1024
export interface MarkdownImageBudget {
  reserve: (bytes: number) => (() => void) | undefined
  subscribe: (listener: () => void) => () => void
  canReserve: (bytes: number) => boolean
}

export function createMarkdownImageBudget(onBytes?: (bytes: number) => void): MarkdownImageBudget {
  let used = 0
  const listeners = new Set<() => void>()
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    canReserve(bytes) { return Number.isSafeInteger(bytes) && bytes >= 0 && used + bytes <= imageBudgetBytes },
    reserve(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || used + bytes > imageBudgetBytes) return undefined
      used += bytes
      onBytes?.(used)
      let released = false
      return () => {
        if (released) return
        released = true
        used -= bytes
        onBytes?.(used)
        for (const listener of listeners) listener()
      }
    },
  }
}

interface ImageProps {
  projectId: string
  source: string
  active: boolean
  budget: MarkdownImageBudget
  src?: string
  alt?: string
  title?: string
}

export function WorkspaceMarkdownImage({ projectId, source, active, budget, src, alt = '', title }: ImageProps) {
  const target = resolveMarkdownTarget(source, src)
  if (target?.kind !== 'file' || !(rasterMediaType(target.relative) || sourcePreviewType(target.relative) === 'svg')) {
    const reason = target?.kind === 'external' ? 'Remote image not loaded' : 'Image unavailable'
    return <span className={styles.imageUnavailable} title={reason}>{alt || 'Image'} ({reason.toLowerCase()})</span>
  }
  return <LocalMarkdownImage key={JSON.stringify([projectId, target.relative])} projectId={projectId}
    relative={target.relative} active={active} budget={budget} alt={alt} title={title} />
}

interface LoadedImage {
  url: string
  width: number
  height: number
  release: () => void
}

function LocalMarkdownImage({ projectId, relative, active, budget, alt, title }: {
  projectId: string; relative: string; active: boolean; budget: MarkdownImageBudget; alt: string; title?: string
}) {
  const marker = useRef<HTMLSpanElement | HTMLImageElement | null>(null)
  const observe = useCallback((element: HTMLSpanElement | HTMLImageElement | null) => { marker.current = element }, [])
  const adopted = useRef<LoadedImage | null>(null)
  const [near, setNear] = useState(false)
  const [loaded, setLoaded] = useState<LoadedImage>()
  const [failure, setFailure] = useState<string>()
  const [intrinsic, setIntrinsic] = useState<{width:number;height:number}>()
  const neededBytes = useRef(0)

  useEffect(() => {
    const element = marker.current
    let timer: ReturnType<typeof setTimeout> | undefined
    // Retain the warm viewport and recent scroll neighborhood, not every
    // large image ever visited. Reserve its exact layout while unloaded.
    const distant = () => { timer = setTimeout(() => setNear(false), 5000) }
    if (!active) { distant(); return () => clearTimeout(timer) }
    if (!element || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const observer = new IntersectionObserver(entries => {
      clearTimeout(timer)
      if (entries.some(entry => entry.isIntersecting)) setNear(true)
      else distant()
    }, { root: element.closest('[aria-label="Markdown preview"]'), rootMargin: '600px' })
    observer.observe(element)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [active, loaded])

  useEffect(() => {
    if (near) return
    if (adopted.current) {
      adopted.current.release()
      adopted.current = null
      setLoaded(undefined)
    }
    // A neighboring image may have released its budget; retry on return.
    setFailure(previous => previous === 'Image memory limit reached' ? undefined : previous)
  }, [near])

  useEffect(() => {
    if (!active || !near || failure !== 'Image memory limit reached') return
    const retry = () => { if (budget.canReserve(neededBytes.current)) setFailure(undefined) }
    const unsubscribe = budget.subscribe(retry)
    retry()
    return unsubscribe
  }, [active, near, failure, budget])

  useEffect(() => {
    if (!active || !near || adopted.current || failure) return
    const bridge = window.tidecodeProjects
    if (!bridge) { setFailure('Local image access unavailable'); return }
    let cancelled = false
    let url: string | undefined
    let releaseSource: (() => void) | undefined
    let releasePixels: (() => void) | undefined
    const cleanup = () => {
      if (url) URL.revokeObjectURL(url)
      url = undefined
      releaseSource?.(); releaseSource = undefined
      releasePixels?.(); releasePixels = undefined
    }
    async function load() {
      try {
        let blob: Blob
        if (sourcePreviewType(relative) === 'svg') {
          const result = await bridge!.readDocument(projectId, relative)
          if (cancelled) return
          if (!result.ok) { setFailure(result.message); return }
          // Image-context SVG does not execute scripts or fetch its external references.
          blob = new Blob([result.value.text], { type: 'image/svg+xml' })
        } else {
          const result = await bridge!.readImage(projectId, relative)
          if (cancelled) return
          if (!result.ok) { setFailure(result.message); return }
          blob = new Blob([result.value.bytes], { type: result.value.mime })
        }
        releaseSource = budget.reserve(blob.size)
        if (!releaseSource) { neededBytes.current = blob.size; setFailure('Image memory limit reached'); return }
        url = URL.createObjectURL(blob)
        const candidate = new Image()
        candidate.src = url
        await candidate.decode()
        if (cancelled) return
        const { naturalWidth: width, naturalHeight: height } = candidate
        if (!width || !height) { setFailure('Image could not be displayed'); return }
        releasePixels = budget.reserve(width * height * 4)
        if (!releasePixels) { neededBytes.current = blob.size + width * height * 4; setFailure('Image memory limit reached'); return }
        const objectUrl = url
        const freeSource = releaseSource
        const freePixels = releasePixels
        const image: LoadedImage = { url: objectUrl, width, height, release: () => {
          URL.revokeObjectURL(objectUrl); freeSource(); freePixels()
        } }
        adopted.current = image
        setIntrinsic({width,height})
        url = undefined; releaseSource = undefined; releasePixels = undefined
        setLoaded(image)
      } catch {
        if (!cancelled) setFailure('Image could not be displayed')
      } finally { cleanup() }
    }
    void load()
    return () => { cancelled = true; cleanup() }
  }, [active, near, failure, budget, projectId, relative])

  useEffect(() => () => {
    adopted.current?.release()
    adopted.current = null
  }, [])

  if (loaded && adopted.current === loaded) return <img ref={observe} className={mediaStyles.image} src={loaded.url}
    alt={alt} title={title} width={loaded.width} height={loaded.height} decoding="async" draggable={false} />
  if (intrinsic && !failure) return <span ref={observe} role="img" aria-label={alt || relative.split('/').at(-1)}
    className={mediaStyles.image} style={{ width: intrinsic.width, aspectRatio: `${intrinsic.width} / ${intrinsic.height}` }} />
  return <span ref={observe} className={styles.imageUnavailable} title={failure ?? title}>
    {alt || relative.split('/').at(-1)}{failure ? ` (${failure})` : ' (image)'}
  </span>
}
