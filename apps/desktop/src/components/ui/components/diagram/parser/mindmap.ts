import type { DiagramData, DiagramNodeData, DiagramEdgeData } from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";
export function parseMindmap(lines: SourceLine[]): DiagramData {
  const nodes: DiagramNodeData[] = [];
  const edges: DiagramEdgeData[] = [];
  const stack: { id: string; indent: number }[] = [];
  for (const { text, indent, number } of lines) {
    if (/^::/.test(text))
      syntaxError(number, "Mindmap icons and classes are not supported.");
    const match = /^([\w-]+)(?:\(\((.+)\)\)|\[(.+)\]|\((.+)\))$/.exec(text);
    const id = match?.[1] ?? "$mind" + nodes.length;
    const label = cleanLabel(match?.[2] ?? match?.[3] ?? match?.[4] ?? text);
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    if (stack.length) edges.push({ from: stack.at(-1)!.id, to: id });
    else if (nodes.length)
      syntaxError(number, "Mindmap requires a single root.");
    nodes.push({ id, label, type: match?.[2] ? "circle" : "process" });
    stack.push({ id, indent });
  }
  return { kind: "mindmap", direction: "LR", nodes, edges };
}
