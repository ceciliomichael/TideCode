"use client";
import "../../utilities/focusModality";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../utilities/classes";
import type { ElementProps } from "../../utilities/types";
import { useMergedRef } from "../../utilities/useMergedRef";
import { Alert } from "../alert/Alert";
import { Card } from "../card/Card";
import {
  type ExtendedChartKind,
  isExtendedKind,
} from "../charts/internal/chartModels";
import { Dialog } from "../dialog/Dialog";
import { CodeBlock } from "../markdown/code/CodeBlock";
import s from "./Diagram.module.css";
import { DiagramGalleryNavigation, useDiagramGallery, type GalleryDiagram } from "./DiagramGallery";
import galleryStyles from "./DiagramGallery.module.css";
import {
  type DiagramImageFilename,
  DiagramSaveDialog,
  resolveImageFilename,
} from "./DiagramSaveDialog";
import { DiagramToolbar } from "./DiagramToolbar";
import { layoutGraph } from "./layout/graphLayout";
import { layoutSequence } from "./layout/sequenceLayout";
import { createTextMetrics } from "./layout/textMetrics";
import { parseDiagram } from "./parser/parseDiagram";
import { validateData } from "./parser/validation";
import type { DiagramData, DiagramLayout, DiagramTextMetrics } from "./types";
import { copyDiagramImage, saveDiagramImage } from "./utilities/exportSvg";
import { DiagramViewport } from "./viewer/DiagramViewport";
import type { ZoomMode } from "./viewer/viewportGeometry";

/** Optional host for opening expanded diagrams in an application tab. */
export const DiagramTabHost = createContext<{
  activeId?: string;
  target: HTMLElement | null;
  open: (id: string, title: string, entries?: GalleryDiagram[]) => void;
  /** Host owns an independent diagram snapshot and its lifetime. */
  detached?: boolean;
  close: (id: string) => void;
} | null>(null);

