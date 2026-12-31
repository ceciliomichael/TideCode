import { safeChartColor } from "./chartColors";

export interface ChartItem {
  label: string;
  value: number;
  color?: string;
}
export interface ChartSeries {
  name: string;
  values: readonly number[];
  color?: string;
}
export interface PointSeries {
  name: string;
  points: readonly { x: number; y: number; size?: number; label?: string }[];
  color?: string;
}
export interface TreeItem {
  label: string;
  value?: number;
  children?: readonly TreeItem[];
  color?: string;
}
export interface ExtendedChartDataMap {
  area: { labels: readonly string[]; series: readonly ChartSeries[] };
  donut: readonly ChartItem[];
  scatter: { series: readonly PointSeries[] };
  radar: {
    labels: readonly string[];
    series: readonly ChartSeries[];
    max?: number;
  };
  histogram: { values: readonly number[]; bins?: number; color?: string };
  heatmap: {
    rows: readonly string[];
    columns: readonly string[];
    values: readonly (readonly number[])[];
    color?: string;
  };
  boxplot: readonly {
    label: string;
    values: readonly number[];
    color?: string;
  }[];
  funnel: readonly ChartItem[];
  waterfall: readonly ChartItem[];
  treemap: readonly TreeItem[];
  bubble: { series: readonly PointSeries[] };
  gauge: {
    value: number;
    min?: number;
    max?: number;
    label?: string;
    color?: string;
  };
}
export const extendedKinds = [
  "area",
  "donut",
  "scatter",
  "radar",
  "histogram",
  "heatmap",
  "boxplot",
  "funnel",
  "waterfall",
  "treemap",
  "bubble",
  "gauge",
] as const;
export type ExtendedChartKind = (typeof extendedKinds)[number];
export type ExtendedChart = {
  [K in ExtendedChartKind]: {
    kind: K;
    data: ExtendedChartDataMap[K];
    palette?: readonly string[];
  };
}[ExtendedChartKind];
export function isExtendedKind(
  value: string | undefined,
): value is ExtendedChartKind {
  return extendedKinds.some((kind) => kind === value);
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function list(value: unknown, max = 100): asserts value is unknown[] {
  check(
    Array.isArray(value) && value.length > 0 && value.length <= max,
    "Expected 1 to " + max + " items.",
  );
}
function record(value: unknown): asserts value is Record<string, unknown> {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected a chart object.",
  );
}
function number(value: unknown): asserts value is number {
  check(
    typeof value === "number" &&
      Number.isFinite(value) &&
      Math.abs(value) <= 1e100 &&
      (value === 0 || Math.abs(value) >= 1e-100),
    "Expected a finite numeric value within the supported range.",
  );
}
function text(value: unknown): asserts value is string {
  check(
    typeof value === "string" && value.trim().length && value.length <= 200,
    "Expected a nonempty label (up to 200 characters).",
  );
}
function color(value: unknown) {
  check(
    value === undefined || safeChartColor(value),
    "Expected an opaque hexadecimal color.",
  );
}
function numbers(value: unknown, max = 1000): asserts value is number[] {
  list(value, max);
  value.forEach(number);
}
function labels(value: unknown): asserts value is string[] {
  list(value);
  value.forEach(text);
}
export function treeValue(node: TreeItem): number {
  return node.children
    ? node.children.reduce((sum, child) => sum + treeValue(child), 0)
    : node.value!;
}
export function validateExtendedChart(model: ExtendedChart) {
  if (model.palette !== undefined) {
    list(model.palette, 100);
    model.palette.forEach(color);
    check(model.palette.every(safeChartColor), "Invalid palette.");
  }
  switch (model.kind) {
    case "area":
    case "radar": {
      const d = model.data;
      record(d);
      labels(d.labels);
      list(d.series, 12);
      if (model.kind === "radar") {
        check(
          d.labels.length >= 3 && d.labels.length <= 16,
          "Radar requires 3 to 16 axes.",
        );
        if (model.data.max !== undefined) {
          number(model.data.max);
          check(model.data.max > 0, "Radar maximum must be positive.");
        }
      }
      for (const s of d.series) {
        record(s);
        text(s.name);
        color(s.color);
        numbers(s.values, 100);
        check(
          s.values.length === d.labels.length,
          "Series must match the labels.",
        );
        if (model.kind === "radar")
          check(
            s.values.every(
              (v) =>
                v >= 0 && (model.data.max === undefined || v <= model.data.max),
            ),
            "Radar values must be within the nonnegative scale.",
          );
      }
      break;
    }
    case "scatter":
    case "bubble": {
      const d = model.data;
      record(d);
      list(d.series, 12);
      for (const s of d.series) {
        record(s);
        text(s.name);
        color(s.color);
        list(s.points, 300);
        for (const p of s.points) {
          record(p);
          number(p.x);
          number(p.y);
          if (p.label !== undefined) text(p.label);
          if (model.kind === "bubble") {
            number(p.size);
            check(p.size > 0, "Bubble size must be positive.");
          }
        }
      }
      break;
    }
    case "histogram":
      record(model.data);
      numbers(model.data.values);
      color(model.data.color);
      if (model.data.bins !== undefined)
        check(
          Number.isInteger(model.data.bins) &&
            model.data.bins >= 1 &&
            model.data.bins <= 50,
          "Bins must be an integer from 1 to 50.",
        );
      break;
    case "heatmap": {
      const d = model.data;
      record(d);
      labels(d.rows);
      labels(d.columns);
      list(d.values, 100);
      color(d.color);
      check(
        d.values.length === d.rows.length &&
          d.rows.length * d.columns.length <= 2500,
        "Heatmap dimensions do not match or exceed 2,500 cells.",
      );
      for (const row of d.values) {
        numbers(row, 100);
        check(row.length === d.columns.length, "Heatmap columns do not match.");
      }
      break;
    }
    case "boxplot":
      list(model.data, 50);
      for (const item of model.data) {
        record(item);
        text(item.label);
        numbers(item.values);
        color(item.color);
      }
      break;
    case "donut":
    case "funnel":
    case "waterfall": {
      list(model.data);
      for (const item of model.data) {
        record(item);
        text(item.label);
        number(item.value);
        color(item.color);
        if (model.kind !== "waterfall")
          check(item.value >= 0, "Values must be nonnegative.");
      }
      if (model.kind !== "waterfall")
        check(
          model.data.some((i) => i.value > 0),
          "At least one value must be positive.",
        );
      break;
    }
    case "treemap": {
      let count = 0;
      const visit = (items: readonly TreeItem[], depth: number) => {
        list(items);
        check(depth <= 6, "Treemap depth exceeds six.");
        for (const item of items) {
          record(item);
          text(item.label);
          color(item.color);
          check(++count <= 200, "Treemap exceeds 200 items.");
          if (item.children !== undefined) {
            check(
              item.value === undefined,
              "Tree groups derive their value from children.",
            );
            visit(item.children, depth + 1);
          } else {
            number(item.value);
            check(item.value > 0, "Treemap leaf values must be positive.");
          }
        }
      };
      visit(model.data, 1);
      break;
    }
    case "gauge": {
      const d = model.data;
      record(d);
      number(d.value);
      color(d.color);
      const min = d.min ?? 0,
        max = d.max ?? 100;
      number(min);
      number(max);
      check(
        max > min && d.value >= min && d.value <= max,
        "Gauge value must be inside its increasing range.",
      );
      if (d.label !== undefined) text(d.label);
      break;
    }
    default:
      throw new Error("Unsupported chart type.");
  }
  return model;
}
