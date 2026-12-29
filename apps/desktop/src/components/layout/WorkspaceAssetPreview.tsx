import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { WorkspaceResult } from '../../shared/projectWorkspace'
import { rasterMediaType, sourcePreviewType, type ProjectImage } from '../../shared/projectPreview'
import { DiagramGalleryNavigation } from '../ui/components/diagram/DiagramGallery'
import { DiagramToolbar } from '../ui/components/diagram/DiagramToolbar'
import diagram from '../ui/components/diagram/Diagram.module.css'
import { useDiagramNavigation, type DiagramCameraState } from '../ui/components/diagram/viewer/useDiagramNavigation'
import type { ZoomMode } from '../ui/components/diagram/viewer/viewportGeometry'
import styles from './WorkspaceAssetPreview.module.css'

export interface AssetViewState { path?: string; zoom?: ZoomMode; camera: DiagramCameraState }

interface AssetPreviewProps {
  projectId: string
  source: string
  path: string
  onSelect: (path: string) => void
  active?: boolean
  viewState?: AssetViewState
  onCacheBytes?: (bytes: number) => void
}

type Props = AssetPreviewProps & (
  { kind: 'svg'; sourceText?: string } |
  { kind: 'raster'; image?: WorkspaceResult<ProjectImage> }
)

interface DecodedAsset {
  path: string
  blob: Blob
  url: string
  width: number
  height: number
}

