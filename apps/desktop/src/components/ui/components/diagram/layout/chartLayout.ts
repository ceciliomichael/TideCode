import type { DiagramChartData, DiagramTextMetrics } from "../types";
import { wrapText } from "./textMetrics";
function niceStep(value: number) {
  const power = 10 ** Math.floor(Math.log10(value || 1));
  const factor = [1, 2, 2.5, 5, 10].find((n) => n * power >= value) ?? 10;
  return factor * power;
}
export function chartTickLabel(value: number) {
  return String(Number(value.toPrecision(8)));
}
export function layoutChart(
  chart: DiagramChartData,
  metrics: DiagramTextMetrics,
) {
  const values = chart.series.flatMap((series) => [...series.values]);
  const rawMin = chart.min ?? Math.min(0, ...values);
  const rawMax = chart.max ?? Math.max(0, ...values);
  const step = niceStep((rawMax - rawMin || 1) / 4);
  const min = chart.min ?? Math.floor(rawMin / step) * step;
  const max =
    chart.max ?? Math.max(min + step, Math.ceil(rawMax / step) * step);
  const span = max - min || 1;
  const ticks = [min];
  for (let i = 1; i <= 12; i++) {
    const v = (Math.floor(min / step) + i) * step;
    if (v >= max - step * 1e-7) break;
    if (v > min + step * 0.25 && max - v > step * 0.25) ticks.push(v);
  }
  ticks.push(max);
  const axisWidth = Math.max(
    48,
    ...ticks.map((value) => metrics.width(chartTickLabel(value)) + 16),
  );
  const labelWidth = Math.max(
    72,
    ...chart.labels.map((label) => Math.min(160, metrics.width(label) + 20)),
  );
  const width = Math.max(
    480,
    chart.labels.length * labelWidth + axisWidth + 40,
  );
  let legendX = 24,
    legendY = 22;
  const legend = chart.series.map((series) => {
    const lines = wrapText(series.name, metrics, width - 80);
    const itemWidth =
      Math.max(...lines.map((line) => metrics.width(line))) + 42;
    if (legendX + itemWidth > width - 20 && legendX > 24) {
      legendX = 24;
      legendY += metrics.lineHeight + 12;
    }
    const item = { x: legendX, y: legendY, lines };
    legendX += itemWidth;
    return item;
  });
  const plot = {
    x: axisWidth,
    y: legendY + metrics.lineHeight + (chart.yAxisTitle ? 36 : 18),
    width: width - axisWidth - 24,
    height: 240,
  };
  const x = (index: number) =>
    plot.x + ((index + 0.5) * plot.width) / chart.labels.length;
  const y = (value: number) =>
    plot.y + plot.height - ((value - min) / span) * plot.height;
  const xLabels = chart.labels.map((label) =>
    wrapText(label, metrics, plot.width / chart.labels.length - 14),
  );
  const height =
    plot.y +
    plot.height +
    Math.max(...xLabels.map((lines) => lines.length)) * metrics.lineHeight +
    28;
  return {
    width,
    height,
    plot,
    x,
    y,
    ticks,
    zero: y(Math.max(min, Math.min(max, 0))),
    legend,
    xLabels,
  };
}
export function pieSlice(
  cx: number,
  cy: number,
  r: number,
  start: number,
  end: number,
) {
  const point = (angle: number) => [
    cx + Math.cos(angle) * r,
    cy + Math.sin(angle) * r,
  ];
  if (end - start >= Math.PI * 2 - 1e-8)
    return `M${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}Z`;
  const [x, y] = point(start),
    [x2, y2] = point(end);
  return `M${cx} ${cy}L${x} ${y}A${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2} ${y2}Z`;
}