export type DiagramProps = Omit<ElementProps<"div">, "children"> & {
  title?: string;
  showSource?: boolean;
  /** Override the suggested PNG filename; the callback runs when Save image opens. */
  imageFilename?: DiagramImageFilename;
  chartOptions?: {
    kind: "xy" | "pie" | "gantt" | ExtendedChartKind;
    palette?: readonly string[];
    taskColors?: DiagramData["taskColors"];
  };
} & ({ source: string; data?: never } | { data: DiagramData; source?: never });
function useMetrics(root: React.RefObject<HTMLDivElement | null>) {
  const [font, setFont] = useState({
    family: "system-ui, sans-serif",
    size: 13,
    version: 0,
    ready: false,
  });
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let active = true;
    function sync(force = false) {
      if (!active || !element) return;
      const style = getComputedStyle(element);
      const family = style.fontFamily;
      const size =
        Number.parseFloat(style.getPropertyValue("--ss-font-size-control")) ||
        13;
      setFont((previous) =>
        previous.ready &&
        previous.family === family &&
        previous.size === size &&
        !force
          ? previous
          : {
              family,
              size,
              version: previous.version + (force ? 1 : 0),
              ready: true,
            },
      );
    }
    sync();
    const observer = new MutationObserver(() => sync());
    for (
      let node: HTMLElement | null = element;
      node;
      node = node.parentElement
    )
      observer.observe(node, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      });
    const loaded = () => sync(true);
    document.fonts?.ready.then(loaded);
    document.fonts?.addEventListener("loadingdone", loaded);
    return () => {
      active = false;
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", loaded);
    };
  }, [root]);
  return useMemo(
    () => createTextMetrics(font.family, font.size, font.ready),
    [font],
  );
}
export interface DiagramSourceProps
  extends Omit<ElementProps<"div">, "children"> {
  source: string;
}
export function DiagramSource({ source, ...props }: DiagramSourceProps) {
  const language = source.trimStart().startsWith("{") ? "json" : "mermaid";
  return (
    <CodeBlock
      {...props}
      code={source}
      language={language}
      filename="Diagram source"
    />
  );
}
export function Diagram({
  source,
  data,
  title,
  showSource = true,
  imageFilename,
  chartOptions,
  className,
  ref,
  ...props
}: DiagramProps) {
  const root = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(root, ref);
  const svg = useRef<SVGSVGElement>(null);
  const expandedSvg = useRef<SVGSVGElement>(null);
  const [expanded, setExpanded] = useState(false);
  const galleryId = useId();
  const tabHost = useContext(DiagramTabHost);
  const closeTab = tabHost?.close;
  const inTab = tabHost?.activeId === galleryId && !!tabHost.target;
  useEffect(() => () => { if (!tabHost?.detached) closeTab?.(galleryId); }, [closeTab, galleryId, tabHost?.detached]);
  const [selectedDiagramId, setSelectedDiagramId] = useState<string | null>(
    null,
  );
  const [sourceView, setSourceView] = useState(false);
  const [zoom, setZoom] = useState<ZoomMode>("auto");
  const [resolvedZoom, setResolvedZoom] = useState<number>();
  const [resetKey, setResetKey] = useState(0);
  const [expandedZoom, setExpandedZoom] = useState<ZoomMode>("fit");
  const [expandedResolvedZoom, setExpandedResolvedZoom] = useState<number>();
  const [expandedResetKey, setExpandedResetKey] = useState(0);
  const [saveRequest, setSaveRequest] = useState<{
    expanded: boolean;
    filename: string;
  } | null>(null);
  const metrics = useMetrics(root);
  const result = useMemo(() => {
    try {
      let model = data ? validateData(data) : parseDiagram(source ?? "");
      if (chartOptions) {
        if (model.kind !== chartOptions.kind)
          throw new Error("Expected " + chartOptions.kind + " chart source.");
        if (model.chart && chartOptions.palette)
          model = {
            ...model,
            chart: { ...model.chart, palette: chartOptions.palette },
          };
        if (model.extendedChart && chartOptions.palette)
          model = {
            ...model,
            extendedChart: {
              ...model.extendedChart,
              palette: chartOptions.palette,
            },
          };
        if (chartOptions.taskColors)
          model = {
            ...model,
            taskColors: {
              sections: {
                ...model.taskColors?.sections,
                ...chartOptions.taskColors.sections,
              },
              statuses: {
                ...model.taskColors?.statuses,
                ...chartOptions.taskColors.statuses,
              },
            },
          };
        validateData(model);
      }
      let layout: DiagramLayout | undefined;
      if (model.kind === "sequence") layout = layoutSequence(model, metrics);
      else if (
        !isExtendedKind(model.kind) &&
        !["gantt", "pie", "xy"].includes(model.kind ?? "flowchart")
      )
        layout = layoutGraph(model, metrics);
      return { model, layout, error: undefined };
    } catch (error) {
      return {
        model: undefined,
        layout: undefined,
        error: error instanceof Error ? error.message : "Invalid diagram.",
      };
    }
  }, [source, data, metrics, chartOptions]);
  const effectiveTitle = result.model?.title ?? title ?? "Diagram";
  const galleryEntry = useMemo(
    () =>
      result.model
        ? {
            id: galleryId,
            model: result.model,
            layout: result.layout,
            metrics,
            title: effectiveTitle,
            imageFilename,
          }
        : null,
    [
      galleryId,
      result.model,
      result.layout,
      metrics,
      effectiveTitle,
      imageFilename,
    ],
  );
  const gallery = useDiagramGallery(galleryEntry, root);
  const galleryEntries = gallery?.entries;
  const expandedEntry =
    galleryEntries?.find(
      (entry) => entry.id === (selectedDiagramId ?? galleryId),
    ) ??
    galleryEntry ??
    galleryEntries?.[0];
  function selectExpandedDiagram(id: string) {
    setSelectedDiagramId(id);
    setExpandedZoom("fit");
    setExpandedResolvedZoom(undefined);
    setExpandedResetKey((value) => value + 1);
  }
  function navigateGallery(direction: -1 | 1) {
    if (!galleryEntries || !expandedEntry) return;
    const index = galleryEntries.findIndex(
      (entry) => entry.id === expandedEntry.id,
    );
    if (index < 0) return;
    const target = galleryEntries[index + direction];
    if (target) selectExpandedDiagram(target.id);
  }
  function changeExpanded(open: boolean) {
    if (!open) setSelectedDiagramId(null);
    setExpanded(open);
  }
  const sourceText =
    source ??
    (data?.extendedChart
      ? data.extendedChart.kind +
        "Chart\n" +
        JSON.stringify(
          {
            data: data.extendedChart.data,
            palette: data.extendedChart.palette,
            title: data.title,
          },
          null,
          2,
        )
      : JSON.stringify(data, null, 2));
  async function exportImage(isExpanded: boolean) {
    const element = isExpanded ? expandedSvg.current : svg.current;
    if (!element) throw new Error("Diagram unavailable.");
    await copyDiagramImage(element);
  }
  function viewer(isExpanded = false) {
    const entry = isExpanded ? expandedEntry : galleryEntry;
    if (!entry)
      return (
        <Alert title="Unable to render diagram" tone="warning" role="note">
          {result.error}
        </Alert>
      );
    return (
      <DiagramViewport
        key={"viewport-" + entry.id}
        data={entry.model}
        layout={entry.layout}
        metrics={entry.metrics}
        title={entry.title}
        zoom={isExpanded ? expandedZoom : zoom}
        onZoomChange={isExpanded ? setExpandedZoom : setZoom}
        onResolvedZoom={isExpanded ? setExpandedResolvedZoom : setResolvedZoom}
        resetKey={isExpanded ? expandedResetKey : resetKey}
        svgRef={isExpanded ? expandedSvg : svg}
        active={isExpanded ? expanded || inTab : !expanded && !sourceView}
        onGalleryNavigate={
          isExpanded && (galleryEntries?.length ?? 0) > 1
            ? navigateGallery
            : undefined
        }
        hidden={!isExpanded && sourceView}
      />
    );
  }
  function toolbar(isExpanded = false) {
    const changeZoom = isExpanded ? setExpandedZoom : setZoom;
    const recenter = isExpanded ? setExpandedResetKey : setResetKey;
    return (
      <DiagramToolbar
        key={"toolbar-" + (isExpanded ? expandedEntry?.id : galleryId)}
        zoom={isExpanded ? expandedResolvedZoom : resolvedZoom}
        onZoomChange={changeZoom}
        onFit={() => {
          changeZoom("fit");
          recenter((value) => value + 1);
        }}
        onExport={() => exportImage(isExpanded)}
        onSave={() => {
          const entry = isExpanded ? expandedEntry : galleryEntry;
          if (!entry) return;
          const filename = resolveImageFilename(
            entry.model,
            entry.imageFilename ?? gallery?.imageFilename,
          );
          setSaveRequest({ expanded: isExpanded, filename });
        }}
        onClose={isExpanded && !inTab ? () => changeExpanded(false) : undefined}
        movable={isExpanded}
        onExpand={
          isExpanded
            ? undefined
            : () => {
                setSourceView(false);
                selectExpandedDiagram(galleryId);
                if (tabHost) {
                  const entries = (galleryEntries?.length ? galleryEntries : galleryEntry ? [galleryEntry] : []).map(entry => ({
                    id: entry.id, model: entry.model, layout: entry.layout, metrics: entry.metrics, title: entry.title,
                    imageFilename: entry.imageFilename ?? gallery?.imageFilename,
                  }));
                  tabHost.open(galleryId, effectiveTitle, entries);
                } else changeExpanded(true);
              }
        }
        onSource={
          !isExpanded && showSource
            ? () => setSourceView((value) => !value)
            : undefined
        }
        showingSource={sourceView}
        disabled={isExpanded ? !expandedEntry : !result.model || sourceView}
      />
    );
  }
  function expandedViewer() {
    return (
      <div className={cx(s.expanded, galleryStyles.host)} aria-label={inTab ? "Diagram preview" : undefined}>
        {toolbar(true)}
        {viewer(true)}
        {galleryEntries && expandedEntry && (
          <DiagramGalleryNavigation
            entries={galleryEntries}
            activeId={expandedEntry.id}
            onSelect={selectExpandedDiagram}
          />
        )}
      </div>
    );
  }
  return (
    <Card {...props} ref={mergedRef} className={cx(s.diagram, className)}>
      <div className={s.header}>
        <strong data-diagram-title>{effectiveTitle}</strong>
        {toolbar()}
      </div>
      {sourceView && <DiagramSource source={sourceText} />}
      {(result.model || !sourceView) && viewer()}
      {inTab && tabHost.target && createPortal(expandedViewer(), tabHost.target)}
      <Dialog
        title={expandedEntry?.title ?? effectiveTitle}
        hideClose
        size="full"
        className={s.expandedDialog}
        open={expanded}
        onOpenChange={changeExpanded}
      >
        {expanded && expandedViewer()}
      </Dialog>
      <DiagramSaveDialog
        filename={saveRequest?.filename ?? null}
        onClose={() => setSaveRequest(null)}
        onSave={async (filename) => {
          const element = saveRequest?.expanded
            ? expandedSvg.current
            : svg.current;
          if (!element) throw new Error("Diagram unavailable.");
          await saveDiagramImage(element, filename);
        }}
      />
    </Card>
  );
}
export type DiagramPreviewProps = DiagramProps;
export function DiagramPreview(props: DiagramPreviewProps) {
  return <Diagram {...props} />;
}
export * from "./DiagramCanvas";
export { DiagramGallery, type DiagramGalleryProps } from "./DiagramGallery";
export type { DiagramImageFilename } from "./DiagramSaveDialog";
export * from "./DiagramToolbar";
export * from "./edges/DiagramEdge";
export * from "./edges/DiagramEdgeLabel";
export { layoutGraph } from "./layout/graphLayout";
export { createTextMetrics } from "./layout/textMetrics";
export * from "./nodes/DiagramGroup";
export * from "./nodes/DiagramNode";
export * from "./nodes/FlowchartNodes";
export * from "./nodes/UMLNodes";
export { parseDiagram } from "./parser/parseDiagram";
export type {
  DiagramData,
  DiagramEdgeData,
  DiagramGroupData,
  DiagramLayout,
  DiagramNodeData,
  DiagramStyle,
  DiagramTextMetrics,
  Direction,
  NodeType,
} from "./types";