export function WorkspaceAssetPreview(props: Props) {
  const { projectId, source, path, kind, onSelect, active = true, viewState, onCacheBytes } = props
  const folder = source.slice(0, Math.max(0, source.lastIndexOf('/')))
  const itemLabel = kind === 'svg' ? 'SVG' : 'image'
  const previewLabel = kind === 'svg' ? 'SVG preview' : 'Image preview'
  const sourceText = props.kind === 'svg' ? props.sourceText : undefined
  const sourceImage = props.kind === 'raster' ? props.image : undefined
  const [entries, setEntries] = useState<string[]>([])
  const [folderNotice, setFolderNotice] = useState<string>()
  const [read, setRead] = useState<{ path: string; result: WorkspaceResult<Blob> }>()
  const [image, setImage] = useState<DecodedAsset>()
  const [failed, setFailed] = useState<Blob>()
  const [zoom, setZoom] = useState<ZoomMode>(viewState?.path === path ? viewState.zoom ?? 'fit' : 'fit')
  const [resolvedZoom, setResolvedZoom] = useState(1)
  const [resetKey, setResetKey] = useState(0)
  const fittedPath = useRef<string | undefined>(viewState?.path === path ? path : undefined)
  const report = useRef(onCacheBytes)
  report.current = onCacheBytes
  const camera = useRef<DiagramCameraState>({})
  const cameraState = viewState?.camera ?? camera.current

  useEffect(() => {
    let current = true
    const bridge = window.tidecodeProjects
    if (!bridge || !active) return
    const unavailable = () => {
      if (current) setFolderNotice('Other ' + itemLabel + 's in this folder could not be listed.')
    }
    void bridge.listDirectory(projectId, folder).then(result => {
      if (!current) return
      if (!result.ok) { unavailable(); return }
      setEntries(result.value.entries
        .filter(entry => entry.kind === 'file' &&
          (kind === 'svg' ? sourcePreviewType(entry.name) === 'svg' : rasterMediaType(entry.name)))
        .map(entry => folder ? folder + '/' + entry.name : entry.name))
      if (result.value.limited) setFolderNotice('This large folder is only partially listed.')
    }, unavailable)
    return () => { current = false }
  }, [folder, projectId, kind, itemLabel, active])

  useEffect(() => {
    if (!active || path === source) return
    let current = true
    const bridge = window.tidecodeProjects
    if (!bridge) return
    const remember = (result: WorkspaceResult<Blob>) => { if (current) setRead({ path, result }) }
    const fail = () => remember({ ok: false, message: 'The ' + itemLabel + ' could not be loaded.' })
    if (kind === 'svg') {
      void bridge.readDocument(projectId, path).then(result => remember(result.ok
        ? { ok: true, value: new Blob([result.value.text], { type: 'image/svg+xml' }) }
        : result), fail)
    } else {
      void bridge.readImage(projectId, path).then(result => remember(result.ok
        ? { ok: true, value: new Blob([result.value.bytes], { type: result.value.mime }) }
        : result), fail)
    }
    return () => { current = false }
  }, [path, projectId, source, itemLabel, kind, active])

  const sourceBlob = useMemo(() => {
    if (sourceText !== undefined) return new Blob([sourceText], { type: 'image/svg+xml' })
    if (sourceImage?.ok) return new Blob([sourceImage.value.bytes], { type: sourceImage.value.mime })
  }, [sourceText, sourceImage])
  const page = path === source ? undefined : read?.path === path ? read.result : undefined
  const blob = path === source ? sourceBlob : page?.ok ? page.value : undefined
  useEffect(() => {
    if (!blob) return
    let current = true
    let adopted = false
    const url = URL.createObjectURL(blob)
    const candidate = new Image()
    candidate.src = url
    void candidate.decode().then(() => {
      if (!current) return
      if (!candidate.naturalWidth || !candidate.naturalHeight) { setFailed(blob); return }
      adopted = true
      setImage({ path, blob, url, width: candidate.naturalWidth, height: candidate.naturalHeight })
      report.current?.(blob.size + candidate.naturalWidth * candidate.naturalHeight * 4 + 64 * 1024)
    }, () => { if (current) setFailed(blob) })
    return () => {
      current = false
      if (!adopted) URL.revokeObjectURL(url)
    }
  }, [blob, path])
  const displayedUrl = image?.url
  useEffect(() => () => {
    if (displayedUrl) URL.revokeObjectURL(displayedUrl)
  }, [displayedUrl])

  useLayoutEffect(() => {
    if (!image || fittedPath.current === image.path) return
    fittedPath.current = image.path
    cameraState.current = undefined
    if (viewState) { viewState.path = image.path; viewState.zoom = 'fit' }
    changeZoom('fit')
    setResetKey(value => value + 1)
  }, [image, viewState, cameraState])
  function changeZoom(next: ZoomMode) {
    if (viewState) { viewState.path = path; viewState.zoom = next }
    setZoom(next)
  }
  const natural = image ?? { width: 1, height: 1 }
  const ready = Boolean(blob && image?.blob === blob && image.path === path)
  const pageError = page && !page.ok ? page.message :
    path === source && sourceImage && !sourceImage.ok ? sourceImage.message :
      blob && failed === blob ? 'This ' + itemLabel + ' could not be displayed.' : undefined
  const nav = useDiagramNavigation({
    natural, zoom, onZoomChange: changeZoom, onResolvedZoom: setResolvedZoom,
    resetKey, gantt: false, active: active && Boolean(image && image.path === path), cameraState,
  })
  const viewport = nav.viewport
  useLayoutEffect(() => {
    // Opening from Explorer must leave its selection and keyboard navigation
    // intact. Tab/canvas navigation can still transfer focus to the preview.
    if (active && !document.activeElement?.closest('[data-explorer-entry]')) {
      viewport.current?.focus({ preventScroll: true })
    }
  }, [viewport, active])

  function fit() {
    changeZoom('fit')
    cameraState.current = undefined
    setResetKey(value => value + 1)
  }
  function choose(next: string) {
    setRead(undefined)
    onSelect(next)
  }

  const paths = entries.includes(source) ? entries : [source, ...entries]
  const index = paths.indexOf(path)
  return <section className={diagram.expanded + ' ' + styles.preview} aria-label={active ? previewLabel : undefined}>
    <div ref={viewport} className={diagram.viewport + ' ' + styles.viewport} tabIndex={0}
      aria-label={active ? itemLabel + ' canvas; scroll to pan' : undefined}
      aria-description={'Drag or scroll to pan. Control and scroll to zoom. Left and Right switch ' + itemLabel + 's; Shift and an arrow pans.'}
      data-space-held={nav.spaceHeld || undefined} data-dragging={nav.dragging || undefined}
      onPointerDown={nav.onPointerDown} onPointerMove={nav.onPointerMove} onPointerUp={nav.onPointerEnd}
      onPointerCancel={nav.onPointerEnd} onLostPointerCapture={nav.onPointerEnd}
      onPointerEnter={nav.onPointerEnter} onPointerLeave={nav.onPointerLeave}
      onKeyDown={event => {
        if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && index >= 0 &&
          paths.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault()
          const next = paths[index + (event.key === 'ArrowLeft' ? -1 : 1)]
          if (next) choose(next)
          return
        }
        nav.onKeyDown(event)
      }}>
      <div ref={nav.stage} className={diagram.stage} aria-busy={!ready && !pageError}>
        {!pageError && image && <img className={diagram.canvas + ' ' + styles.asset} src={image.url}
          alt={image.path.split('/').at(-1) ?? image.path} draggable={false}
          style={{ width: natural.width * nav.scale, height: natural.height * nav.scale }} />}
        {pageError && <p className={styles.message} role="alert">{pageError}</p>}
      </div>
    </div>
    <div className={styles.controls} role="group" aria-label={previewLabel + ' controls'}>
      <DiagramToolbar zoom={resolvedZoom} onZoomChange={changeZoom} onFit={fit} disabled={!image || Boolean(pageError)} />
      {active && <DiagramGalleryNavigation itemLabel={itemLabel} activeId={path} onSelect={choose}
        entries={paths.map(id => ({ id, title: id.split('/').at(-1) ?? id }))} />}
    </div>
    {folderNotice && <p className={styles.notice} role="status">{folderNotice}</p>}
  </section>
}
