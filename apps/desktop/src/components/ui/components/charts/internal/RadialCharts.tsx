import type { ExtendedChart } from "./chartModels";
import type { DiagramTextMetrics } from "../../diagram/types";
import { Label, Legend } from "./chartFrame";
import { paletteColor, formatNumber } from "./chartScales";
type Model = Extract<ExtendedChart, { kind: "donut" | "radar" | "gauge" }>;
export function RadialCharts({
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
  const color = (i: number, c?: string) => paletteColor(model.palette, i, c);
  if (model.kind === "donut") {
    const total = model.data.reduce((sum, item) => sum + item.value, 0),
      r = 90,
      circ = 2 * Math.PI * r;
    let offset = 0;
    return (
      <g>
        <g transform="translate(150 150) rotate(-90)">
          {model.data.map((item, i) => {
            const length = (item.value / total) * circ,
              start = offset;
            offset += length;
            return (
              <circle
                key={i}
                data-chart-slice=""
                cx={0}
                cy={0}
                r={r}
                fill="none"
                stroke={color(i, item.color)}
                strokeWidth={42}
                strokeDasharray={length + " " + Math.max(0, circ - length)}
                strokeDashoffset={-start}
              >
                <desc data-ss-tooltip="">
                  {item.label +
                    ": " +
                    item.value +
                    " (" +
                    formatNumber((item.value / total) * 100) +
                    "%)"}
                </desc>
              </circle>
            );
          })}
        </g>
        <Label x={150} y={150} metrics={metrics} weight={600}>
          {formatNumber(total)}
        </Label>
        <g transform="translate(290 6)">
          <Legend
            items={model.data.map((item, i) => ({
              name: item.label + " · " + formatNumber(item.value),
              color: color(i, item.color),
            }))}
            metrics={metrics}
          />
        </g>
      </g>
    );
  }
  if (model.kind === "gauge") {
    const { value, label, min = 0, max = 100 } = model.data,
      cx = width / 2,
      cy = height - 65,
      r = 105,
      circ = Math.PI * r;
    return (
      <g>
        <path
          d={`M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          pathLength={circ}
          stroke="var(--ss-line)"
          strokeWidth={24}
          fill="none"
          strokeLinecap="round"
        />
        {value > min && (
          <path
            data-chart-gauge=""
            d={`M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            pathLength={circ}
            stroke={color(0, model.data.color)}
            strokeWidth={24}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={(circ * (value - min)) / (max - min) + " " + circ}
          >
            <desc data-ss-tooltip="">{value + " of " + max}</desc>
          </path>
        )}
        <text
          x={cx}
          y={cy - 12}
          fill="currentColor"
          textAnchor="middle"
          fontSize={metrics.fontSize * 2.4}
          fontWeight={600}
        >
          {formatNumber(value)}
        </text>
        {label && (
          <Label x={cx} y={cy + 10} metrics={metrics} maxWidth={width - 80}>
            {label}
          </Label>
        )}
        <Label x={cx - r} y={cy + 35} metrics={metrics}>
          {formatNumber(min)}
        </Label>
        <Label x={cx + r} y={cy + 35} metrics={metrics}>
          {formatNumber(max)}
        </Label>
      </g>
    );
  }
  const { labels, series } = model.data,
    max =
      model.data.max ??
      (Math.max(...series.flatMap((s) => [...s.values])) || 1);
  const cx = width / 2,
    cy = height - 200,
    r = 125,
    point = (i: number, v: number) => [
      cx + Math.sin((i * Math.PI * 2) / labels.length) * r * v,
      cy - Math.cos((i * Math.PI * 2) / labels.length) * r * v,
    ];
  return (
    <g>
      <Legend
        items={series.map((s, i) => ({
          name: s.name,
          color: color(i, s.color),
        }))}
        metrics={metrics}
      />
      {[0.25, 0.5, 0.75, 1].map((v) => (
        <polygon
          key={v}
          points={labels.map((_, i) => point(i, v).join(",")).join(" ")}
          fill="none"
          stroke="var(--ss-line)"
        />
      ))}
      {labels.map((label, i) => {
        const [x, y] = point(i, 1),
          [lx, ly] = point(i, 1.24);
        return (
          <g key={i}>
            <path d={`M${cx} ${cy}L${x} ${y}`} stroke="var(--ss-line)" />
            <Label x={lx} y={ly} metrics={metrics} maxWidth={110}>
              {label}
            </Label>
          </g>
        );
      })}
      {[0.25, 0.5, 0.75, 1].map((v) => (
        <text
          key={v}
          x={cx + 4}
          y={cy - r * v + 10}
          fontSize={metrics.fontSize * 0.8}
          fill="var(--ss-muted)"
        >
          {formatNumber(max * v)}
        </text>
      ))}
      {series.map((s, i) => (
        <g key={i}>
          <polygon
            points={s.values
              .map((v, j) => point(j, v / max).join(","))
              .join(" ")}
            fill={color(i, s.color)}
            fillOpacity={0.18}
            stroke={color(i, s.color)}
            strokeWidth={2}
          />
          {s.values.map((v, j) => {
            const [x, y] = point(j, v / max);
            return (
              <circle
                data-chart-point=""
                key={j}
                cx={x}
                cy={y}
                r={3}
                fill={color(i, s.color)}
              >
                <desc data-ss-tooltip="">
                  {s.name + " · " + labels[j] + ": " + v}
                </desc>
              </circle>
            );
          })}
        </g>
      ))}
    </g>
  );
}
