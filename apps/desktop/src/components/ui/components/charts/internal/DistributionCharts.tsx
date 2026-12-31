import type { ExtendedChart } from "./chartModels";
import type { DiagramTextMetrics } from "../../diagram/types";
import { Axis, Categories, categoryX, type Frame } from "./chartFrame";
import { histogram, boxStatistics } from "./chartStatistics";
import { domain, scale, paletteColor, formatNumber } from "./chartScales";
type Model = Extract<ExtendedChart, { kind: "histogram" | "boxplot" }>;
export function DistributionCharts({
  model,
  frame,
  metrics,
}: {
  model: Model;
  frame: Frame;
  metrics: DiagramTextMetrics;
}) {
  if (model.kind === "histogram") {
    const { min, max, step, counts } = histogram(
        model.data.values,
        model.data.bins,
      ),
      bounds: [number, number] = [0, Math.max(...counts, 1)],
      y = scale(bounds, frame.y + frame.height, frame.y),
      w = frame.width / counts.length;
    return (
      <Axis
        frame={frame}
        bounds={bounds}
        xBounds={[min, max]}
        metrics={metrics}
      >
        {counts.map((count, i) => (
          <rect
            key={i}
            data-chart-bin=""
            x={frame.x + i * w}
            y={y(count)}
            width={Math.max(0, w - 1)}
            height={y(0) - y(count)}
            fill={paletteColor(model.palette, 0, model.data.color)}
          >
            <desc data-ss-tooltip="">
              {formatNumber(min + i * step) +
                " – " +
                formatNumber(min + (i + 1) * step) +
                ": " +
                count}
            </desc>
          </rect>
        ))}
      </Axis>
    );
  }
  const stats = model.data.map((s) => ({ ...s, ...boxStatistics(s.values) })),
    bounds = domain(stats.flatMap((s) => [...s.values])),
    y = scale(bounds, frame.y + frame.height, frame.y),
    x = categoryX(frame, stats.length),
    w = Math.min(46, (frame.width / stats.length) * 0.5);
  return (
    <g>
      <Axis frame={frame} bounds={bounds} metrics={metrics}>
        {stats.map((s, i) => {
          const c = paletteColor(model.palette, i, s.color),
            cx = x(i);
          return (
            <g key={i} data-chart-box="">
              <path
                d={`M${cx} ${y(s.low)}V${y(s.high)}M${cx - w / 3} ${y(s.low)}h${(w * 2) / 3}M${cx - w / 3} ${y(s.high)}h${(w * 2) / 3}`}
                stroke={c}
                strokeWidth={1.5}
              />
              <rect
                x={cx - w / 2}
                y={y(s.q3)}
                width={w}
                height={Math.max(1, y(s.q1) - y(s.q3))}
                fill={c}
                fillOpacity={0.22}
                stroke={c}
              />
              <path
                d={`M${cx - w / 2} ${y(s.median)}h${w}`}
                stroke={c}
                strokeWidth={2.5}
              />
              {s.outliers.map((v, j) => (
                <circle key={j} cx={cx} cy={y(v)} r={3} fill={c}>
                  <desc data-ss-tooltip="">{"Outlier: " + v}</desc>
                </circle>
              ))}
              <desc data-ss-tooltip="">
                {s.label +
                  ": Q1 " +
                  s.q1 +
                  ", median " +
                  s.median +
                  ", Q3 " +
                  s.q3 +
                  ", whiskers " +
                  s.low +
                  "–" +
                  s.high}
              </desc>
            </g>
          );
        })}
      </Axis>
      <Categories
        labels={stats.map((s) => s.label)}
        frame={frame}
        metrics={metrics}
      />
    </g>
  );
}
