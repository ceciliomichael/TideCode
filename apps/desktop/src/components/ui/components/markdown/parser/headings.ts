import type { MarkdownHeading } from "../types";
export interface MarkdownNode {
  type: string;
  value?: string;
  name?: string;
  depth?: number;
  lang?: string | null;
  meta?: string | null;
  attributes?: Record<string, string | null> | null;
  children?: MarkdownNode[];
  position?: {
    start: { line: number; column: number; offset?: number };
    end: { line: number; column: number; offset?: number };
  };
  data?: Record<string, unknown>;
  checked?: boolean | null;
  spread?: boolean;
  url?: string;
  alt?: string | null;
}
export function walkMarkdown(
  node: MarkdownNode,
  visit: (node: MarkdownNode) => void,
) {
  visit(node);
  node.children?.forEach((child) => walkMarkdown(child, visit));
}
export function nodeText(node: MarkdownNode): string {
  return node.value ?? node.alt ?? node.children?.map(nodeText).join("") ?? "";
}
export function slug(value: string) {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s+/g, "-") || "section"
  );
}
export function collectHeadings(
  root: MarkdownNode,
  prefix: string,
): MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  const used = new Set<string>();
  walkMarkdown(root, (node) => {
    if (node.type !== "heading") return;
    const text = nodeText(node);
    const base = prefix + slug(text);
    let id = base;
    for (let count = 2; used.has(id); count++) id = base + "-" + count;
    used.add(id);
    node.data = { ...node.data, hProperties: { id } };
    headings.push({ id, text, depth: node.depth ?? 1 });
  });
  // Local authored anchors follow the same document namespace.
  walkMarkdown(root, (node) => {
    if (node.type === "link" && node.url?.startsWith("#")) {
      const target = node.url.slice(1);
      const heading = headings.find((item) => item.id === prefix + target);
      if (heading) node.url = "#" + heading.id;
    }
  });
  return headings;
}
