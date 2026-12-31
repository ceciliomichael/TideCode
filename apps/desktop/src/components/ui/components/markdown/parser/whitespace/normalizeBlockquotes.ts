import type { MarkdownNode } from "../headings";
import { sourceLines, type SourceLine } from "./sourceLines";

type Container =
  | { kind: "quote" }
  | { kind: "indent"; width: number; startLine: number; contentColumn: number };

// Markdown indentation uses four-column tab stops. These expanded columns
// are for prefix analysis only; the actual source is never expanded.
function columns(line: string) {
  let text = "";
  const raw = [0];
  const visual = [0];
  for (let index = 0; index < line.length; index++) {
    const width = line[index] === "\t" ? 4 - (text.length % 4) : 1;
    text += line[index] === "\t" ? " ".repeat(width) : line[index];
    for (let count = 0; count < width; count++) raw.push(index + 1);
    visual.push(text.length);
  }
  return { text, raw, visual };
}

function spaceEnd(text: string, start: number) {
  let end = start;
  while (text[end] === " ") end++;
  return end;
}

function scanContainers(text: string, line: number, containers: Container[]) {
  let cursor = 0;
  let quoteEnd = 0;
  let depth = 0;
  for (const container of containers) {
    if (container.kind === "indent") {
      if (line === container.startLine) {
        cursor = container.contentColumn;
      } else {
        if (spaceEnd(text, cursor) - cursor < container.width) break;
        cursor += container.width;
      }
      continue;
    }
    const marker = spaceEnd(text, cursor);
    // Four extra columns form indentation, not another quote marker.
    if (marker - cursor > 3 || text[marker] !== ">") break;
    cursor = marker + 1;
    if (text[cursor] === " ") cursor++;
    quoteEnd = cursor;
    depth++;
  }
  return { cursor, quoteEnd, depth };
}

function indentationContainer(
  node: MarkdownNode,
  lines: SourceLine[],
  parents: Container[],
): Container | undefined {
  const start = node.position?.start;
  if (!start || !lines[start.line - 1]) return;
  const line = lines[start.line - 1];
  const expanded = columns(line.text);
  const parent = scanContainers(expanded.text, start.line, parents).cursor;
  const marker =
    expanded.visual[
      (start.offset ?? line.offset + start.column - 1) - line.offset
    ];
  if (marker === undefined) return;
  if (node.type === "footnoteDefinition") {
    const child = node.children?.[0]?.position?.start;
    const contentColumn =
      child?.line === start.line
        ? expanded.visual[
            (child.offset ?? line.offset + child.column - 1) - line.offset
          ]
        : expanded.text.length;
    return { kind: "indent", width: 4, startLine: start.line, contentColumn };
  }
  // mdast has already identified the item; read its marker width and padding.
  const token = /^(?:[-+*]|\d{1,9}[.)])/.exec(expanded.text.slice(marker))?.[0];
  if (!token) return;
  const end = marker + token.length;
  const after = spaceEnd(expanded.text, end);
  const padding = after - end;
  const contentColumn =
    end +
    (padding > 0 && padding <= 4 && after < expanded.text.length ? padding : 1);
  return {
    kind: "indent",
    width: contentColumn - parent,
    startLine: start.line,
    contentColumn,
  };
}

/**
 * CommonMark permits lazy paragraph continuation through a missing quote
 * prefix. In editor mode, terminate that paragraph at each explicit depth
 * decrease. Reparse with the same configured parser so lists, inline syntax,
 * directives, and references remain Markdown, not hand-built approximations.
 */
export function normalizeBlockquotes(
  tree: MarkdownNode,
  source: string,
  parse: (source: string) => MarkdownNode,
): MarkdownNode {
  const lines = sourceLines(source);
  const boundaries = new Map<number, string>();

  function visit(node: MarkdownNode, parents: Container[], quoteDepth: number) {
    let containers = parents;
    const depth = quoteDepth + (node.type === "blockquote" ? 1 : 0);
    if (node.type === "blockquote") {
      containers = [...parents, { kind: "quote" }];
    } else if (node.type === "listItem" || node.type === "footnoteDefinition") {
      const container = indentationContainer(node, lines, parents);
      if (container) containers = [...parents, container];
    }
    if (node.type === "paragraph" && depth && node.position) {
      let currentDepth = depth;
      const { start, end } = node.position;
      for (let number = start.line + 1; number <= end.line; number++) {
        const line = lines[number - 1];
        if (!line) continue;
        const expanded = columns(line.text);
        const prefix = scanContainers(expanded.text, number, containers);
        if (prefix.depth >= currentDepth) continue;
        boundaries.set(
          number,
          line.text.slice(0, expanded.raw[prefix.quoteEnd]),
        );
        currentDepth = prefix.depth;
      }
    }
    for (const child of node.children ?? []) visit(child, containers, depth);
  }

  visit(tree, [], 0);
  if (!boundaries.size) return tree;

  // Synthetic separators exist only in the parser input. They never count
  // as authored blank lines or change task/heading source coordinates.
  const parts: string[] = [];
  const lineMap: { original: number; synthetic: boolean; offset: number }[] =
    [];
  let offset = 0;
  for (let index = 0; index < lines.length; index++) {
    const number = index + 1;
    const line = lines[index];
    const boundary = boundaries.get(number);
    if (boundary !== undefined) {
      const separator =
        boundary + (line.ending || lines[index - 1]?.ending || "\n");
      parts.push(separator);
      lineMap.push({ original: number - 1, synthetic: true, offset });
      offset += separator.length;
    }
    parts.push(line.text + line.ending);
    lineMap.push({ original: number, synthetic: false, offset });
    offset += line.text.length + line.ending.length;
  }
  const normalized = parse(parts.join(""));
  function restore(node: MarkdownNode) {
    if (node.position) {
      for (const point of [node.position.start, node.position.end]) {
        const mapped = lineMap[point.line - 1];
        if (!mapped) continue;
        const line = lines[mapped.original - 1];
        if (!line) continue;
        point.line = mapped.original;
        if (mapped.synthetic) {
          point.column = line.text.length + 1;
          point.offset = line.offset + line.text.length;
        } else if (point.offset !== undefined) {
          point.offset += line.offset - mapped.offset;
        }
      }
    }
    node.children?.forEach(restore);
  }
  restore(normalized);
  return normalized;
}

export function sourceQuoteBoundaries(source: string) {
  return function (this: { parse: (source: string) => unknown }) {
    const parser = this;
    return (tree: MarkdownNode) =>
      normalizeBlockquotes(
        tree,
        source,
        (value) => parser.parse(value) as MarkdownNode,
      );
  };
}
