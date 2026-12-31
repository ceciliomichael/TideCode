import type { DiagramData, DiagramChartData } from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";
import { safeChartColor as safeColor } from "../../charts/internal/chartColors";
import {
  validateExtendedChart,
  type ExtendedChart,
  type ExtendedChartKind,
} from "../../charts/internal/chartModels";

export function parseExtendedChart(
  lines: SourceLine[],
  kind: ExtendedChartKind,
): DiagramData {
  let body: { data?: unknown; title?: unknown; palette?: unknown };
  try {
    body = JSON.parse(lines.map((line) => line.text).join("\n"));
  } catch {
    throw new Error("Expected a JSON chart object after " + kind + "Chart.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error("Expected a chart object.");
  if (
    body.title !== undefined &&
    (typeof body.title !== "string" || body.title.length > 200)
  )
    throw new Error("Invalid chart title.");
  const extendedChart = validateExtendedChart({
    kind,
    data: body.data,
    palette: body.palette,
  } as ExtendedChart);
  return {
    kind,
    title: body.title as string | undefined,
    nodes: [],
    edges: [],
    extendedChart,
  };
}

export function parseChart(
  lines: SourceLine[],
  kind: "pie" | "xy",
): DiagramData {
  let title: string | undefined;
  let labels: string[] = [];
  const values: number[] = [];
  const colors: (string | undefined)[] = [];
  let palette: string[] | undefined;
  const series: DiagramChartData["series"][number][] = [];
  let min: number | undefined;
  let max: number | undefined;
  let yAxisTitle: string | undefined;
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if ((match = /^title\s+(.+)$/.exec(text))) title = cleanLabel(match[1]);
    else if ((match = /^palette\s+\[(.+)\]$/.exec(text))) {
      palette = match[1].split(",").map((color) => color.trim());
      if (palette.some((color) => !safeColor(color)))
        syntaxError(number, "Invalid chart palette.");
    } else if (
      kind === "pie" &&
      (match =
        /^"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)(?:\s+color\s*:\s*(\S+))?$/.exec(text))
    ) {
      labels.push(match[1]);
      values.push(Number(match[2]));
      if (match[3] && !safeColor(match[3]))
        syntaxError(number, "Invalid slice color.");
      colors.push(match[3]);
    } else if (kind === "xy" && (match = /^x-axis\s+\[(.+)\]$/.exec(text))) {
      labels = match[1].split(",").map(cleanLabel);
    } else if (
      kind === "xy" &&
      (match =
        /^y-axis(?:\s+"([^"]+)")?\s+(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)$/.exec(
          text,
        ))
    ) {
      yAxisTitle = match[1];
      min = Number(match[2]);
      max = Number(match[3]);
      if (max <= min) syntaxError(number, "Invalid axis range.");
    } else if (
      kind === "xy" &&
      (match =
        /^(bar|line)(?:\s+"([^"]+)")?\s+\[(.+)\](?:\s+color\s*:\s*(\S+))?$/.exec(
          text,
        ))
    ) {
      const data = match[3].split(",").map((part) => {
        if (!/^-?\d+(?:\.\d+)?$/.test(part.trim()))
          syntaxError(number, "Expected numeric chart values.");
        return Number(part);
      });
      series.push({
        name: match[2] ?? match[1] + " " + (series.length + 1),
        type: match[1] === "bar" ? "bar" : "line",
        values: data,
        color: match[4],
      });
      if (match[4] && !safeColor(match[4]))
        syntaxError(number, "Invalid series color.");
    } else syntaxError(number, "Unsupported chart statement: " + text);
  }
  if (kind === "pie") {
    if (values.reduce((a, b) => a + b, 0) <= 0)
      throw new Error("Pie chart requires positive total.");
    series.push({ name: "Values", type: "pie", values, colors });
  }
  if (!labels.length || !series.length)
    throw new Error("Chart requires labels and values.");
  return {
    kind,
    title,
    nodes: [],
    edges: [],
    chart: { labels, series, min, max, yAxisTitle, palette },
  };
}
