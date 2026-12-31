import { useId, useLayoutEffect, useRef, useState } from "react";
import "../../utilities/focusModality";
import { useMergedRef } from "../../utilities/useMergedRef";
import { hasKeyboardFocusIntent } from "../../utilities/focusModality";
import { Tooltip } from "../tooltip/Tooltip";
import type { ElementProps } from "../../utilities/types";
import type {
  Bounds,
  DiagramData,
  DiagramLayout,
  DiagramTextMetrics,
  PositionedNode,
} from "./types";
import { DiagramNode, DiagramText } from "./nodes/DiagramNode";
import {
  ProcessNode,
  DecisionNode,
  TerminalNode,
  DatabaseNode,
} from "./nodes/FlowchartNodes";
import {
  ActorNode,
  UseCaseNode,
  ClassNode,
  EntityNode,
  StateNode,
  ForkNode,
  JoinNode,
} from "./nodes/UMLNodes";
import { DiagramGroup } from "./nodes/DiagramGroup";
import { DataFlowNode } from "./nodes/DataFlowNodes";
import {
  DiagramEdge,
  DiagramMarkers,
  filledArrowInset,
} from "./edges/DiagramEdge";
import { DiagramEdgeLabel } from "./edges/DiagramEdgeLabel";
import {
  layoutTimeline,
  timelineTaskDescription,
} from "./layout/timelineLayout";
import { chartTickLabel, layoutChart, pieSlice } from "./layout/chartLayout";
import { markerContactInset } from "./layout/nodeGeometry";
import {
  usesPlainRelationshipLabels,
  activityDecisionText,
} from "./utilities/umlNotation";
import s from "./Diagram.module.css";
import {
  ExtendedChartCanvas,
  extendedChartDimensions,
} from "../charts/internal/ExtendedChartCanvas";
import {
  chartColor,
  taskColor,
  contrastText,
} from "../charts/internal/chartColors";

