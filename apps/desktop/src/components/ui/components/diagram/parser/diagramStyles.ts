import type { DiagramData, DiagramStyle } from "../types";
import { parseStyle, syntaxError, type SourceLine } from "./validation";

type Target = "node" | "group" | "edge";
type Rule = {
  target: Target;
  selector: string;
  line: number;
  mode: "default" | "class" | "override";
  style?: DiagramStyle;
  name?: string;
};

const targetPattern = "(node|group|edge)";
const selectorPattern = '("[^"]+"|[\\w$:-]+)';
const defaultPattern = new RegExp(
  "^styleDefault\\s+" + targetPattern + "\\s+" + selectorPattern + "\\s+(.+)$",
);
const applyPattern = new RegExp(
  "^applyStyle\\s+" +
    targetPattern +
    "\\s+" +
    selectorPattern +
    "\\s+([\\w-]+);?$",
);
const overridePattern = new RegExp(
  "^style\\s+" + targetPattern + "\\s+" + selectorPattern + "\\s+(.+)$",
);

/** Extract explicit shared directives before each notation parses its own grammar. */
export function extractDiagramStyles(lines: SourceLine[]) {
  const content: SourceLine[] = [];
  const definitions = new Map<string, DiagramStyle>();
  const rules: Rule[] = [];
  for (const line of lines) {
    const { text, number } = line;
    let match = /^styleDef\s+([\w-]+)\s+(.+)$/.exec(text);
    if (match) {
      if (definitions.has(match[1]))
        syntaxError(number, "Duplicate style: " + match[1]);
      definitions.set(match[1], parseStyle(match[2], number));
      continue;
    }
    match = defaultPattern.exec(text);
    if (match) {
      rules.push({
        target: match[1] as Target,
        selector: match[2],
        line: number,
        mode: "default",
        style: parseStyle(match[3], number),
      });
      continue;
    }
    match = applyPattern.exec(text);
    if (match) {
      rules.push({
        target: match[1] as Target,
        selector: match[2],
        line: number,
        mode: "class",
        name: match[3],
      });
      continue;
    }
    match = overridePattern.exec(text);
    if (match) {
      rules.push({
        target: match[1] as Target,
        selector: match[2],
        line: number,
        mode: "override",
        style: parseStyle(match[3], number),
      });
      continue;
    }
    if (/^(?:styleDef|styleDefault|applyStyle)\s/.test(text)) {
      syntaxError(number, "Invalid diagram style directive.");
    }
    content.push(line);
  }
  return { content, definitions, rules };
}

type Item = {
  style?: DiagramStyle;
  id?: string;
  label?: string;
  type?: string;
  kind?: string;
  dashed?: boolean;
};
export function applyDiagramStyles(
  data: DiagramData,
  styling: ReturnType<typeof extractDiagramStyles>,
): DiagramData {
  if (!styling.rules.length && !styling.definitions.size) return data;
  if (data.chart || data.extendedChart || data.kind === "gantt") {
    throw new Error(
      "Use chart palettes, series, slice or task colors for charts.",
    );
  }
  const nodes = data.nodes.map((node) => ({ ...node }));
  const groups = data.groups?.map((group) => ({ ...group }));
  const edges = data.edges.map((edge) => ({ ...edge }));
  const targets: Record<Target, Item[]> = {
    node: nodes,
    group: groups ?? [],
    edge: edges,
  };
  const authored = new Map<Item, DiagramStyle | undefined>();
  for (const items of Object.values(targets)) {
    for (const item of items) {
      authored.set(item, item.style);
      item.style = undefined;
    }
  }
  const nodeTypes = new Set([
    "dfd-external",
    "dfd-process",
    "dfd-store",
    "all",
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
  const groupTypes = new Set([
    "all",
    "group",
    "partition",
    "device",
    "node",
    "environment",
  ]);
  const edgeTypes = new Set(["all", "solid", "dashed"]);
  const allowedDefaults = {
    node: nodeTypes,
    group: groupTypes,
    edge: edgeTypes,
  };
  // Defaults do not overwrite authored legacy styles; named styles and direct
  // overrides are resolved in declaration order within each precedence level.
  for (const mode of ["default", "class", "override"] as const) {
    if (mode === "class") {
      for (const [item, style] of authored) {
        if (style) item.style = { ...item.style, ...style };
      }
    }
    const rules = styling.rules.filter((rule) => rule.mode === mode);
    if (mode === "default")
      rules.sort(
        (a, b) => Number(b.selector === "all") - Number(a.selector === "all"),
      );
    for (const rule of rules) {
      const items = targets[rule.target];
      const style = rule.style ?? styling.definitions.get(rule.name ?? "");
      if (!style) syntaxError(rule.line, "Unknown style: " + rule.name);
      let matches: Item[];
      if (mode === "default") {
        if (!allowedDefaults[rule.target].has(rule.selector))
          syntaxError(
            rule.line,
            "Unknown default style type: " + rule.selector,
          );
        matches = items.filter(
          (item) =>
            rule.selector === "all" ||
            rule.selector ===
              (rule.target === "edge"
                ? item.dashed
                  ? "dashed"
                  : "solid"
                : (item.type ?? item.kind ?? "group")),
        );
      } else if (rule.target === "edge") {
        const index = /^\d+$/.test(rule.selector) ? Number(rule.selector) : -1;
        matches = items[index] ? [items[index]] : [];
      } else if (rule.selector.startsWith('"')) {
        matches = items.filter(
          (item) => item.label === rule.selector.slice(1, -1),
        );
      } else {
        matches = items.filter((item) => item.id === rule.selector);
      }
      if (mode !== "default" && matches.length !== 1)
        syntaxError(
          rule.line,
          "Unknown or ambiguous " + rule.target + ": " + rule.selector,
        );
      for (const item of matches) {
        // UML connector line patterns encode semantics. Custom dash patterns
        // are allowed only on already-dashed UML edges, or non-UML diagrams.
        if (
          rule.target === "edge" &&
          style.dash &&
          !item.dashed &&
          data.kind !== "flowchart" &&
          data.kind !== "mindmap"
        )
          syntaxError(
            rule.line,
            "A solid UML relationship cannot be made dashed by a style.",
          );
        item.style = { ...item.style, ...style };
      }
    }
  }
  return { ...data, nodes, edges, ...(groups ? { groups } : {}) };
}
