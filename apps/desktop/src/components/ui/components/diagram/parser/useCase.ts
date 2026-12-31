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

// A solid actor/use-case association has no direction marker in UML.
// The explicit dependency and generalization syntax retains its semantics.
export function normalizeUseCaseEdge(
  edge: DiagramEdgeData,
  from?: DiagramNodeData,
  to?: DiagramNodeData,
): DiagramEdgeData {
  const dependency = /^(?:<<(include|extend)>>|«(include|extend)»)$/i.test(
    edge.label?.trim() ?? "",
  );
  if (dependency) {
    return { ...edge, start: undefined, end: "open", dashed: true };
  }
  const association =
    (from?.type === "actor" && to?.type === "usecase") ||
    (from?.type === "usecase" && to?.type === "actor");
  if (
    !association ||
    edge.dashed ||
    edge.start === "triangle" ||
    edge.end === "triangle"
  ) {
    return edge;
  }
  return {
    ...edge,
    start: undefined,
    end: undefined,
    dashed: false,
    thick: false,
    style: edge.style ? { ...edge.style, dash: undefined } : undefined,
  };
}

export function parseUseCase(lines: SourceLine[]): DiagramData {
  const nodes = new Map<string, DiagramNodeData>();
  const groups: DiagramGroupData[] = [];
  const edges: DiagramEdgeData[] = [];
  const stack: DiagramGroupData[] = [];
  let direction: DiagramData["direction"] = "LR";
  let actorGeneralization: DiagramData["actorGeneralization"];
  for (const { text, number } of lines) {
    let match: RegExpExecArray | null;
    if ((match = /^direction\s+(\w+)$/.exec(text))) {
      direction = directionOf(match[1]);
    } else if ((match = /^generalization\s+(shared|separate)$/.exec(text))) {
      actorGeneralization = match[1] as DiagramData["actorGeneralization"];
    } else if (
      (match =
        /^actor\s+([\w-]+)(?:\s+as\s+"([^"]+)")?(?:\s+<<(human|system)>>)?$/.exec(
          text,
        ))
    ) {
      nodes.set(match[1], {
        id: match[1],
        type: "actor",
        label: cleanLabel(match[2] ?? match[1]),
        actorKind: match[3] === "system" ? "system" : "human",
        group: stack.at(-1)?.id,
      });
    } else if (
      (match =
        /^systemBoundary\s+(?:"([^"]+)"|([\w-]+))(?:\s*\[([^\]]+)\])?$/.exec(
          text,
        ))
    ) {
      const group = {
        id: match[2] ?? "$boundary" + groups.length,
        label: cleanLabel(match[3] ?? match[1] ?? match[2]),
        group: stack.at(-1)?.id,
      };
      groups.push(group);
      stack.push(group);
    } else if (text === "end") {
      if (!stack.pop()) syntaxError(number, "Unexpected boundary end.");
    } else if (
      (match = /^(?:usecase\s+)?([\w-]+)\(\s*(.+?)\s*\)$/.exec(text))
    ) {
      nodes.set(match[1], {
        id: match[1],
        type: "usecase",
        label: cleanLabel(match[2]),
        group: stack.at(-1)?.id,
      });
    } else if (
      (match =
        /^([\w-]+)\s*(-->|---|\.\.>|-\.->|--\|>|<\|--|--)\s*([\w-]+)(?:\s*:\s*(.+))?$/.exec(
          text,
        ))
    ) {
      edges.push({
        from: match[1],
        to: match[3],
        label: match[4] && cleanLabel(match[4]),
        dashed: match[2].includes("."),
        end: match[2].includes("|>")
          ? "triangle"
          : match[2].endsWith(">")
            ? "open"
            : undefined,
        start: match[2].startsWith("<") ? "triangle" : undefined,
      });
    } else syntaxError(number, "Unsupported use-case statement: " + text);
  }
  if (stack.length) throw new Error("Unclosed system boundary.");
  return {
    kind: "usecase",
    direction,
    actorGeneralization,
    nodes: [...nodes.values()],
    groups,
    edges: edges.map((edge) =>
      normalizeUseCaseEdge(edge, nodes.get(edge.from), nodes.get(edge.to)),
    ),
  };
}
