import type {
  DiagramData,
  DiagramNodeData,
  DiagramEdgeData,
  Marker,
} from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";
export function parseEntityRelationship(lines: SourceLine[]): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const edges: DiagramEdgeData[] = [];
  let current: DiagramNodeData | undefined;
  const ensure = (id: string) => {
    if (!nodes.has(id))
      nodes.set(id, { id, type: "entity", label: id, attributes: [] });
    return nodes.get(id)!;
  };
  const marker = (s: string): Marker => {
    if (s.includes("o") && /[{}]/.test(s)) return "zero-many";
    if (s.includes("o")) return "zero-one";
    if (/[{}]/.test(s)) return "one-many";
    return "one";
  };
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if (current) {
      if (text === "}") current = undefined;
      else if (/^[\w()[\]-]+\s+[\w-]+/.test(text))
        current.attributes = [...(current.attributes ?? []), text];
      else syntaxError(number, "Expected an entity attribute.");
    } else if ((match = /^([\w-]+)\s*\{$/.exec(text))) {
      current = ensure(match[1]);
    } else if (
      (match =
        /^([\w-]+)\s*([|o{}]{2})(--|\.\.)([|o{}]{2})\s*([\w-]+)\s*:\s*(.+)$/.exec(
          text,
        ))
    ) {
      edges.push({
        from: ensure(match[1]).id,
        to: ensure(match[5]).id,
        start: marker(match[2]),
        end: marker(match[4]),
        dashed: match[3] === "..",
        label: cleanLabel(match[6]),
      });
    } else syntaxError(number, "Unsupported entity relationship: " + text);
  }
  if (current) throw new Error("Unclosed entity.");
  return { kind: "er", direction: "LR", nodes: [...nodes.values()], edges };
}
