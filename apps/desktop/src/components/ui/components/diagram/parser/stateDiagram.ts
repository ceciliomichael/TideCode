import type {
  DiagramData,
  DiagramEdgeData,
  DiagramGroupData,
  DiagramNodeData,
} from "../types";
import {
  cleanLabel,
  directionOf,
  syntaxError,
  type SourceLine,
} from "./validation";

export function parseStateDiagram(lines: SourceLine[]): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const groups: DiagramGroupData[] = [];
  const stack: DiagramGroupData[] = [];
  const edges: DiagramEdgeData[] = [];
  let direction: DiagramData["direction"] = "TB";
  function ensure(value: string, end = false) {
    const group = stack.at(-1)?.id;
    const id =
      value === "[*]"
        ? "$" + (group ?? "root") + (end ? ":end" : ":start")
        : value;
    if (!nodes.has(id) && !groups.some((item) => item.id === id)) {
      nodes.set(id, {
        id,
        group,
        type: value === "[*]" ? (end ? "end" : "start") : "state",
        label: value === "[*]" ? "" : value,
      });
    }
    return id;
  }
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if ((match = /^direction\s+(\w+)$/.exec(text))) {
      if (stack.length) stack.at(-1)!.direction = directionOf(match[1]);
      else direction = directionOf(match[1]);
    } else if ((match = /^state\s+([\w-]+)\s*\{$/.exec(text))) {
      const group = {
        id: match[1],
        label: nodes.get(match[1])?.label ?? match[1],
        group: stack.at(-1)?.id,
      };
      nodes.delete(group.id);
      groups.push(group);
      stack.push(group);
    } else if (text === "}") {
      if (!stack.pop()) syntaxError(number, "Unexpected state closing brace.");
    } else if ((match = /^state\s+([\w-]+)\s*<<(fork|join)>>$/.exec(text))) {
      const id = ensure(match[1]);
      nodes.set(id, {
        ...nodes.get(id)!,
        type: match[2] === "fork" ? "fork" : "join",
        label: "",
      });
    } else if ((match = /^state\s+"([^"]+)"\s+as\s+([\w-]+)$/.exec(text))) {
      const id = ensure(match[2]);
      nodes.get(id)!.label = cleanLabel(match[1]);
    } else if (
      (match = /^(\[\*\]|[\w-]+)\s*-->\s*(\[\*\]|[\w-]+)(?:\s*:\s*(.+))?$/.exec(
        text,
      ))
    ) {
      edges.push({
        from: ensure(match[1]),
        to: ensure(match[2], true),
        end: "open",
        label: match[3] && cleanLabel(match[3]),
      });
    } else if ((match = /^([\w-]+)\s*:\s*(.+)$/.exec(text))) {
      const id = ensure(match[1]);
      nodes.get(id)!.label = cleanLabel(match[2]);
    } else if ((match = /^state\s+([\w-]+)$/.exec(text))) {
      ensure(match[1]);
    } else syntaxError(number, "Unsupported state statement: " + text);
  }
  if (stack.length) throw new Error("Unclosed composite state.");
  return {
    kind: "state",
    direction,
    nodes: [...nodes.values()],
    edges,
    groups,
  };
}
