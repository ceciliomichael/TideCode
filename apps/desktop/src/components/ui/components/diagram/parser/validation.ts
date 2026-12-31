import type { DiagramData, DiagramStyle, Direction } from "../types";
import { validateDataFlowDiagram } from "./dataFlowDiagram";
import { safeChartColor } from "../../charts/internal/chartColors";
import {
  isExtendedKind,
  validateExtendedChart,
} from "../../charts/internal/chartModels";

export function syntaxError(line: number, message: string): never {
  throw new Error("Line " + line + ": " + message);
}
export function directionOf(value: string): Direction {
  if (value === "TD") return "TB";
  if (value === "TB" || value === "BT" || value === "LR" || value === "RL")
    return value;
  throw new Error("Unknown direction: " + value);
}
export interface SourceLine {
  text: string;
  number: number;
  indent: number;
}
export function sourceLines(source: string): SourceLine[] {
  if (source.length > 20000)
    throw new Error("Diagram source exceeds 20,000 characters.");
  const lines: SourceLine[] = [];
  source
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const text = raw.trim();
      if (!text) return;
      if (/^(?:%%\s*\{|---$|click\s|callback\s|link\s|@import)/i.test(text)) {
        syntaxError(
          index + 1,
          "Executable interactions and configuration directives are not supported.",
        );
      }
      if (text.startsWith("%%")) return;
      lines.push({
        text,
        number: index + 1,
        indent: raw.match(/^\s*/)?.[0].length ?? 0,
      });
    });
  return lines;
}
export function cleanLabel(text: string) {
  return text
    .trim()
    .replace(/^"|"$/g, "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/\\n/g, "\n");
}
export function safeColor(value: string) {
  return (
    /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|[a-z]{1,20})$/i.test(value) &&
    !/^(?:inherit|initial|unset|revert|transparent|currentcolor)$/i.test(value)
  );
}
export function parseStyle(input: string, line: number): DiagramStyle {
  const result: DiagramStyle = {};
  for (const part of input.replace(/;$/, "").split(",")) {
    const [key, ...rest] = part.trim().split(":");
    const value = rest.join(":").trim();
    const colorKeys = {
      fill: "fill",
      stroke: "stroke",
      color: "color",
      "header-fill": "headerFill",
      "header-color": "headerColor",
      "member-color": "memberColor",
      divider: "divider",
      "key-fill": "keyFill",
      "key-color": "keyColor",
      lifeline: "lifeline",
      "label-fill": "labelFill",
    } as const;
    if (Object.hasOwn(colorKeys, key)) {
      if (!safeColor(value))
        syntaxError(line, "Only literal CSS colors are supported.");
      result[colorKeys[key as keyof typeof colorKeys]] = value;
    } else if (key === "stroke-width") {
      const width = Number(value.replace(/px$/, ""));
      if (!Number.isFinite(width) || width < 0 || width > 8)
        syntaxError(line, "Stroke width must be between 0 and 8.");
      result.strokeWidth = width;
    } else if (
      key === "stroke-dasharray" &&
      /^\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?)*$/.test(value) &&
      value.split(/\s+/).some((part) => Number(part) > 0)
    ) {
      result.dash = value;
    } else syntaxError(line, "Unsupported style: " + key);
  }
  return result;
}
export function validateData(data: DiagramData): DiagramData {
  if (!Array.isArray(data.nodes) || !Array.isArray(data.edges))
    throw new Error("Diagram requires nodes and edges.");
  if (data.direction && !["TB", "BT", "LR", "RL"].includes(data.direction))
    throw new Error("Invalid diagram direction.");
  if (
    data.actorGeneralization !== undefined &&
    (data.kind !== "usecase" ||
      !["shared", "separate"].includes(data.actorGeneralization))
  )
    throw new Error("Invalid actor generalization style.");
  if (data.kind === "activity" && data.direction && data.direction !== "TB")
    throw new Error("Activity diagrams use top-to-bottom flow.");
  if (
    data.kind &&
    !isExtendedKind(data.kind) &&
    ![
      "flowchart",
      "dfd",
      "class",
      "state",
      "activity",
      "deployment",
      "usecase",
      "sequence",
      "er",
      "mindmap",
      "gantt",
      "pie",
      "xy",
    ].includes(data.kind)
  )
    throw new Error("Unsupported diagram type.");
  if (isExtendedKind(data.kind)) {
    if (data.extendedChart?.kind !== data.kind)
      throw new Error("Chart requires matching data.");
    validateExtendedChart(data.extendedChart);
  } else if (data.extendedChart)
    throw new Error("Unexpected extended chart data.");
  if (
    data.nodes.length > 100 ||
    data.edges.length > 200 ||
    (data.groups?.length ?? 0) > 30
  )
    throw new Error(
      "Diagram exceeds the 100-node, 200-edge or 30-group limit.",
    );
  const ids = new Set<string>();
  const groups = new Map((data.groups ?? []).map((group) => [group.id, group]));
  const nodeTypes = new Set([
    "dfd-external",
    "dfd-process",
    "dfd-store",
    "process",
    "decision",
    "terminal",
    "database",
    "circle",
    "input",
    "subprocess",
    "asymmetric",
    "usecase",
    "actor",
    "class",
    "entity",
    "state",
    "action",
    "merge",
    "object",
    "note",
    "artifact",
    "fork",
    "join",
    "start",
    "end",
  ]);
  let textLength = 0;
  for (const item of [...data.nodes, ...(data.groups ?? [])]) {
    if (typeof item.id !== "string" || !item.id || ids.has(item.id))
      throw new Error("Duplicate or empty node/group ID: " + item.id);
    ids.add(item.id);
    if (typeof item.label !== "string" || item.label.length > 1000)
      throw new Error("Labels must be strings of at most 1,000 characters.");
    textLength += item.label.length;
    if (item.group && !groups.has(item.group))
      throw new Error("Unknown group: " + item.group);
    if ("type" in item && !nodeTypes.has(item.type))
      throw new Error("Unsupported node type: " + item.type);
    if (
      "direction" in item &&
      item.direction &&
      !["TB", "BT", "LR", "RL"].includes(item.direction)
    )
      throw new Error("Invalid group direction.");
    if ("type" in item) {
      if (
        item.actorKind !== undefined &&
        (item.type !== "actor" || !["human", "system"].includes(item.actorKind))
      ) {
        throw new Error("Actor kind must be human or system on an actor node.");
      }
      const members = [
        ...(item.attributes ?? []),
        ...(item.methods ?? []),
        ...(item.stereotype ? [item.stereotype] : []),
      ];
      if (
        members.length > 100 ||
        members.some(
          (value) => typeof value !== "string" || value.length > 1000,
        )
      )
        throw new Error("Invalid class or entity members.");
      textLength += members.reduce((sum, value) => sum + value.length, 0);
    }
    if ("style" in item && item.style) validateStyle(item.style);
  }
  for (const group of groups.values()) {
    if (
      group.kind &&
      !["partition", "device", "node", "environment"].includes(group.kind)
    )
      throw new Error("Unsupported group kind: " + group.kind);
    if (data.kind === "activity" && group.group)
      throw new Error("Activity swimlanes cannot be nested.");
    const seen = new Set([group.id]);
    let parent = group.group;
    while (parent) {
      if (seen.has(parent)) throw new Error("Circular group hierarchy.");
      seen.add(parent);
      parent = groups.get(parent)?.group;
      if (seen.size > 8)
        throw new Error("Groups may be nested at most eight levels.");
    }
  }
  for (const edge of data.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to))
      throw new Error("Unknown edge endpoint: " + edge.from + " -> " + edge.to);
    if (
      data.kind === "activity" &&
      (groups.has(edge.from) || groups.has(edge.to))
    )
      throw new Error(
        "Activity flows must connect activity nodes, not swimlanes.",
      );
    if (edge.style) validateStyle(edge.style);
    for (const marker of [edge.start, edge.end])
      if (
        marker &&
        ![
          "arrow",
          "open",
          "triangle",
          "diamond",
          "filled-diamond",
          "crow",
          "one",
          "optional",
          "many",
          "zero-many",
          "zero-one",
          "one-many",
        ].includes(marker)
      )
        throw new Error("Unsupported relationship marker.");
    for (const label of [edge.label, edge.startLabel, edge.endLabel]) {
      if (
        label !== undefined &&
        (typeof label !== "string" || label.length > 1000)
      )
        throw new Error("Invalid edge label.");
      textLength += label?.length ?? 0;
    }
    if (textLength > 20000)
      throw new Error("Diagram exceeds 20,000 label characters.");
  }
  if ((data.tasks?.length ?? 0) > 100)
    throw new Error("Timeline exceeds 100 tasks.");
  for (const task of data.tasks ?? []) {
    if (task.color !== undefined && !safeChartColor(task.color))
      throw new Error("Invalid task color.");
    if (
      !Number.isFinite(task.start) ||
      !Number.isFinite(task.end) ||
      task.end < task.start ||
      Math.abs(task.start) > 8e15 ||
      Math.abs(task.end) > 8e15
    )
      throw new Error("Invalid task dates.");
  }
  for (const color of [
    ...Object.values(data.taskColors?.sections ?? {}),
    ...Object.values(data.taskColors?.statuses ?? {}),
  ]) {
    if (!safeChartColor(color)) throw new Error("Invalid timeline color.");
  }
  if (data.kind === "gantt" && !data.tasks?.length)
    throw new Error("Timeline requires tasks.");
  if ((data.kind === "pie" || data.kind === "xy") && !data.chart)
    throw new Error("Chart requires data.");
  if (data.chart) {
    if (
      data.kind === "pie" &&
      (data.chart.series.length !== 1 || data.chart.series[0]?.type !== "pie")
    )
      throw new Error("Pie chart requires one pie series.");
    if (
      data.kind === "xy" &&
      data.chart.series.some(
        (series) => series.type !== "bar" && series.type !== "line",
      )
    )
      throw new Error("XY chart requires bar or line series.");
    if (
      data.chart.palette &&
      (!data.chart.palette.length ||
        data.chart.palette.length > 100 ||
        data.chart.palette.some((color) => !safeChartColor(color)))
    )
      throw new Error("Invalid chart palette.");
    if (!data.chart.labels.length || !data.chart.series.length)
      throw new Error("Chart requires labels and values.");
    if (data.chart.labels.length > 100 || data.chart.series.length > 12)
      throw new Error("Chart exceeds its data limit.");
    for (const series of data.chart.series) {
      if (series.color !== undefined && !safeChartColor(series.color))
        throw new Error("Invalid series color.");
      if (
        series.colors &&
        (series.colors.length !== data.chart.labels.length ||
          series.colors.some(
            (color) => color !== undefined && !safeChartColor(color),
          ))
      )
        throw new Error("Invalid slice colors.");
      if (
        series.values.length !== data.chart.labels.length ||
        series.values.some((value) => !Number.isFinite(value))
      )
        throw new Error("Chart values must match the labels and be finite.");
      if (
        data.kind === "pie" &&
        (series.values.some((value) => value < 0) ||
          !Number.isFinite(
            series.values.reduce((sum, value) => sum + value, 0),
          ) ||
          series.values.reduce((sum, value) => sum + value, 0) <= 0)
      )
        throw new Error(
          "Pie chart requires nonnegative values and a positive total.",
        );
    }
  }
  if (data.kind === "dfd") validateDataFlowDiagram(data);
  else if (
    data.level !== undefined ||
    data.nodes.some(
      (node) => node.type.startsWith("dfd-") || node.number !== undefined,
    )
  )
    throw new Error("DFD nodes and levels require a data flow diagram.");
  return data;
}
function validateStyle(style: DiagramStyle) {
  for (const value of [
    style.fill,
    style.stroke,
    style.color,
    style.headerFill,
    style.headerColor,
    style.memberColor,
    style.divider,
    style.keyFill,
    style.keyColor,
    style.lifeline,
    style.labelFill,
  ])
    if (value !== undefined && !safeColor(value))
      throw new Error("Only literal CSS colors are supported.");
  if (
    style.strokeWidth !== undefined &&
    (!Number.isFinite(style.strokeWidth) ||
      style.strokeWidth < 0 ||
      style.strokeWidth > 8)
  )
    throw new Error("Invalid stroke width.");
  if (
    style.dash !== undefined &&
    (!/^\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?)*$/.test(style.dash) ||
      !style.dash.split(/\s+/).some((part) => Number(part) > 0))
  )
    throw new Error("Invalid dash pattern.");
}
