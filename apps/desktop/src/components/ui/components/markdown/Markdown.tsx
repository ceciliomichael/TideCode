"use client";
import "../../utilities/focusModality";
import { useId } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import { cx } from "../../utilities/classes";
import {
  markdownTransforms,
  namespaceFootnotes,
  sourceQuoteBoundaries,
  preserveSoftBreaks,
  preserveBlockSpacing,
} from "./parser/plugins";
import { streamingMarkdown } from "./parser/streaming";
import { markdownRenderers, MarkdownRenderContext } from "./parser/renderers";
import { safeMarkdownUrl } from "./parser/security";
import type { MarkdownProps } from "./types";
import s from "./Markdown.module.css";
export type {
  MarkdownProps,
  MarkdownTaskChange,
  MarkdownExtension,
  MarkdownHeading as MarkdownHeadingInfo,
} from "./types";

export function Markdown({
  content,
  size = "md",
  variant = "default",
  preserveWhitespace = false,
  streaming = false,
  headingAnchors = true,
  components,
  extensions = {},
  codeOptions,
  showDiagramSource,
  tableOptions,
  taskListMode,
  onTaskChange,
  previews,
  idPrefix,
  className,
  ...props
}: MarkdownProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const prefix =
    (idPrefix?.replace(/[^a-zA-Z0-9_-]/g, "-") || "ss-md-" + id) + "-";
  const plugins: NonNullable<Options["remarkPlugins"]> = [remarkGfm];
  if (extensions.directives !== false) plugins.push(remarkDirective);
  if (extensions.math !== false) plugins.push(remarkMath);
  const headingPrefix = prefix + "h-";
  const footnotePrefix = prefix + "f-";
  if (preserveWhitespace) plugins.push(sourceQuoteBoundaries(content));
  if (streaming) plugins.push(streamingMarkdown(content));
  plugins.push(markdownTransforms(headingPrefix, extensions));
  if (preserveWhitespace) plugins.push(preserveSoftBreaks);
  const rehypePlugins: NonNullable<Options["rehypePlugins"]> = [
    namespaceFootnotes(footnotePrefix),
  ];
  if (preserveWhitespace) rehypePlugins.push(preserveBlockSpacing(content));
  return (
    <div
      {...props}
      className={cx(s.markdown, className)}
      data-size={size}
      data-variant={variant}
      data-preserve-whitespace={preserveWhitespace || undefined}
      data-markdown-streaming={streaming || undefined}
    >
      <MarkdownRenderContext.Provider
        value={{
          extensions,
          codeOptions,
          showDiagramSource,
          tableOptions,
          taskListMode,
          onTaskChange,
          previews,
          preserveWhitespace,
          headingAnchors,
        }}
      >
        <ReactMarkdown
          remarkPlugins={plugins}
          rehypePlugins={rehypePlugins}
          remarkRehypeOptions={{
            clobberPrefix: footnotePrefix,
            footnoteLabelProperties: { className: ["sr-only"] },
          }}
          skipHtml
          urlTransform={(url, key) => safeMarkdownUrl(url, key === "src") ?? ""}
          components={{ ...markdownRenderers, ...components }}
        >
          {content}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  );
}
export * from "./typography/MarkdownTypography";
export * from "./lists/MarkdownLists";
export * from "./code/CodeBlock";
export * from "./tables/MarkdownTable";
export * from "./callouts/MarkdownCallout";
export * from "./media/MarkdownMedia";
export * from "./math/MarkdownMath";
export { Diagram, DiagramPreview, DiagramSource } from "../diagram/Diagram";
export type {
  DiagramProps,
  DiagramPreviewProps,
  DiagramSourceProps,
} from "../diagram/Diagram";
export * from "./extensions/index";
