import { useRef, useState } from 'react'
import { type GalleryDiagram, DiagramGalleryNavigation } from '../ui/components/diagram/DiagramGallery'
import { DiagramToolbar } from '../ui/components/diagram/DiagramToolbar'
import { DiagramSaveDialog, resolveImageFilename } from '../ui/components/diagram/DiagramSaveDialog'
import { DiagramViewport } from '../ui/components/diagram/viewer/DiagramViewport'
import type { DiagramCameraState } from '../ui/components/diagram/viewer/useDiagramNavigation'
import type { ZoomMode } from '../ui/components/diagram/viewer/viewportGeometry'
import { copyDiagramImage, saveDiagramImage } from '../ui/components/diagram/utilities/exportSvg'
import diagram from '../ui/components/diagram/Diagram.module.css'
import gallery from '../ui/components/diagram/DiagramGallery.module.css'

export interface DiagramTabViewState { selected: string; zoom: ZoomMode; camera: DiagramCameraState }

/** A diagram tab owns a lightweight gallery snapshot, not a portal tied to a
 * conversation's mounted DOM. Expiring that conversation cannot close a tab. */
export function WorkspaceDiagramPreview({ entries, state, active }: { entries: GalleryDiagram[]; state: DiagramTabViewState; active: boolean }) {
  const [selected, setSelected] = useState(state.selected)
  const [zoom, setZoom] = useState<ZoomMode>(state.zoom)
  const [resolved, setResolved] = useState<number>()
  const [reset, setReset] = useState(0)
  const [save, setSave] = useState<string | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const entry = entries.find(item => item.id === selected) ?? entries[0]
  if (!entry) return null
  function changeZoom(next: ZoomMode) { state.zoom = next; setZoom(next) }
  function fit() { state.camera.current = undefined; changeZoom('fit'); setReset(value => value + 1) }
  function navigate(id: string) { state.selected = id; setSelected(id); setResolved(undefined); fit() }
  function step(direction: -1 | 1) {
    const next = entries[entries.indexOf(entry) + direction]
    if (next) navigate(next.id)
  }
  return <div className={diagram.expanded + ' ' + gallery.host} aria-label={active ? "Diagram preview" : undefined}>
    <DiagramToolbar key={'toolbar-' + entry.id} zoom={resolved} onZoomChange={changeZoom} onFit={fit} movable
      onExport={async () => { if (!svg.current) throw new Error('Diagram unavailable.'); await copyDiagramImage(svg.current) }}
      onSave={() => setSave(resolveImageFilename(entry.model, entry.imageFilename))} />
    <DiagramViewport key={entry.id} data={entry.model} layout={entry.layout} metrics={entry.metrics} title={entry.title}
      zoom={zoom} onZoomChange={changeZoom} onResolvedZoom={setResolved} resetKey={reset} svgRef={svg} active={active}
      onGalleryNavigate={entries.length > 1 ? step : undefined} cameraState={state.camera} />
    {active && <DiagramGalleryNavigation entries={entries} activeId={entry.id} onSelect={navigate} />}
    <DiagramSaveDialog filename={save} onClose={() => setSave(null)} onSave={async filename => {
      if (!svg.current) throw new Error('Diagram unavailable.'); await saveDiagramImage(svg.current, filename)
    }} />
  </div>
}
