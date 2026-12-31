import type { DiagramGroupData, DiagramTextMetrics } from "../types";

export function createTextMetrics(
  fontFamily = "system-ui, sans-serif",
  fontSize = 13,
  useCanvas = true,
): DiagramTextMetrics {
  let context: CanvasRenderingContext2D | null = null;
  if (
    useCanvas &&
    typeof document !== "undefined" &&
    typeof CanvasRenderingContext2D !== "undefined"
  ) {
    context = document.createElement("canvas").getContext("2d");
  }
  const cache = new Map<string, { width: number; baseline: number }>();
  function measure(text: string, weight = 400) {
    const key = weight + ":" + text;
    const previous = cache.get(key);
    if (previous) return previous;
    let width = Array.from(text).length * fontSize * 0.65;
    let baseline = fontSize * 0.3;
    if (context) {
      context.font = weight + " " + fontSize + "px " + fontFamily;
      const measured = context.measureText(text);
      width = Math.max(
        measured.width,
        measured.actualBoundingBoxLeft + measured.actualBoundingBoxRight,
      );
      const ink =
        measured.actualBoundingBoxAscent - measured.actualBoundingBoxDescent;
      if (Number.isFinite(ink)) baseline = ink / 2;
    }
    const result = { width, baseline };
    cache.set(key, result);
    return result;
  }
  return {
    width: (text, weight) => measure(text, weight).width,
    baseline: (text, weight) => measure(text, weight).baseline,
    fontSize,
    lineHeight: Math.ceil(fontSize * 1.5),
  };
}

export function wrapText(
  text: string,
  metrics: DiagramTextMetrics,
  width = 240,
  weight = 400,
): string[] {
  const result: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (line && metrics.width(next, weight) > width) {
        result.push(line);
        line = "";
      }
      if (metrics.width(word, weight) > width) {
        if (line) {
          result.push(line);
          line = "";
        }
        for (const character of word) {
          if (line && metrics.width(line + character, weight) > width) {
            result.push(line);
            line = "";
          }
          line += character;
        }
      } else line = line ? line + " " + word : word;
    }
    result.push(line);
  }
  return result;
}

export function nodeTextLines(
  node: import("../types").DiagramNodeData,
  metrics: DiagramTextMetrics,
) {
  return {
    title: [
      ...(node.type === "artifact" ? ["«artifact»"] : []),
      ...wrapText(node.label, metrics, 240, 600),
    ],
    stereotype: node.stereotype
      ? wrapText("«" + node.stereotype + "»", metrics)
      : [],
    attributes: (node.attributes ?? []).flatMap((value) =>
      wrapText(value, metrics, 300),
    ),
    methods: (node.methods ?? []).flatMap((value) =>
      wrapText(value, metrics, 300),
    ),
  };
}
export function sizeNode(
  node: import("../types").DiagramNodeData,
  metrics: DiagramTextMetrics,
) {
  const lines = nodeTextLines(node, metrics);
  const labelWidth = Math.max(
    0,
    ...lines.title.map((line) => metrics.width(line, 600)),
  );
  const labelHeight = lines.title.length * metrics.lineHeight;
  const width = Math.max(108, Math.ceil(labelWidth + 32));
  const height = Math.max(42, labelHeight + 20);
  switch (node.type) {
    case "dfd-process":
      return {
        width: Math.max(124, width, metrics.width(node.number ?? "", 600) + 24),
        height: height + metrics.lineHeight + 8,
      };
    case "dfd-store":
      return { width: width + dataStoreIdentifierWidth(node, metrics), height };
    case "entity": {
      const table = entityMetrics(node, metrics);
      return { width: Math.max(140, width, table.width), height: table.height };
    }

    case "class": {
      const rows = [...lines.stereotype, ...lines.attributes, ...lines.methods];
      const sectionWidth = Math.max(
        0,
        ...rows.map((line) => metrics.width(line)),
      );
      return {
        width: Math.max(140, width, Math.ceil(sectionWidth + 32)),
        height:
          (lines.title.length + rows.length) * metrics.lineHeight +
          16 +
          (lines.attributes.length ? 16 : 0) +
          (lines.methods.length ? 16 : 0),
      };
    }

    case "decision":
      return {
        width: Math.max(138, (labelWidth + 24) * 1.8),
        height: Math.max(80, (labelHeight + 16) * 1.8),
      };
    case "merge":
      return { width: 26, height: 26 };
    case "artifact":
    case "note":
      return { width: width + 20, height: height + 12 };
    case "usecase":
      return {
        width: Math.max(138, (labelWidth + 24) * 1.25),
        height: Math.max(50, (labelHeight + 12) * 1.4),
      };
    case "circle": {
      const size = Math.max(52, Math.hypot(labelWidth + 20, labelHeight + 20));
      return { width: size, height: size };
    }

    case "database":
      return { width: Math.max(118, width), height: height + 24 };
    case "actor":
      return { width: Math.max(82, labelWidth + 20), height: 62 + labelHeight };
    case "input":
    case "asymmetric":
    case "subprocess":
      return { width: width + 24, height };
    case "fork":
    case "join":
      return { width: 82, height: 10 };
    case "start":
      return { width: 18, height: 18 };
    case "end":
      return { width: 24, height: 24 };
    default:
      return { width, height };
  }
}

