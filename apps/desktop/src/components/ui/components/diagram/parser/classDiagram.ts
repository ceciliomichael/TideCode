import type {
  DiagramData,
  DiagramEdgeData,
  DiagramNodeData,
  Marker,
} from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";

export function parseClassDiagram(lines: SourceLine[]): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const edges: DiagramEdgeData[] = [];
  let current: DiagramNodeData | undefined;
  const ensure = (name: string) => {
    const id = name.split("~")[0];
    let node = nodes.get(id);
    if (!node) {
      node = {
        id,
        type: "class",
        label: name.replace(/~([^~]+)~/g, "<$1>"),
        attributes: [],
        methods: [],
      };
      nodes.set(id, node);
    }
    return node;
  };
  function member(node: DiagramNodeData, text: string) {
    const stereotype = /^<<(.+)>>$/.exec(text);
    if (stereotype) node.stereotype = stereotype[1];
    else if (text.includes("(")) node.methods = [...(node.methods ?? []), text];
    else node.attributes = [...(node.attributes ?? []), text];
  }
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if (current) {
      if (text === "}") current = undefined;
      else member(current, text);
    } else if (
      (match = /^class\s+([\w-]+(?:~[^~]+~)?)(?:\s*\{)?$/.exec(text))
    ) {
      const node = ensure(match[1]);
      if (text.endsWith("{")) current = node;
    } else if ((match = /^([\w-]+)\s*:\s*(.+)$/.exec(text))) {
      member(ensure(match[1]), match[2]);
    } else if ((match = /^<<(.+)>>\s+([\w-]+)$/.exec(text))) {
      ensure(match[2]).stereotype = match[1];
    } else if (
      (match =
        /^([\w-]+)(?:\s+"([^"]*)")?\s*(<\|--|<\|\.\.|--\|>|\.\.\|>|\*--|--\*|o--|--o|<--|-->|<\.\.|\.\.>|--|\.\.)\s*(?:"([^"]*)"\s*)?([\w-]+)(?:\s*:\s*(.+))?$/.exec(
          text,
        ))
    ) {
      const [, from, startLabel, arrow, endLabel, to, label] = match;
      const marker = (value: string): Marker | undefined => {
        if (value.includes("|")) return "triangle";
        if (value.includes("*")) return "filled-diamond";
        if (value.includes("o")) return "diamond";
        if (value.includes("<") || value.includes(">")) return "open";
      };
      const edge: DiagramEdgeData = {
        from: ensure(from).id,
        to: ensure(to).id,
        startLabel,
        endLabel,
        label: label && cleanLabel(label),
        dashed: arrow.includes("."),
      };
      if (/^[<*o]/.test(arrow)) edge.start = marker(arrow);
      if (/[>*o]$/.test(arrow)) edge.end = marker(arrow);
      edges.push(edge);
    } else syntaxError(number, "Unsupported class statement: " + text);
  }
  if (current) throw new Error("Unclosed class: " + current.label);
  return { kind: "class", direction: "TB", nodes: [...nodes.values()], edges };
}