const nodeComponents = {
  "dfd-external": DataFlowNode,
  "dfd-process": DataFlowNode,
  "dfd-store": DataFlowNode,
  process: ProcessNode,
  decision: DecisionNode,
  terminal: TerminalNode,
  database: DatabaseNode,
  actor: ActorNode,
  usecase: UseCaseNode,
  class: ClassNode,
  entity: EntityNode,
  state: StateNode,
  fork: ForkNode,
  join: JoinNode,
};
function renderNode(node: PositionedNode, metrics: DiagramTextMetrics) {
  const Type = Object.hasOwn(nodeComponents, node.node.type)
    ? nodeComponents[node.node.type as keyof typeof nodeComponents]
    : DiagramNode;
  return <Type key={node.node.id} node={node} metrics={metrics} />;
}
function TimelineCanvas({
  data,
  metrics,
  markerPrefix,
}: {
  data: DiagramData;
  metrics: DiagramTextMetrics;
  markerPrefix: string;
}) {
  const layout = layoutTimeline(data.tasks ?? [], metrics);
  return (
    <g>
      <rect
        className={s.timelineHeader}
        x={12}
        y={layout.headerTop}
        width={layout.width - 24}
        height={layout.headerRowHeight * 2}
        rx={6}
      />
      <DiagramText
        lines={[layout.rangeLabel]}
        centerX={24}
        centerY={19}
        metrics={metrics}
        align="start"
        weight={500}
      />
      <DiagramText
        lines={["Task"]}
        centerX={24}
        centerY={layout.headerTop + layout.headerRowHeight}
        metrics={metrics}
        align="start"
        weight={600}
      />
      {layout.sections.map((section) => (
        <g key={section.y}>
          <rect
            className={s.timelineSection}
            x={12}
            y={section.y - section.height / 2}
            width={layout.width - 24}
            height={section.height}
            rx={5}
          />
          <DiagramText
            lines={section.lines}
            centerX={24}
            centerY={section.y}
            metrics={metrics}
            align="start"
            weight={600}
          />
        </g>
      ))}
      {layout.ticks.map((tick) => (
        <g
          key={tick.date}
          data-timeline-date={new Date(tick.date).toISOString()}
          data-weekend={tick.weekend}
        >
          {tick.weekend && (
            <rect
              className={s.timelineWeekend}
              x={tick.x}
              y={layout.headerTop + layout.headerRowHeight}
              width={tick.width}
              height={
                layout.height - 20 - layout.headerTop - layout.headerRowHeight
              }
            />
          )}
          <path
            className={s.gridLine}
            d={`M${tick.x} ${layout.headerTop + layout.headerRowHeight}V${layout.height - 20}`}
          />
          <DiagramText
            lines={[tick.label]}
            centerX={tick.x + tick.width / 2}
            centerY={layout.headerTop + layout.headerRowHeight * 1.5}
            metrics={metrics}
            className={s.mutedText}
            weight={500}
          />
        </g>
      ))}
      <path
        className={s.gridLine}
        d={`M${layout.startX + layout.plotWidth} ${layout.headerTop + layout.headerRowHeight}V${layout.height - 20}M${layout.startX} ${layout.headerTop + layout.headerRowHeight}H${layout.startX + layout.plotWidth}`}
      />
      {layout.groups.map((group) => (
        <g key={group.x} data-timeline-period={group.label}>
          <desc data-ss-tooltip="">{group.label}</desc>
          <path
            className={s.gridLine}
            d={`M${group.x} ${layout.headerTop}V${layout.headerBottom}`}
          />
          <DiagramText
            lines={[
              metrics.width(group.label, 600) + 12 <= group.width
                ? group.label
                : group.shortLabel,
            ]}
            centerX={group.x + group.width / 2}
            centerY={layout.headerTop + layout.headerRowHeight / 2}
            metrics={metrics}
            weight={600}
          />
        </g>
      ))}
      {layout.rows.map((row) => {
        const prior = layout.rows.find(
          (item) => item.task.id === row.task.after,
        );
        if (!prior || prior === row) return null;
        const end = row.x - (row.task.status === "milestone" ? 9 : 0) - 0.5;
        const source =
          prior.task.status === "milestone"
            ? prior.x + 9
            : Math.max(prior.x + 2, prior.endX);
        const shaft = end - filledArrowInset;
        const sign = row.centerY > prior.centerY ? 1 : -1;
        const gap = shaft - source;
        let path: string;
        if (gap >= 24) {
          const lane = (source + shaft) / 2;
          const radius = 6;
          path = `M${source} ${prior.centerY}H${lane - radius}Q${lane} ${prior.centerY} ${lane} ${prior.centerY + sign * radius}V${row.centerY - sign * radius}Q${lane} ${row.centerY} ${lane + radius} ${row.centerY}H${shaft}`;
        } else {
          // Adjacent tasks share a calendar boundary. Leave the prior bar
          // vertically and approach the next bar from the left.
          const x =
            prior.task.status === "milestone"
              ? prior.x
              : Math.max(prior.x + 1, prior.endX - 8);
          const y =
            prior.centerY + sign * (prior.task.status === "milestone" ? 9 : 11);
          const middle = (prior.centerY + row.centerY) / 2;
          const lane = Math.min(x - 12, shaft - 12);
          const radius = Math.min(5, Math.abs(middle - y) / 2);
          path = `M${x} ${y}V${middle - sign * radius}Q${x} ${middle} ${x - radius} ${middle}H${lane + radius}Q${lane} ${middle} ${lane} ${middle + sign * radius}V${row.centerY - sign * radius}Q${lane} ${row.centerY} ${lane + radius} ${row.centerY}H${shaft}`;
        }
        return (
          <path
            key={row.task.id}
            className={s.timelineDependency}
            data-timeline-from={prior.task.id}
            data-timeline-to={row.task.id}
            markerEnd={`url(#${markerPrefix}-arrow)`}
            d={path}
          />
        );
      })}
      {layout.rows.map((row) => {
        const color = taskColor(data, row.task);
        const paint = color ? { fill: color, stroke: color } : undefined;
        return (
          <g
            key={row.task.id}
            data-timeline-task={row.task.id}
            role="img"
            aria-label={timelineTaskDescription(row.task)}
            tabIndex={0}
          >
            <desc data-ss-tooltip="">{timelineTaskDescription(row.task)}</desc>
            <DiagramText
              lines={row.lines}
              centerX={36}
              centerY={row.centerY}
              metrics={metrics}
              align="start"
            />
            {row.task.status === "milestone" ? (
              <path
                className={s.taskBar}
                data-status={row.task.status}
                style={paint}
                d={`M${row.x} ${row.centerY - 9}l9 9 -9 9 -9 -9Z`}
              />
            ) : (
              <rect
                className={s.taskBar}
                data-status={row.task.status}
                style={paint}
                x={row.x}
                y={row.y}
                width={Math.max(2, row.endX - row.x)}
                height={22}
                rx={5}
              />
            )}
            {row.task.status !== "milestone" &&
              row.endX - row.x >
                metrics.width(Number(row.duration.toFixed(2)) + "d", 500) +
                  16 && (
                <DiagramText
                  lines={[Number(row.duration.toFixed(2)) + "d"]}
                  centerX={(row.x + row.endX) / 2}
                  centerY={row.centerY}
                  metrics={metrics}
                  weight={500}
                  className={s.timelineDuration}
                  style={color ? { fill: contrastText(color) } : undefined}
                  data-status={row.task.status}
                />
              )}
          </g>
        );
      })}
    </g>
  );
}
function ChartCanvas({
  data,
  metrics,
}: {
  data: DiagramData;
  metrics: DiagramTextMetrics;
}) {
  const chart = data.chart!;
  const plotId = "ss-plot-" + useId().replace(/[^\w-]/g, "");
  if (data.kind === "pie") {
    const values = chart.series[0].values;
    const total = values.reduce((a, b) => a + b, 0);
    let angle = -Math.PI / 2;
    return (
      <g>
        {values.map((value, i) => {
          const start = angle;
          angle += (Math.PI * 2 * value) / total;
          return (
            <path
              key={i}
              d={pieSlice(144, 144, 116, start, angle)}
              fill={chartColor(data, i)}
              className={s.pieSlice}
            >
              <desc data-ss-tooltip="">{chart.labels[i] + ": " + value}</desc>
            </path>
          );
        })}
        {chart.labels.map((label, i) => (
          <g key={i} transform={`translate(288 ${28 + i * 26})`}>
            <rect width={12} height={12} rx={3} fill={chartColor(data, i)} />
            <DiagramText
              lines={[label + " (" + values[i] + ")"]}
              centerX={20}
              centerY={6}
              metrics={metrics}
              align="start"
            />
          </g>
        ))}
      </g>
    );
  }
  const geometry = layoutChart(chart, metrics);
  const { plot, x, y, ticks, zero } = geometry;
  const bars = chart.series.filter((series) => series.type === "bar");
  const barWidth = Math.min(
    38,
    ((plot.width / chart.labels.length) * 0.65) / Math.max(1, bars.length),
  );
  return (
    <g>
      <defs>
        <clipPath id={plotId}>
          <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} />
        </clipPath>
      </defs>
      {chart.series.map((series, index) => {
        const item = geometry.legend[index],
          color = chartColor(data, index);
        return (
          <g key={index} data-chart-legend={series.name}>
            {series.type === "bar" ? (
              <rect
                x={item.x}
                y={item.y - 6}
                width={14}
                height={12}
                rx={3}
                fill={color}
                className={s.chartBar}
              />
            ) : (
              <path
                d={`M${item.x} ${item.y}h14`}
                stroke={color}
                strokeWidth={2.5}
              />
            )}
            <DiagramText
              lines={item.lines}
              centerX={item.x + 22}
              centerY={item.y}
              metrics={metrics}
              align="start"
              className={s.mutedText}
            />
          </g>
        );
      })}
      {chart.yAxisTitle && (
        <DiagramText
          lines={[chart.yAxisTitle]}
          centerX={plot.x}
          centerY={plot.y - 18}
          metrics={metrics}
          align="start"
          weight={600}
        />
      )}
      <rect
        className={s.chartPlot}
        x={plot.x}
        y={plot.y}
        width={plot.width}
        height={plot.height}
        rx={5}
      />
      {ticks.map((value, i) => (
        <g key={i}>
          <path
            className={s.gridLine}
            d={`M${plot.x} ${y(value)}H${plot.x + plot.width}`}
          />
          <DiagramText
            lines={[chartTickLabel(value)]}
            centerX={plot.x - 8}
            centerY={y(value)}
            metrics={metrics}
            align="end"
            className={s.mutedText}
          />
        </g>
      ))}
      {chart.labels.map((_label, i) => (
        <DiagramText
          key={i}
          lines={geometry.xLabels[i]}
          centerX={x(i)}
          centerY={
            plot.y +
            plot.height +
            12 +
            (geometry.xLabels[i].length * metrics.lineHeight) / 2
          }
          metrics={metrics}
          className={s.mutedText}
        />
      ))}
      <g clipPath={`url(#${plotId})`}>
        {chart.series.map((series, index) => {
          const color = chartColor(data, index);
          if (series.type === "bar") {
            const offset =
              (bars.indexOf(series) - (bars.length - 1) / 2) * barWidth;
            return (
              <g key={index}>
                {series.values.map((value, i) => (
                  <rect
                    key={i}
                    x={x(i) + offset - barWidth / 2 + 1}
                    y={Math.min(zero, y(value))}
                    width={Math.max(1, barWidth - 2)}
                    height={Math.abs(zero - y(value))}
                    rx={Math.min(5, barWidth / 4)}
                    fill={color}
                    className={s.chartBar}
                  >
                    <desc data-ss-tooltip="">
                      {chart.labels[i] + ": " + value}
                    </desc>
                  </rect>
                ))}
              </g>
            );
          }
          return (
            <g key={index}>
              <polyline
                points={series.values
                  .map((value, i) => x(i) + "," + y(value))
                  .join(" ")}
                fill="none"
                stroke={color}
                strokeWidth={2.5}
                className={s.chartSeries}
              />
              {series.values.map((value, i) => (
                <circle
                  key={i}
                  cx={x(i)}
                  cy={y(value)}
                  r={4}
                  fill={color}
                  className={s.chartPoint}
                >
                  <desc data-ss-tooltip="">
                    {chart.labels[i] + ": " + value}
                  </desc>
                </circle>
              ))}
            </g>
          );
        })}
      </g>
    </g>
  );
}
export function diagramDimensions(
  data: DiagramData,
  layout: DiagramLayout | undefined,
  metrics: DiagramTextMetrics,
) {
  if (data.extendedChart)
    return extendedChartDimensions(data.extendedChart, metrics);
  if (data.kind === "gantt") return layoutTimeline(data.tasks ?? [], metrics);
  if (data.kind === "pie")
    return {
      width: Math.max(
        450,
        ...(data.chart?.labels ?? []).map(
          (label, i) =>
            metrics.width(
              label + " (" + data.chart?.series[0].values[i] + ")",
            ) + 340,
        ),
      ),
      height: Math.max(290, 52 + (data.chart?.labels.length ?? 0) * 26),
    };
  if (data.kind === "xy") return layoutChart(data.chart!, metrics);
  return { width: layout?.width ?? 320, height: layout?.height ?? 180 };
}
export interface DiagramCanvasProps extends ElementProps<"svg", "children"> {
  data: DiagramData;
  layout?: DiagramLayout;
  metrics: DiagramTextMetrics;
  title?: string;
}
export function DiagramCanvas({
  data,
  layout,
  metrics,
  title = "Diagram",
  className,
  ref,
  ...props
}: DiagramCanvasProps) {
  const markerPrefix = "ss-diagram-" + useId().replace(/[^\w-]/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const mergedRef = useMergedRef(svgRef, ref);
  const [strokeWidth, setStrokeWidth] = useState(1.5);
  const [hint, setHint] = useState<{ target: Element; content: string } | null>(
    null,
  );
  function showHint(target: EventTarget | null) {
    let element = target instanceof SVGElement ? target : null;
    while (element && element !== svgRef.current) {
      const description = [...element.children].find((child) =>
        child.matches("desc[data-ss-tooltip]"),
      );
      const content = description?.textContent;
      if (content) {
        const anchor = element;
        setHint((previous) =>
          previous?.target === anchor && previous.content === content
            ? previous
            : { target: anchor, content },
        );
        return;
      }
      element =
        element.parentElement instanceof SVGElement
          ? element.parentElement
          : null;
    }
    setHint(null);
  }
  useLayoutEffect(() => {
    setHint(null);
  }, [data, title]);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const sync = () => {
      const group = svg.querySelector("marker > g");
      if (!group) return;
      const width = Number.parseFloat(getComputedStyle(group).strokeWidth);
      if (Number.isFinite(width) && width >= 0) setStrokeWidth(width);
    };
    sync();
    const observer = new MutationObserver(sync);
    for (
      let element: Element | null = svg;
      element;
      element = element.parentElement
    )
      observer.observe(element, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      });
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);
  const size = diagramDimensions(data, layout, metrics);
  const bounds = new Map<string, Bounds>([
    ...(layout?.nodes ?? []).map((node) => [node.node.id, node] as const),
    ...(layout?.groups ?? []).map((group) => [group.group.id, group] as const),
  ]);
  const customWidths = [
    ...new Set(
      data.edges.flatMap((edge) =>
        edge.style?.strokeWidth === undefined ? [] : [edge.style.strokeWidth],
      ),
    ),
  ];
  const edgeMarkerPrefix = (width: number) =>
    markerPrefix + "-width-" + String(width).replace(".", "_");
  return (
    <>
      <svg
        {...props}
        ref={mergedRef}
        xmlns="http://www.w3.org/2000/svg"
        className={[s.canvas, className].filter(Boolean).join(" ")}
        viewBox={`0 0 ${size.width} ${size.height}`}
        width={size.width}
        height={size.height}
        role="img"
        aria-label={props["aria-label"] ?? title}
        data-diagram-kind={data.kind ?? "flowchart"}
        onPointerMove={(event) => {
          props.onPointerMove?.(event);
          if (
            !event.defaultPrevented &&
            event.pointerType !== "touch" &&
            !event.buttons &&
            !event.currentTarget.closest(
              '[data-dragging="true"], [data-space-held="true"]',
            )
          ) {
            showHint(event.target);
          } else {
            setHint(null);
          }
        }}
        onPointerLeave={(event) => {
          props.onPointerLeave?.(event);
          setHint(null);
        }}
        onPointerDown={(event) => {
          props.onPointerDown?.(event);
          setHint(null);
        }}
        onWheel={(event) => {
          props.onWheel?.(event);
          setHint(null);
        }}
        onFocus={(event) => {
          props.onFocus?.(event);
          if (!event.defaultPrevented && hasKeyboardFocusIntent())
            showHint(event.target);
        }}
        onBlur={(event) => {
          props.onBlur?.(event);
          setHint(null);
        }}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          setHint(null);
        }}
      >
        <desc>{title}</desc>
        <DiagramMarkers prefix={markerPrefix} markerStrokeWidth={strokeWidth} />
        {customWidths.map((width) => (
          <DiagramMarkers
            key={width}
            prefix={edgeMarkerPrefix(width)}
            markerStrokeWidth={width}
            customStrokeWidth={width}
          />
        ))}
        {data.extendedChart ? (
          <ExtendedChartCanvas model={data.extendedChart} metrics={metrics} />
        ) : data.kind === "gantt" ? (
          <TimelineCanvas
            data={data}
            metrics={metrics}
            markerPrefix={markerPrefix}
          />
        ) : data.kind === "pie" || data.kind === "xy" ? (
          <ChartCanvas data={data} metrics={metrics} />
        ) : (
          <>
            {layout?.groups.map((group) => (
              <DiagramGroup
                key={group.group.id}
                group={group}
                metrics={metrics}
                kind={data.kind}
              />
            ))}
            {data.kind === "sequence" &&
              layout?.nodes.map((node) => (
                <path
                  key={node.node.id}
                  className={s.lifeline}
                  data-lifeline-id={node.node.id}
                  style={{
                    stroke: node.node.style?.lifeline,
                    strokeOpacity: node.node.style?.lifeline ? 1 : undefined,
                  }}
                  d={`M${node.x + node.width / 2} ${node.y + node.height}V${layout.height - 24}`}
                />
              ))}
            {layout?.edges.map((edge, i) => {
              const customWidth = edge.edge.style?.strokeWidth;
              const edgeWidth = customWidth ?? strokeWidth;
              const inset = (start: boolean) => {
                if (edge.sharedBranch) return 0;
                const marker = start ? edge.edge.start : edge.edge.end;
                if (!marker) return 0;
                if (data.kind === "sequence")
                  return (1 + (marker === "arrow" ? 0 : edgeWidth)) / 2;
                const node = bounds.get(start ? edge.edge.from : edge.edge.to);
                if (!node) return 0;
                const point = edge.points[start ? 0 : edge.points.length - 1];
                const toward =
                  edge.curve?.[start ? 0 : 1] ??
                  edge.points[start ? 1 : edge.points.length - 2];
                return markerContactInset(
                  node,
                  point,
                  toward,
                  marker,
                  edgeWidth,
                );
              };
              return (
                <DiagramEdge
                  key={i}
                  edge={edge}
                  markerPrefix={
                    customWidth === undefined
                      ? markerPrefix
                      : edgeMarkerPrefix(customWidth)
                  }
                  markerStrokeWidth={edgeWidth}
                  startInset={inset(true)}
                  endInset={inset(false)}
                  squareBends={
                    data.kind === "dfd" ||
                    (data.kind === "usecase" && edge.points.length > 2)
                  }
                />
              );
            })}
            {layout?.nodes.map((node) => renderNode(node, metrics))}
            {layout?.edges.map((edge, i) => (
              <DiagramEdgeLabel
                key={i}
                edge={edge}
                metrics={metrics}
                plain={
                  usesPlainRelationshipLabels(data.kind) &&
                  !(
                    data.kind === "activity" &&
                    activityDecisionText(edge.edge.label)
                  )
                }
              />
            ))}
          </>
        )}
      </svg>
      {hint && <Tooltip target={hint.target} content={hint.content} />}
    </>
  );
}
