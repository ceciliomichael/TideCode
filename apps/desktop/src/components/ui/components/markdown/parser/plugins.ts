import type { MarkdownHeading, MarkdownExtension } from "../types";
import { renderDirective } from "./directives";
import { collectHeadings, walkMarkdown, type MarkdownNode } from "./headings";
import type { Root, RootContent } from "hast";
export { sourceQuoteBoundaries } from "./whitespace/normalizeBlockquotes";
export {
  preserveSoftBreaks,
  preserveBlockSpacing,
} from "./whitespace/preserveWhitespace";

export function namespaceFootnotes(prefix: string) {
  return () => (tree: Root) => {
    function visit(node: RootContent) {
      if (node.type !== "element") return;
      if (node.properties.id === "footnote-label")
        node.properties.id = prefix + "footnote-label";
      const describedBy = node.properties.ariaDescribedBy;
      if (Array.isArray(describedBy)) {
        node.properties.ariaDescribedBy = describedBy.map((id) =>
          id === "footnote-label" ? prefix + id : id,
        );
      } else if (describedBy === "footnote-label") {
        node.properties.ariaDescribedBy = [prefix + "footnote-label"];
      }
      node.children.forEach(visit);
    }
    tree.children.forEach(visit);
  };
}

export function markdownTransforms(
  prefix: string,
  extensions: Partial<Record<MarkdownExtension, boolean>>,
) {
  return () => (tree: MarkdownNode) => {
    const headings: MarkdownHeading[] = collectHeadings(tree, prefix);
    walkMarkdown(tree, (node) => {
      if (extensions.directives !== false) renderDirective(node, headings);
      if (extensions.callouts !== false && node.type === "blockquote") {
        const first = node.children?.[0];
        const text = first?.children?.[0];
        const match =
          text?.type === "text" &&
          /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r\n|\r|\n|$)/i.exec(
            text.value ?? "",
          );
        if (match && text) {
          text.value = text.value?.slice(match[0].length);
          if (!text.value) first?.children?.shift();
          if (!first?.children?.length) node.children?.shift();
          node.data = {
            ...node.data,
            hProperties: { "data-md-callout": match[1].toLowerCase() },
          };
        }
      }
      if (node.type === "listItem" && typeof node.checked === "boolean") {
        node.data = {
          ...node.data,
          hProperties: { "data-md-task-line": node.position?.start.line ?? 0 },
        };
      }
      if (node.type === "code" && node.meta) {
        node.data = {
          ...node.data,
          hProperties: { ...(node.data?.hProperties as object | undefined), "data-md-meta": node.meta },
        };
      }
    });
  };
}
