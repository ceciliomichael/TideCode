import type { ExtendedChart } from "./chartModels";
import type { DiagramTextMetrics } from "../../diagram/types";
import { Axis, Categories, categoryX, Legend, type Frame } from "./chartFrame";
import { domain, scale, paletteColor, formatNumber } from "./chartScales";
type Model = Extract<
  ExtendedChart,
  { kind: "area" | "scatter" | "bubble" | "waterfall" }
>;
export function CartesianCharts({
  model,
  frame,
  metrics,
}: {
  model: Model;
  frame: Frame;
  metrics: DiagramTextMetrics;
}) {
  const color = (i: number, c?: string) => paletteColor(model.palette, i, c);
  if (model.kind === "area") {
    const { labels, series } = model.data;
    const bounds = domain(
        series.flatMap((s) => [...s.values]),
        true,
      ),
      y = scale(bounds, frame.y + frame.height, frame.y);
    const x = categoryX(frame, labels.length);
    return (
      <g>
        <Legend
          items={series.map((s, i) => ({
            name: s.name,
            color: color(i, s.color),
          }))}
          metrics={metrics}
        />
        <Axis frame={frame} bounds={bounds} metrics={metrics}>
          {series.map((s, i) => {
            const points = s.values.map((v, j) => [x(j), y(v)]);
            const c = color(i, s.color);
            return (
              <g key={i}>
                <polygon
                  points={[
                    [x(0), y(0)],
                    ...points,
                    [x(labels.length - 1), y(0)],
                  ]
                    .map((p) => p.join(","))
                    .join(" ")}
                  fill={c}
                  fillOpacity={0.2}
                />
                <polyline
                  points={points.map((p) => p.join(",")).join(" ")}
                  stroke={c}
                  strokeWidth={2.5}
                  fill="none"
                />
                {points.map(([px, py], j) => (
                  <circle
                    key={j}
                    data-chart-point=""
                    cx={px}
                    cy={py}
                    r={3.5}
                    fill={c}
                  >
                    <desc data-ss-tooltip="">
                      {s.name + " · " + labels[j] + ": " + s.values[j]}
                    </desc>
                  </circle>
                ))}
              </g>
            );
          })}
        </Axis>
        <Categories labels={labels} frame={frame} metrics={metrics} />
      </g>
    );
  }
  if (model.kind === "waterfall") {
    let total = 0;
    const steps = model.data.map((item) => {
      const start = total;
      total += item.value;
      return { ...item, start, end: total };
    });
    const bounds = domain([0, ...steps.flatMap((s) => [s.start, s.end])], true),
      y = scale(bounds, frame.y + frame.height, frame.y),
      x = categoryX(frame, steps.length),
      w = Math.min(54, (frame.width / steps.length) * 0.64);
    return (
      <g>
        <Axis frame={frame} bounds={bounds} metrics={metrics}>
          {steps.map((s, i) => (
            <g key={i}>
              {i > 0 && (
                <path
                  d={`M${x(i - 1) + w / 2} ${y(s.start)}H${x(i) - w / 2}`}
                  stroke="var(--ss-muted)"
                  strokeDasharray="3 3"
                />
              )}
              <rect
                data-chart-bar=""
                x={x(i) - w / 2}
                y={Math.min(y(s.start), y(s.end))}
                width={w}
                height={Math.max(1, Math.abs(y(s.start) - y(s.end)))}
                rx={2}
                fill={
                  s.color ??
                  model.palette?.[
                    (s.value < 0 ? 1 : 0) % model.palette.length
                  ] ??
                  (s.value < 0 ? "var(--ss-red)" : "var(--ss-green)")
                }
              >
                <desc data-ss-tooltip="">
                  {s.label +
                    ": " +
                    s.value +
                    " · Total: " +
                    formatNumber(s.end)}
                </desc>
              </rect>
            </g>
          ))}
        </Axis>
        <Categories
          labels={steps.map((s) => s.label)}
          frame={frame}
          metrics={metrics}
        />
      </g>
    );
  }
  const { series } = model.data,
    points = series.flatMap((s) => [...s.points]);
  const xb = domain(points.map((p) => p.x)),
    yb = domain(points.map((p) => p.y));
  const x = scale(xb, frame.x + 18, frame.x + frame.width - 18),
    y = scale(yb, frame.y + frame.height - 18, frame.y + 18);
  // Pad domains instead of moving marks relative to axis ticks.
  const xp: [number, number] = [
    xb[0] - ((xb[1] - xb[0]) * 18) / (frame.width - 36),
    xb[1] + ((xb[1] - xb[0]) * 18) / (frame.width - 36),
  ];
  const yp: [number, number] = [
    yb[0] - ((yb[1] - yb[0]) * 18) / (frame.height - 36),
    yb[1] + ((yb[1] - yb[0]) * 18) / (frame.height - 36),
  ];
  const maxSize = Math.max(...points.map((p) => p.size ?? 1));
  return (
    <g>
      <Legend
        items={series.map((s, i) => ({
          name: s.name,
          color: color(i, s.color),
        }))}
        metrics={metrics}
      />
      <Axis frame={frame} bounds={yp} xBounds={xp} metrics={metrics}>
        {series.map((s, i) => (
          <g key={i}>
            {s.points.map((p, j) => (
              <circle
                key={j}
                data-chart-point=""
                cx={x(p.x)}
                cy={y(p.y)}
                r={
                  model.kind === "bubble"
                    ? 18 * Math.sqrt(p.size! / maxSize)
                    : 4.5
                }
                fill={color(i, s.color)}
                fillOpacity={0.72}
                stroke={color(i, s.color)}
              >
                <desc data-ss-tooltip="">
                  {(p.label ?? s.name) +
                    ": (" +
                    p.x +
                    ", " +
                    p.y +
                    ")" +
                    (model.kind === "bubble" ? " · Size: " + p.size : "")}
                </desc>
              </circle>
            ))}
          </g>
        ))}
      </Axis>
    </g>
  );
}
