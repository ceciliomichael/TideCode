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

/** UML deployment nodes contain artifacts and nested execution environments. */
export function parseDeploymentDiagram(lines: SourceLine[]): DiagramData {
  const groups: DiagramGroupData[] = [];
  const nodes: DiagramNodeData[] = [];
  const edges: DiagramEdgeData[] = [];
  const stack: DiagramGroupData[] = [];
  const ids = new Set<string>();
  let direction: DiagramData["direction"] = "LR";
  let title: string | undefined;

  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if ((match = /^title\s+(.+)$/.exec(text))) {
      title = cleanLabel(match[1]);
    } else if ((match = /^direction\s+(TB|TD|BT|LR|RL)$/.exec(text))) {
      if (stack.length) stack.at(-1)!.direction = directionOf(match[1]);
      else direction = directionOf(match[1]);
    } else if (
      (match =
        /^(device|node|environment)\s+([\w-]+)(?:\s+as\s+"([^"]+)")?\s*(\{)?$/.exec(
          text,
        ))
    ) {
      const [, kind, id, label, open] = match;
      if (ids.has(id)) syntaxError(number, "Duplicate deployment ID: " + id);
      ids.add(id);
      const group: DiagramGroupData = {
        id,
        label: cleanLabel(label ?? id),
        group: stack.at(-1)?.id,
        kind: kind as "device" | "node" | "environment",
        direction: "TB",
      };
      groups.push(group);
      if (open) stack.push(group);
    } else if (text === "}") {
      if (!stack.pop())
        syntaxError(number, "Unexpected deployment closing brace.");
    } else if (
      (match = /^artifact\s+([\w-]+)(?:\s+as\s+"([^"]+)")?$/.exec(text))
    ) {
      const [, id, label] = match;
      if (ids.has(id)) syntaxError(number, "Duplicate deployment ID: " + id);
      ids.add(id);
      nodes.push({
        id,
        type: "artifact",
        label: cleanLabel(label ?? id),
        group: stack.at(-1)?.id,
      });
    } else if (
      (match = /^([\w-]+)\s*(---|-->|\.\.>)\s*([\w-]+)(?:\s*:\s*(.+))?$/.exec(
        text,
      ))
    ) {
      const [, from, connector, to, label] = match;
      edges.push({
        from,
        to,
        label: label && cleanLabel(label),
        dashed: connector === "..>",
        end: connector === "---" ? undefined : "open",
      });
    } else {
      syntaxError(number, "Unsupported deployment statement: " + text);
    }
  }
  if (stack.length)
    throw new Error("Unclosed deployment node: " + stack.at(-1)!.id);
  return { kind: "deployment", title, direction, nodes, edges, groups };
}
