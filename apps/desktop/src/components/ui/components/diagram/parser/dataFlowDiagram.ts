import type {
  DiagramData,
  DiagramNodeData,
  DiagramEdgeData,
  Direction,
} from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";

export function parseDataFlowDiagram(
  lines: SourceLine[],
  direction: Direction,
): DiagramData {
  const nodes: DiagramNodeData[] = [];
  const edges: DiagramEdgeData[] = [];
  const edgeLines: number[] = [];
  const ids = new Set<string>();
  let title: string | undefined;
  let level: DiagramData["level"];
  for (const { text, number: line } of lines) {
    let match: RegExpExecArray | null;
    if ((match = /^title\s+(.+)$/.exec(text))) {
      if (title !== undefined) syntaxError(line, "Duplicate DFD title.");
      title = cleanLabel(match[1]);
    } else if ((match = /^level\s+(context|\d+)$/.exec(text))) {
      if (level !== undefined) syntaxError(line, "Duplicate DFD level.");
      level = match[1] === "context" ? 0 : Number(match[1]);
    } else if (
      (match = /^(external|store)\s+([\w-]+)\s+"([^"]+)"$/.exec(text))
    ) {
      const [, type, id, label] = match;
      if (ids.has(id)) syntaxError(line, "Duplicate DFD node: " + id);
      ids.add(id);
      nodes.push({
        id,
        type: type === "external" ? "dfd-external" : "dfd-store",
        label: cleanLabel(label),
        ...(type === "store" ? { number: id } : {}),
      });
    } else if (
      (match = /^process\s+([\w-]+)\s+"(\d+(?:\.\d+)*)"\s+"([^"]+)"$/.exec(
        text,
      ))
    ) {
      const [, id, number, label] = match;
      if (ids.has(id)) syntaxError(line, "Duplicate DFD node: " + id);
      ids.add(id);
      nodes.push({ id, type: "dfd-process", number, label: cleanLabel(label) });
    } else if ((match = /^([\w-]+)\s*-->\s*([\w-]+)\s*:\s*(.+)$/.exec(text))) {
      edges.push({
        from: match[1],
        to: match[2],
        label: cleanLabel(match[3]),
        end: "arrow",
      });
      edgeLines.push(line);
    } else
      syntaxError(
        line,
        "Expected external, process, store, level, title or a labeled data flow.",
      );
  }
  const data: DiagramData = {
    kind: "dfd",
    direction,
    title,
    level,
    nodes,
    edges,
  };
  validateDataFlowDiagram(data, edgeLines);
  return data;
}

export function validateDataFlowDiagram(
  data: DiagramData,
  edgeLines?: readonly number[],
) {
  if (
    data.level !== undefined &&
    data.level !== "context" &&
    (!Number.isSafeInteger(data.level) || data.level < 0)
  )
    throw new Error("DFD level must be context or a nonnegative integer.");
  if (
    data.groups?.length ||
    data.tasks?.length ||
    data.chart ||
    data.extendedChart
  )
    throw new Error(
      "DFDs contain external entities, processes, data stores and data flows only.",
    );
  const processes = new Set<string>();
  const stores = new Set<string>();
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  for (const node of data.nodes) {
    if (
      !["dfd-external", "dfd-process", "dfd-store"].includes(node.type) ||
      node.group
    )
      throw new Error("Invalid DFD node: " + node.id);
    if (!node.label.trim())
      throw new Error("DFD nodes require a label: " + node.id);
    if (node.type === "dfd-process") {
      if (
        typeof node.number !== "string" ||
        !/^\d+(?:\.\d+)*$/.test(node.number) ||
        node.number.length > 32 ||
        processes.has(node.number)
      )
        throw new Error(
          "DFD processes require unique numeric identifiers: " + node.id,
        );
      processes.add(node.number);
    } else if (node.type === "dfd-store") {
      const identifier = node.number ?? node.id;
      if (
        typeof identifier !== "string" ||
        !identifier.trim() ||
        identifier.length > 32 ||
        stores.has(identifier)
      )
        throw new Error("DFD stores require unique identifiers: " + node.id);
      stores.add(identifier);
    } else if (node.number !== undefined)
      throw new Error("External entities do not have process/store numbers.");
  }
  if (!processes.size) throw new Error("A DFD requires at least one process.");
  if (
    (data.level === 0 || data.level === "context") &&
    (processes.size !== 1 || stores.size)
  )
    throw new Error(
      "A Level 0 (context) DFD requires one process and no internal data stores.",
    );
  data.edges.forEach((edge, index) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    const fail = (message: string): never => {
      if (edgeLines?.[index] !== undefined)
        syntaxError(edgeLines[index], message);
      throw new Error(message);
    };
    if (!from || !to)
      return fail(
        "Unknown data flow endpoint: " + edge.from + " -> " + edge.to,
      );
    if (
      edge.from === edge.to ||
      (from.type !== "dfd-process" && to.type !== "dfd-process")
    )
      fail("Data flows must connect distinct nodes through a process.");
    if (typeof edge.label !== "string" || !edge.label.trim())
      fail("Data flows require a label.");
    if (
      edge.start ||
      edge.end !== "arrow" ||
      edge.dashed ||
      edge.thick ||
      edge.startLabel ||
      edge.endLabel ||
      edge.style?.dash
    )
      fail("DFD data flows require a solid, single-direction arrow.");
  });
}
