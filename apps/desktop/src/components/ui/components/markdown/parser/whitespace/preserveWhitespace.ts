import type { Element, Root, RootContent } from "hast";
import type { MarkdownNode } from "../headings";
import { blankLines, sourceLines } from "./sourceLines";

type Range = { start: number; end: number };
type SourceFile = { data: object };
type SourceData = { ssMarkdownFootnotes?: Range[] };

/** Turn authored soft breaks into actual breaks after semantic transforms. */
export function preserveSoftBreaks() {
  return (tree: MarkdownNode, file: SourceFile) => {
    const footnotes: Range[] = [];
    function visit(node: MarkdownNode) {
      if (node.type === "footnoteDefinition" && node.position) {
        footnotes.push({
          start: node.position.start.line,
          end: node.position.end.line,
        });
      }
      // Preserve the paragraph boundary even in a tight list, so nested
      // blocks and list items have independent source-aware spacing.
      if (node.type === "list" || node.type === "listItem") node.spread = true;
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (
          child.type === "text" &&
          child.value !== undefined &&
          /[\r\n]/.test(child.value) &&
          child.position &&
          child.position.start.line < child.position.end.line
        ) {
          const parts = child.value.split(/\r\n|\r|\n/);
          const result: MarkdownNode[] = [];
          for (const [index, value] of parts.entries()) {
            if (index) result.push({ type: "break" });
            if (value) result.push({ type: "text", value });
          }
          return result;
        }
        visit(child);
        return [child];
      });
    }
    visit(tree);
    Object.assign(file.data, { ssMarkdownFootnotes: footnotes });
  };
}

function isFootnoteSection(node: Root | RootContent): node is Element {
  return (
    node.type === "element" &&
    node.tagName === "section" &&
    (node.properties.dataFootnotes !== undefined ||
      node.properties["data-footnotes"] !== undefined)
  );
}

function range(node: RootContent, after?: number): Range | undefined {
  if (node.position) {
    return { start: node.position.start.line, end: node.position.end.line };
  }
  // The generated footnote section has no position of its own.
  if (isFootnoteSection(node)) {
    let start = Infinity;
    let end = -Infinity;
    function collect(child: RootContent) {
      if (child.position) {
        if (after === undefined || child.position.start.line > after) {
          start = Math.min(start, child.position.start.line);
          end = Math.max(end, child.position.end.line);
        }
      } else if (child.type === "element") {
        child.children.forEach(collect);
      }
    }
    node.children.forEach(collect);
    if (Number.isFinite(start)) return { start, end };
  }
}

function spacer(count: number): Element {
  return {
    type: "element",
    tagName: "div",
    properties: {
      ariaHidden: "true",
      dataMdBlankLines: count,
      style: `block-size: ${count}lh`,
    },
    children: [],
  };
}

// Group directives interpret children as component definitions rather than
// prose siblings (tabs, cards, steps, etc.). Their own layouts stay intact;
// the authored content inside each definition is processed normally.
const groups = new Set([
  "tabs",
  "accordion",
  "steps",
  "timeline",
  "cards",
  "api",
  "properties",
]);

export function preserveBlockSpacing(source: string) {
  const lines = sourceLines(source);
  return () => (tree: Root, file: SourceFile) => {
    // Definitions may be rendered at the end of the document. Do not
    // count their internal blank lines twice in their original location.
    const occupied = new Set<number>();
    const data: SourceData = file.data;
    for (const range of data.ssMarkdownFootnotes ?? []) {
      for (let line = range.start; line <= range.end; line++)
        occupied.add(line);
    }
    function visit(parent: Root | Element, depth: number, inFootnotes = false) {
      const footnotes = inFootnotes || isFootnoteSection(parent);
      const tag = parent.type === "root" ? "root" : parent.tagName;
      const kind =
        parent.type === "element"
          ? String(
              parent.properties["data-md-kind"] ??
                parent.properties.dataMdKind ??
                "",
            )
          : "";
      const quoteDepth = depth + (tag === "blockquote" ? 1 : 0);
      for (const child of parent.children) {
        if (child.type === "element")
          visit(child, isFootnoteSection(parent) ? 0 : quoteDepth, footnotes);
      }

      // Only authored flow containers, not tables, inline elements, or
      // syntax-sensitive code/math. List children remain valid list items.
      const list = tag === "ol" || tag === "ul";
      const definitions = kind === "definitions";
      const flow =
        tag === "root" ||
        tag === "blockquote" ||
        tag === "li" ||
        (tag === "div" && !groups.has(kind) && !definitions);
      if (!flow && !list && !definitions) return;
      if (
        tag === "div" &&
        parent.type === "element" &&
        parent.children.some(
          (child) => child.type === "text" && child.value.trim(),
        )
      )
        return;

      const bounds =
        parent.type === "root"
          ? { start: 1, end: lines.length }
          : parent.position
            ? {
                start: parent.position.start.line,
                end: parent.position.end.line,
              }
            : undefined;
      if (!bounds && !list) return;
      const result: RootContent[] = [];
      let previousEnd = bounds ? bounds.start - 1 : undefined;
      for (const child of parent.children) {
        const position = range(child, previousEnd);
        if (position && (child.type === "element" || child.type === "raw")) {
          const count =
            previousEnd === undefined
              ? 0
              : blankLines(
                  lines,
                  previousEnd + 1,
                  position.start - 1,
                  quoteDepth,
                  footnotes ? undefined : occupied,
                );
          if (count) {
            if ((list || definitions) && child.type === "element") {
              child.properties.dataMdBlankBefore = count;
              child.properties.style = `margin-block-start: ${count}lh`;
            } else if (flow) {
              result.push(spacer(count));
            }
          }
          previousEnd = Math.max(previousEnd ?? 0, position.end);
        }
        result.push(child);
      }
      if (flow && bounds && previousEnd !== undefined) {
        const count = blankLines(
          lines,
          previousEnd + 1,
          bounds.end,
          quoteDepth,
          footnotes ? undefined : occupied,
        );
        if (count) result.push(spacer(count));
      }
      // Element children cannot contain doctypes; this transform never adds one.
      if (parent.type === "root") parent.children = result;
      else
        parent.children = result.filter(
          (child): child is Element["children"][number] =>
            child.type !== "doctype",
        );
    }
    visit(tree, 0);
  };
}
