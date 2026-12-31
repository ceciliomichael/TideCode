import type { ExtendedChart } from "./chartModels";
import type { DiagramTextMetrics } from "../../diagram/types";
import { CartesianCharts } from "./CartesianCharts";
import { RadialCharts } from "./RadialCharts";
import { DistributionCharts } from "./DistributionCharts";
import { HierarchicalCharts } from "./HierarchicalCharts";
import { wrapText } from "../../diagram/layout/textMetrics";
export function extendedChartDimensions(
  model: ExtendedChart,
  metrics: DiagramTextMetrics,
) {
  let width = 560,
    height = 350,
    legend = 0,
    categories: readonly string[] = [];
  switch (model.kind) {
    case "area":
    case "radar":
    case "scatter":
    case "bubble":
      legend = model.data.series.length * (metrics.lineHeight + 8);
      break;
    case "donut":
      return {
        width: Math.max(
          760,
          ...model.data.map((i) => metrics.width(i.label) + 440),
        ),
        height: Math.max(
          300,
          model.data.reduce(
            (sum, item) =>
              sum +
              Math.max(1, wrapText(item.label, metrics, 420).length) *
                (metrics.lineHeight + 8),
            38,
          ),
        ),
      };
    case "heatmap":
      return {
        width: Math.max(520, 180 + model.data.columns.length * 90),
        height: 100 + model.data.rows.length * 34,
      };
    case "funnel":
      return { width: 560, height: 32 + model.data.length * 45 };
    case "gauge":
      return { width: 360, height: 235 };
    case "treemap":
      return { width: 600, height: 360 };
  }
  if (model.kind === "radar") return { width: 620, height: 410 + legend };
  if (model.kind === "area") categories = model.data.labels;
  if (model.kind === "waterfall" || model.kind === "boxplot")
    categories = model.data.map((i) => i.label);
  width = Math.max(width, 100 + categories.length * 100);
  const labelHeight =
    Math.max(
      1,
      ...categories.map((label) => wrapText(label, metrics, 92).length),
    ) * metrics.lineHeight;
  const frame = { x: 76, y: 32 + legend, width: width - 104, height: 240 };
  height = frame.y + frame.height + labelHeight + 34;
  return { width, height, frame };
}
export function ExtendedChartCanvas({
  model,
  metrics,
}: {
  model: ExtendedChart;
  metrics: DiagramTextMetrics;
}) {
  const { width, height, frame } = extendedChartDimensions(model, metrics);
  switch (model.kind) {
    case "area":
    case "scatter":
    case "bubble":
    case "waterfall":
      return <CartesianCharts model={model} frame={frame!} metrics={metrics} />;
    case "donut":
    case "radar":
    case "gauge":
      return (
        <RadialCharts
          model={model}
          width={width}
          height={height}
          metrics={metrics}
        />
      );
    case "histogram":
    case "boxplot":
      return (
        <DistributionCharts model={model} frame={frame!} metrics={metrics} />
      );
    case "heatmap":
    case "funnel":
    case "treemap":
      return (
        <HierarchicalCharts
          model={model}
          width={width}
          height={height}
          metrics={metrics}
        />
      );
  }
}
