import type { ReactNode } from "react";
import type { DiagramTextMetrics } from "../../diagram/types";
import { formatNumber, scale, ticks } from "./chartScales";
import { wrapText } from "../../diagram/layout/textMetrics";
export type Frame = { x: number; y: number; width: number; height: number };
export function Label({
  x,
  y,
  children,
  metrics,
  anchor = "middle",
  maxWidth = 160,
  weight = 400,
}: {
  x: number;
  y: number;
  children: string;
  metrics: DiagramTextMetrics;
  anchor?: "start" | "middle" | "end";
  maxWidth?: number;
  weight?: number;
}) {
  const lines = wrapText(children, metrics, Math.max(10, maxWidth), weight);
  return (
    <text
      x={x}
      y={y}
      fill="currentColor"
      fontSize={metrics.fontSize}
      fontWeight={weight}
      textAnchor={anchor}
      dominantBaseline="middle"
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : metrics.lineHeight}>
          {line}
        </tspan>
      ))}
    </text>
  );
}
export function Legend({
  items,
  metrics,
}: {
  items: readonly { name: string; color: string }[];
  metrics: DiagramTextMetrics;
}) {
  return (
    <g>
      {items.map((item, i) => (
        <g
          key={i}
          data-chart-legend={item.name}
          transform={`translate(24 ${22 + i * (metrics.lineHeight + 8)})`}
        >
          <rect width={12} height={12} y={-6} rx={2} fill={item.color} />
          <Label x={20} y={0} anchor="start" maxWidth={420} metrics={metrics}>
            {item.name}
          </Label>
        </g>
      ))}
    </g>
  );
}
export function Axis({
  frame,
  bounds,
  metrics,
  xBounds,
  children,
}: {
  frame: Frame;
  bounds: [number, number];
  metrics: DiagramTextMetrics;
  xBounds?: [number, number];
  children: ReactNode;
}) {
  const y = scale(bounds, frame.y + frame.height, frame.y);
  const x = xBounds && scale(xBounds, frame.x, frame.x + frame.width);
  return (
    <g>
      <rect
        {...frame}
        fill="var(--ss-panel-2)"
        stroke="var(--ss-line)"
        rx={4}
      />
      {ticks(bounds).map((v, i) => (
        <g key={i}>
          <path
            d={`M${frame.x} ${y(v)}h${frame.width}`}
            stroke="var(--ss-line)"
          />
          <Label x={frame.x - 8} y={y(v)} anchor="end" metrics={metrics}>
            {formatNumber(v)}
          </Label>
        </g>
      ))}
      {xBounds &&
        x &&
        ticks(xBounds).map((v, i) => (
          <g key={i}>
            <path
              d={`M${x(v)} ${frame.y}v${frame.height}`}
              stroke="var(--ss-line)"
            />
            <Label x={x(v)} y={frame.y + frame.height + 18} metrics={metrics}>
              {formatNumber(v)}
            </Label>
          </g>
        ))}
      {children}
    </g>
  );
}
export function categoryX(frame: Frame, count: number) {
  return (i: number) => frame.x + ((i + 0.5) * frame.width) / count;
}
export function Categories({
  labels,
  frame,
  metrics,
}: {
  labels: readonly string[];
  frame: Frame;
  metrics: DiagramTextMetrics;
}) {
  const x = categoryX(frame, labels.length);
  return (
    <g>
      {labels.map((label, i) => (
        <Label
          key={i}
          x={x(i)}
          y={frame.y + frame.height + 18}
          maxWidth={frame.width / labels.length - 8}
          metrics={metrics}
        >
          {label}
        </Label>
      ))}
    </g>
  );
}
