import type {
  DiagramData,
  DiagramEdgeData,
  DiagramGroupData,
  DiagramNodeData,
  DiagramStyle,
  Direction,
  NodeType,
} from "../types";
import {
  cleanLabel,
  directionOf,
  parseStyle,
  syntaxError,
  type SourceLine,
} from "./validation";

const shapes: readonly [string, string, NodeType][] = [
  ["([", "])", "terminal"],
  ["[(", ")]", "database"],
  ["[[", "]]", "subprocess"],
  ["((", "))", "circle"],
  ["[/", "/]", "input"],
  ["[\\", "\\]", "input"],
  ["{", "}", "decision"],
  ["(", ")", "terminal"],
  [">", "]", "asymmetric"],
  ["[", "]", "process"],
];
const identifier = /^\w+(?:-\w+)*/u;
function readNode(input: string, line: number) {
  const match = identifier.exec(input);
  if (!match) syntaxError(line, "Expected a node ID.");
  const id = match[0];
  let tail = input.slice(id.length).trimStart();
  let node: DiagramNodeData = { id, label: id, type: "process" };
  let explicit = false;
  for (const [open, close, type] of shapes) {
    if (!tail.startsWith(open)) continue;
    let quoted = false;
    let end = -1;
    for (let i = open.length; i < tail.length; i++) {
      if (tail[i] === '"' && tail[i - 1] !== "\\") quoted = !quoted;
      if (!quoted && tail.startsWith(close, i)) {
        end = i;
        break;
      }
    }
    if (end < 0) syntaxError(line, "Unclosed node shape: " + id);
    node = { id, type, label: cleanLabel(tail.slice(open.length, end)) };
    tail = tail.slice(end + close.length).trimStart();
    explicit = true;
    break;
  }
  return { node, tail, explicit };
}
function readEdge(input: string, line: number) {
  const match = /^(<-->|<--|==>|-\.->|-->|---|--\s+"([^"]+)"\s+-->)/.exec(
    input,
  );
  if (!match) syntaxError(line, "Unsupported connector: " + input.slice(0, 40));
  const token = match[0];
  let label = match[2];
  let tail = input.slice(token.length).trimStart();
  if (tail.startsWith("|")) {
    const end = tail.indexOf("|", 1);
    if (end < 0) syntaxError(line, "Unclosed edge label.");
    label = cleanLabel(tail.slice(1, end));
    tail = tail.slice(end + 1).trimStart();
  }
  const edge: Omit<DiagramEdgeData, "from" | "to"> = {
    label,
    dashed: token === "-.->",
    thick: token === "==>",
  };
  if (token.startsWith("<")) edge.start = "arrow";
  if (token.endsWith(">")) edge.end = "arrow";
  return { edge, tail };
}
export function parseFlowchart(
  lines: SourceLine[],
  direction: Direction,
): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const groups: DiagramGroupData[] = [];
  const edges: DiagramEdgeData[] = [];
  const stack: DiagramGroupData[] = [];
  const classes = new Map<string, DiagramStyle>();
  const assignments: { ids: string[]; name: string; line: number }[] = [];
  const overrides: { id: string; style: DiagramStyle; line: number }[] = [];
  const edgeStyles: { index: number; style: DiagramStyle; line: number }[] = [];
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    const group = stack.at(-1);
    if ((match = /^subgraph\s+([\w-]+)(?:\s*\[(.*)\])?$/.exec(text))) {
      const next = {
        id: match[1],
        label: cleanLabel(match[2] ?? match[1]),
        group: group?.id,
      };
      groups.push(next);
      stack.push(next);
    } else if (text === "end") {
      if (!stack.pop()) syntaxError(number, "Unexpected end.");
    } else if ((match = /^direction\s+(TD|TB|BT|LR|RL)$/.exec(text))) {
      if (group) group.direction = directionOf(match[1]);
      else direction = directionOf(match[1]);
    } else if ((match = /^classDef\s+([\w-]+)\s+(.+)$/.exec(text))) {
      classes.set(match[1], parseStyle(match[2], number));
    } else if ((match = /^class\s+([\w,-]+)\s+([\w-]+);?$/.exec(text))) {
      assignments.push({
        ids: match[1].split(","),
        name: match[2],
        line: number,
      });
    } else if ((match = /^style\s+([\w-]+)\s+(.+)$/.exec(text))) {
      overrides.push({
        id: match[1],
        style: parseStyle(match[2], number),
        line: number,
      });
    } else if ((match = /^linkStyle\s+(\d+)\s+(.+)$/.exec(text))) {
      edgeStyles.push({
        index: Number(match[1]),
        style: parseStyle(match[2], number),
        line: number,
      });
    } else {
      const register = (item: ReturnType<typeof readNode>) => {
        const previous = nodes.get(item.node.id);
        if (!previous || item.explicit) {
          nodes.set(item.node.id, {
            ...previous,
            ...item.node,
            group: group?.id ?? previous?.group,
          });
        } else if (group && !previous.group) previous.group = group.id;
        return item.node.id;
      };
      let item = readNode(text.replace(/;$/, ""), number);
      let from = register(item);
      while (item.tail) {
        const connector = readEdge(item.tail, number);
        item = readNode(connector.tail, number);
        const to = register(item);
        edges.push({ from, to, ...connector.edge });
        from = to;
      }
    }
  }
  if (stack.length)
    throw new Error("Unclosed subgraph: " + stack.at(-1)?.label);
  for (const assignment of assignments) {
    const style = classes.get(assignment.name);
    if (!style)
      syntaxError(assignment.line, "Unknown class style: " + assignment.name);
    for (const id of assignment.ids) {
      const node = nodes.get(id);
      if (!node) syntaxError(assignment.line, "Unknown node: " + id);
      node.style = { ...node.style, ...style };
    }
  }
  for (const override of overrides) {
    const node = nodes.get(override.id);
    if (!node) syntaxError(override.line, "Unknown node: " + override.id);
    node.style = { ...node.style, ...override.style };
  }
  for (const override of edgeStyles) {
    if (!edges[override.index])
      syntaxError(override.line, "Unknown edge index.");
    edges[override.index].style = override.style;
  }
  // Edges may target a group directly. A bare reference to its ID is not a node.
  for (const group of groups) {
    const placeholder = nodes.get(group.id);
    if (placeholder?.label === group.id && placeholder.type === "process")
      nodes.delete(group.id);
  }
  return {
    kind: "flowchart",
    direction,
    nodes: [...nodes.values()],
    edges,
    groups,
  };
}
