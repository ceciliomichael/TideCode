"use client";
import type { RefObject } from "react";
import s from "../Diagram.module.css";
import { DiagramCanvas, diagramDimensions } from "../DiagramCanvas";
import type { DiagramData, DiagramLayout, DiagramTextMetrics } from "../types";
import { useDiagramNavigation, type DiagramCameraState } from "./useDiagramNavigation";
import type { ZoomMode } from "./viewportGeometry";

export function DiagramViewport({
  data,
  layout,
  metrics,
  title,
  zoom,
  onZoomChange,
  onResolvedZoom,
  resetKey,
  svgRef,
  active,
  onGalleryNavigate,
  hidden,
  cameraState,
}: {
  data: DiagramData;
  layout?: DiagramLayout;
  metrics: DiagramTextMetrics;
  title: string;
  zoom: ZoomMode;
  onZoomChange: (zoom: number) => void;
  onResolvedZoom: (zoom: number) => void;
  resetKey: number;
  svgRef: RefObject<SVGSVGElement | null>;
  active: boolean;
  onGalleryNavigate?: (direction: -1 | 1) => void;
  hidden?: boolean;
  cameraState?: DiagramCameraState;
}) {
  const natural = diagramDimensions(data, layout, metrics);
  const nav = useDiagramNavigation({
    natural,
    zoom,
    onZoomChange,
    onResolvedZoom,
    resetKey,
    gantt: data.kind === "gantt",
    active,
    onGalleryNavigate,
    cameraState,
  });
  return (
    <div
      ref={nav.viewport}
      className={s.viewport}
      hidden={hidden}
      style={{ height: Math.min(640, Math.max(120, natural.height)) }}
      tabIndex={hidden ? -1 : 0}
      aria-label="Diagram canvas; scroll to pan"
      aria-description={`Drag or scroll to pan. ${onGalleryNavigate ? "Left and Right arrows switch diagrams. Shift plus any arrow pans; Up and Down pan the focused canvas." : "Focus the canvas and use arrow keys to pan."} On touchscreens drag with one finger or pinch with two fingers to zoom. Hold Space to drag. Hold Control and scroll to zoom. Use Fit and center to recenter.`}
      data-space-held={nav.spaceHeld || undefined}
      data-dragging={nav.dragging || undefined}
      onPointerDown={nav.onPointerDown}
      onPointerMove={nav.onPointerMove}
      onPointerUp={nav.onPointerEnd}
      onPointerCancel={nav.onPointerEnd}
      onLostPointerCapture={nav.onPointerEnd}
      onKeyDown={nav.onKeyDown}
      onPointerEnter={nav.onPointerEnter}
      onPointerLeave={nav.onPointerLeave}
    >
      <div ref={nav.stage} className={s.stage}>
        <DiagramCanvas
          ref={svgRef}
          data={data}
          layout={layout}
          metrics={metrics}
          title={title}
          style={{
            width: natural.width * nav.scale,
            height: natural.height * nav.scale,
            maxWidth: "none",
          }}
        />
      </div>
    </div>
  );
}
