import { nodeText, type MarkdownNode } from "./headings";
import type { MarkdownHeading } from "../types";

const inline = new Set([
  "badge",
  "kbd",
  "highlight",
  "underline",
  "sup",
  "sub",
  "abbr",
  "link-preview",
  "attachment",
]);
const blocks = new Set([
  "tabs",
  "tab",
  "details",
  "accordion",
  "section",
  "steps",
  "step",
  "timeline",
  "event",
  "cards",
  "card",
  "figure",
  "image",
  "video",
  "audio",
  "attachment",
  "link-preview",
  "preview",
  "api",
  "properties",
  "property",
  "toc",
  "definitions",
  "term",
  "description",
  "callout",
]);
const attributes = [
  "title",
  "tone",
  "type",
  "variant",
  "src",
  "href",
  "alt",
  "caption",
  "poster",
  "name",
  "size",
  "date",
  "description",
  "filename",
  "open",
  "default",
  "required",
];
export function renderDirective(
  node: MarkdownNode,
  headings: MarkdownHeading[],
) {
  if (
    !["textDirective", "leafDirective", "containerDirective"].includes(
      node.type,
    )
  )
    return;
  const name = node.name ?? "";
  const isInline = node.type === "textDirective";
  if (!(isInline ? inline : blocks).has(name)) {
    node.data = { ...node.data, hName: isInline ? "span" : "div" };
    return;
  }
  let label = "";
  const first = node.children?.[0];
  if (first?.data?.directiveLabel) {
    label = nodeText(first);
    node.children = node.children?.slice(1);
  } else if (node.type !== "containerDirective") label = nodeText(node);
  const props: Record<string, string> = {
    "data-md-kind": name,
    "data-md-label": label,
  };
  for (const key of attributes) {
    const value = node.attributes?.[key];
    if (typeof value === "string" && value.length <= 2048)
      props["data-md-" + key] = value;
  }
  if (name === "toc") props["data-md-headings"] = JSON.stringify(headings);
  node.data = {
    ...node.data,
    hName: isInline ? "span" : "div",
    hProperties: props,
  };
}
