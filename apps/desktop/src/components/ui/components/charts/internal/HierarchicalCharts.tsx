import type { ExtendedChart, TreeItem } from "./chartModels";
import { treeValue } from "./chartModels";
import type { DiagramTextMetrics } from "../../diagram/types";
import { Label, type Frame } from "./chartFrame";
import { paletteColor, formatNumber } from "./chartScales";
type Model = Extract<ExtendedChart, { kind: "heatmap" | "funnel" | "treemap" }>;
export function HierarchicalCharts({
  model,
  width,
  height,
  metrics,
}: {
  model: Model;
  width: number;
  height: number;
  metrics: DiagramTextMetrics;
}) {
  if (model.kind === "heatmap") {
    const { rows, columns, values, color } = model.data,
      cellW = (width - 180) / columns.length,
      cellH = 34,
      x = 158,
      y = 64;
    const all = values.flat(),
      min = Math.min(...all),
      max = Math.max(...all),
      fill = paletteColor(model.palette, 0, color);
    return (
      <g>
        {columns.map((label, i) => (
          <Label
            key={i}
            x={x + (i + 0.5) * cellW}
            y={20}
            maxWidth={cellW - 4}
            metrics={metrics}
          >
            {label}
          </Label>
        ))}
        {rows.map((label, i) => (
          <g key={i}>
            <Label
              x={x - 10}
              y={y + (i + 0.5) * cellH}
              maxWidth={140}
              anchor="end"
              metrics={metrics}
            >
              {label}
            </Label>
            {values[i].map((v, j) => (
              <rect
                key={j}
                data-chart-cell=""
                x={x + j * cellW + 1}
                y={y + i * cellH + 1}
                width={cellW - 2}
                height={cellH - 2}
                rx={3}
                fill={fill}
                fillOpacity={
                  min === max ? 0.65 : 0.12 + (0.88 * (v - min)) / (max - min)
                }
              >
                <desc data-ss-tooltip="">
                  {label + " · " + columns[j] + ": " + v}
                </desc>
              </rect>
            ))}
          </g>
        ))}
        <Label
          x={x}
          y={height - 22}
          anchor="start"
          maxWidth={width - 180}
          metrics={metrics}
        >
          {formatNumber(min) +
            " → " +
            formatNumber(max) +
            " (lighter → darker)"}
        </Label>
      </g>
    );
  }
  if (model.kind === "funnel") {
    const max = Math.max(...model.data.map((item) => item.value)),
      available = width - 240,
      center = available / 2 + 16;
    return (
      <g>
        {model.data.map((item, i) => {
          const w = (available * item.value) / max,
            y = 16 + i * 45;
          return (
            <g key={i}>
              <rect
                data-chart-stage=""
                x={center - w / 2}
                y={y}
                width={w}
                height={33}
                rx={4}
                fill={paletteColor(model.palette, i, item.color)}
              >
                <desc data-ss-tooltip="">{item.label + ": " + item.value}</desc>
              </rect>
              <Label
                x={available + 30}
                y={y + 16}
                anchor="start"
                maxWidth={200}
                metrics={metrics}
              >
                {item.label + " · " + formatNumber(item.value)}
              </Label>
            </g>
          );
        })}
      </g>
    );
  }
  function cells(
    items: readonly TreeItem[],
    frame: Frame,
    depth: number,
    base: number,
    inherited?: string,
  ): React.ReactNode {
    const total = items.reduce((sum, item) => sum + treeValue(item), 0),
      horizontal = frame.width >= frame.height;
    let offset = 0;
    return items.map((item, i) => {
      const fraction = treeValue(item) / total,
        extent = (horizontal ? frame.width : frame.height) * fraction;
      const box = {
        x: frame.x + (horizontal ? offset : 0),
        y: frame.y + (horizontal ? 0 : offset),
        width: horizontal ? extent : frame.width,
        height: horizontal ? frame.height : extent,
      };
      offset += extent;
      const color = paletteColor(
        model.palette,
        depth ? base : i,
        item.color ?? inherited,
      );
      return (
        <g key={i} data-chart-tree-node="">
          <rect
            {...box}
            fill={color}
            fillOpacity={item.children ? 0.12 : 0.86}
            stroke="var(--ss-panel)"
            strokeWidth={2}
          >
            <desc data-ss-tooltip="">
              {item.label + ": " + treeValue(item)}
            </desc>
          </rect>
          {item.children
            ? cells(item.children, box, depth + 1, depth ? base : i, color)
            : null}
          {box.width > metrics.width(item.label) + 12 &&
            box.height > metrics.lineHeight * 2 + 8 &&
            !item.children && (
              <text
                x={box.x + 6}
                y={box.y + metrics.lineHeight}
                fill="currentColor"
                stroke="var(--ss-panel)"
                strokeWidth={3}
                paintOrder="stroke"
                fontSize={metrics.fontSize}
              >
                {item.label}
                <tspan x={box.x + 6} dy={metrics.lineHeight}>
                  {formatNumber(treeValue(item))}
                </tspan>
              </text>
            )}
        </g>
      );
    });
  }
  return (
    <g>
      {cells(
        model.data,
        { x: 12, y: 12, width: width - 24, height: height - 24 },
        0,
        0,
      )}
    </g>
  );
}