export function dataStoreIdentifierWidth(
  node: import("../types").DiagramNodeData,
  metrics: DiagramTextMetrics,
) {
  return Math.max(
    36,
    Math.ceil(metrics.width(node.number ?? node.id, 600) + 16),
  );
}

export function entityMetrics(
  node: import("../types").DiagramNodeData,
  metrics: DiagramTextMetrics,
) {
  const header = [
    ...nodeTextLines(node, metrics).stereotype,
    ...nodeTextLines(node, metrics).title,
  ];
  const rows = (node.attributes ?? []).map((value) => {
    const match = /^(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(value.trim());
    if (!match)
      return {
        type: [],
        field: wrapText(value, metrics, 240),
        keys: [] as string[],
      };
    const suffix = match[3] ?? "";
    const keyMatch =
      /^((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)(?:\s+(.*))?$/i.exec(suffix);
    const keys = keyMatch ? keyMatch[1].toUpperCase().split(/\s*,\s*/) : [];
    const detail = keyMatch ? keyMatch[2] : suffix;
    return {
      type: wrapText(match[1], metrics, 140),
      field: wrapText(match[2] + (detail ? " " + detail : ""), metrics, 240),
      keys,
    };
  });
  const typeWidth = Math.max(
    0,
    ...rows.flatMap((row) => row.type.map((line) => metrics.width(line))),
  );
  const fieldWidth = Math.max(
    0,
    ...rows.flatMap((row) => row.field.map((line) => metrics.width(line))),
  );
  const keyWidth = Math.max(
    0,
    ...rows.map((row) =>
      row.keys.reduce((sum, key) => sum + metrics.width(key, 600) + 12, 0),
    ),
  );
  const headerHeight = header.length * metrics.lineHeight + 8;
  const heights = rows.map(
    (row) =>
      Math.max(1, row.type.length, row.field.length) * metrics.lineHeight + 3,
  );
  return {
    header,
    rows,
    typeWidth,
    fieldWidth,
    keyWidth,
    headerHeight,
    heights,
    width: Math.ceil(
      24 +
        typeWidth +
        fieldWidth +
        keyWidth +
        (typeWidth ? 12 : 0) +
        (keyWidth ? 12 : 0),
    ),
    height:
      headerHeight +
      (rows.length ? 12 + heights.reduce((a, b) => a + b, 0) : 0),
  };
}

export function groupTextLines(
  group: DiagramGroupData,
  metrics: DiagramTextMetrics,
) {
  if (!group.kind) return [group.label];
  const label = wrapText(group.label, metrics, 240, 600);
  if (group.kind === "partition" || group.kind === "node") return label;
  return [
    group.kind === "device" ? "«device»" : "«executionEnvironment»",
    ...label,
  ];
}

export function groupHeaderHeight(
  group: DiagramGroupData,
  metrics: DiagramTextMetrics,
) {
  return (
    groupTextLines(group, metrics).length * metrics.lineHeight +
    (group.kind ? 20 : 12)
  );
}
