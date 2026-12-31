import type { DiagramData, DiagramEdgeData, DiagramNodeData } from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";
export function parseSequence(lines: SourceLine[]): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const edges: DiagramEdgeData[] = [];
  const ensure = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, { id, type: "process", label: id });
  };
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if (
      (match = /^(participant|actor)\s+([\w-]+)(?:\s+as\s+(.+))?$/.exec(text))
    ) {
      nodes.set(match[2], {
        id: match[2],
        type: match[1] === "actor" ? "actor" : "process",
        label: cleanLabel(match[3] ?? match[2]),
      });
    } else if (
      (match =
        /^(\w+(?:-\w+)*)\s*(-->>|->>|-->|->)\s*([\w-]+)\s*:\s*(.+)$/.exec(text))
    ) {
      ensure(match[1]);
      ensure(match[3]);
      edges.push({
        from: match[1],
        to: match[3],
        label: cleanLabel(match[4]),
        dashed: match[2].startsWith("--"),
        end:
          !match[2].startsWith("--") && match[2].endsWith(">>")
            ? "arrow"
            : "open",
      });
    } else syntaxError(number, "Unsupported sequence statement: " + text);
  }
  return {
    kind: "sequence",
    direction: "LR",
    nodes: [...nodes.values()],
    edges,
  };
}
