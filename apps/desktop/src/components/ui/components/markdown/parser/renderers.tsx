"use client";
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";
import type { Components } from "react-markdown";
import type { Element, ElementContent } from "hast";
import type { MarkdownProps, MarkdownHeading } from "../types";
import { safeMarkdownUrl, allowedValue } from "./security";
import {
  MarkdownHeading as Heading,
  MarkdownParagraph,
  MarkdownLink,
  InlineCode,
  MarkdownInline,
  MarkdownRule,
} from "../typography/MarkdownTypography";
import {
  MarkdownList,
  MarkdownListItem,
  MarkdownTaskListItem,
  DefinitionList,
  DefinitionTerm,
  DefinitionDescription,
  Footnote,
  FootnoteReference,
} from "../lists/MarkdownLists";
import {
  MarkdownTable,
  MarkdownTableHead,
  MarkdownTableBody,
  MarkdownTableRow,
  MarkdownTableHeader,
  MarkdownTableCell,
} from "../tables/MarkdownTable";
import {
  MarkdownCallout,
  MarkdownBlockquote,
} from "../callouts/MarkdownCallout";
import { CodeBlock } from "../code/CodeBlock";
import {
  MarkdownImage,
  ImagePreview,
  Figure,
  FigureCaption,
  MarkdownVideo,
  MarkdownAudio,
  FileAttachment,
  LinkPreview,
} from "../media/MarkdownMedia";
import { InlineMath, MathBlock } from "../math/MarkdownMath";
import { Diagram } from "../../diagram/Diagram";
import {
  MarkdownTabs,
  MarkdownAccordion,
  MarkdownDetails,
  TableOfContents,
} from "../extensions/MarkdownNavigation";
import {
  MarkdownSteps,
  Timeline,
  FileTree,
  MarkdownCard,
  CardGroup,
  MarkdownBadge,
  KeyboardShortcut,
} from "../extensions/MarkdownStructure";
import {
  ComponentPreview,
  PropertyTable,
  APIReference,
} from "../extensions/MarkdownPreview";
import layout from "../Markdown.module.css";

type RenderOptions = Pick<
  MarkdownProps,
  | "codeOptions"
  | "showDiagramSource"
  | "tableOptions"
  | "taskListMode"
  | "onTaskChange"
  | "previews"
  | "extensions"
  | "preserveWhitespace"
  | "headingAnchors"
>;
export const MarkdownRenderContext = createContext<RenderOptions>({});
function flow(children: ReactNode) {
  return <div className={layout.flow}>{children}</div>;
}
type Child = ReactElement<{
  children?: ReactNode;
  node?: Element;
  [key: string]: unknown;
}>;
function elements(children: ReactNode): Child[] {
  return Children.toArray(children).filter(isValidElement) as Child[];
}
function attribute(node: Element | undefined, name: string): string {
  const camel = name.replace(/-([a-z])/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
  const value = node?.properties[name] ?? node?.properties[camel];
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}
function field(node: Element | undefined, name: string) {
  return attribute(node, "data-md-" + name);
}
function textOf(node: ElementContent | Element | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map(textOf).join("");
  return "";
}
function findTag(node: Element | undefined, tag: string): Element | undefined {
  if (!node) return undefined;
  if (node.tagName === tag) return node;
  for (const child of node.children) {
    if (child.type !== "element") continue;
    const found = findTag(child, tag);
    if (found) return found;
  }
}
function directTag(node: Element | undefined, tag: string) {
  return node?.children.find(
    (child): child is Element =>
      child.type === "element" && child.tagName === tag,
  );
}
function classNames(node: Element | undefined): string[] {
  const value: unknown = node?.properties.className;
  return Array.isArray(value)
    ? value.map(String)
    : typeof value === "string"
      ? value.split(/\s+/)
      : [];
}
const tones = ["neutral", "success", "warning", "danger"] as const;
const callouts = ["note", "tip", "important", "warning", "caution"] as const;
const cardVariants = ["default", "outline", "flat", "recessed"] as const;
const tabVariants = ["default", "line", "ghost"] as const;
function codeMeta(meta: string) {
  const filename = /(?:^|\s)filename=(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(
    meta,
  );
  const lines = /\{([\d,\s-]+)\}/.exec(meta)?.[1];
  const highlightLines: number[] = [];
  for (const range of lines?.split(",") ?? []) {
    const [first, last = first] = range.trim().split("-").map(Number);
    if (
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      first > 0 &&
      last >= first &&
      last - first <= 1000
    ) {
      for (let line = first; line <= last; line++) highlightLines.push(line);
    }
  }
  return {
    filename: filename?.[1] ?? filename?.[2] ?? filename?.[3],
    lineNumbers: /(?:^|\s)lineNumbers(?:\s|$)/.test(meta) || undefined,
    wrap: /(?:^|\s)wrap(?:\s|$)/.test(meta) || undefined,
    highlightLines: lines ? highlightLines : undefined,
  };
}
function renderFence(
  node: Element | undefined,
  children: ReactNode,
  options: RenderOptions,
) {
  const codeNode = directTag(node, "code");
  const language =
    classNames(codeNode)
      .find((name) => name.startsWith("language-"))
      ?.slice(9) ?? "text";
  const code = codeNode
    ? options.preserveWhitespace &&
      classNames(codeNode).includes("math-display")
      ? textOf(codeNode)
      : textOf(codeNode).replace(/\n$/, "")
    : textOf(node).replace(/\n$/, "");
  if (!codeNode) return <pre>{children}</pre>;
  const streaming = field(node, "streaming") === "true" || field(codeNode, "streaming") === "true";
  if (!streaming && language === "math" && options.extensions?.math !== false)
    return <MathBlock expression={code} />;
  if (
    !streaming && (language === "diagram" || language === "mermaid") &&
    options.extensions?.diagrams !== false
  )
    return <Diagram source={code} showSource={options.showDiagramSource} />;
  if (!streaming && language === "filetree" && options.extensions?.directives !== false)
    return <FileTree tree={code} />;
  const parsed = codeMeta(field(codeNode, "meta") || field(node, "meta"));
  return (
    <CodeBlock
      {...options.codeOptions}
      code={code}
      language={language}
      streaming={streaming}
      highlight={streaming ? false : options.codeOptions?.highlight}
      filename={parsed.filename}
      lineNumbers={parsed.lineNumbers ?? options.codeOptions?.lineNumbers}
      wrap={parsed.wrap ?? options.codeOptions?.wrap}
      highlightLines={
        parsed.highlightLines ?? options.codeOptions?.highlightLines
      }
    />
  );
}
function renderTable(children: ReactNode, options: RenderOptions) {
  const childrenArray = elements(children);
  const head = childrenArray.find(
    (child) => child.type === "thead" || child.props.node?.tagName === "thead",
  );
  const body = childrenArray.find(
    (child) => child.type === "tbody" || child.props.node?.tagName === "tbody",
  );
  const cells = elements(elements(head?.props.children)[0]?.props.children);
  if (!cells.length) return <table>{children}</table>;
  const columns = cells.map((cell, index) => {
    const style = cell.props.style as { textAlign?: string } | undefined;
    const align =
      style?.textAlign ?? cell.props.align ?? cell.props.node?.properties.align;
    return (
      <span
        key={index}
        style={{
          display: "block",
          textAlign: allowedValue(
            typeof align === "string" ? align : undefined,
            ["left", "center", "right", "start", "end"] as const,
            options.tableOptions?.cellAlign ?? "start",
          ),
        }}
      >
        {cell.props.children}
      </span>
    );
  });
  return (
    <MarkdownTable {...options.tableOptions} columns={columns}>
      {body?.props.children}
    </MarkdownTable>
  );
}
function directiveChildren(children: ReactNode, names: string[]) {
  return elements(children).filter((child) =>
    names.includes(
      field(child.props.node, "kind") ||
        String(child.props["data-md-kind"] ?? ""),
    ),
  );
}
function childLabel(child: Child, fallback: string) {
  return (
    field(child.props.node, "label") ||
    field(child.props.node, "title") ||
    String(child.props["data-md-label"] || fallback)
  );
}
function renderDirective(
  node: Element | undefined,
  children: ReactNode,
  options: RenderOptions,
  inline = false,
): ReactNode {
  const kind = field(node, "kind");
  const label = field(node, "label");
  const attr = (key: string) => field(node, key);
  switch (kind) {
    case "badge":
      return (
        <MarkdownBadge
          tone={allowedValue(attr("tone"), tones, "neutral")}
          variant={allowedValue(
            attr("variant"),
            ["soft", "solid", "outline", "ghost"] as const,
            "soft",
          )}
        >
          {children}
        </MarkdownBadge>
      );
    case "kbd":
      return (
        <KeyboardShortcut
          keys={label
            .split("+")
            .map((key) => key.trim())
            .filter(Boolean)}
        />
      );
    case "highlight":
      return <MarkdownInline kind="mark">{children}</MarkdownInline>;
    case "underline":
      return <MarkdownInline kind="u">{children}</MarkdownInline>;
    case "sup":
      return <MarkdownInline kind="sup">{children}</MarkdownInline>;
    case "sub":
      return <MarkdownInline kind="sub">{children}</MarkdownInline>;
    case "abbr":
      return (
        <MarkdownInline kind="abbr" title={attr("title")}>
          {children}
        </MarkdownInline>
      );
    case "tabs":
      return (
        <MarkdownTabs
          label={label || "Tabbed content"}
          variant={allowedValue(attr("variant"), tabVariants, "line")}
          items={directiveChildren(children, ["tab"]).map((child, i) => ({
            value: String(i),
            label: childLabel(child, "Tab " + (i + 1)),
            content: flow(child.props.children),
          }))}
        />
      );
    case "details":
      return (
        <MarkdownDetails
          title={label || attr("title") || "Details"}
          defaultOpen={attr("open") === "true"}
        >
          {flow(children)}
        </MarkdownDetails>
      );
    case "accordion":
      return (
        <MarkdownAccordion
          items={directiveChildren(children, ["section"]).map((child, i) => ({
            id: String(i),
            title: childLabel(child, "Section " + (i + 1)),
            content: flow(child.props.children),
          }))}
        />
      );
    case "steps":
    case "timeline": {
      const Tag = kind === "steps" ? MarkdownSteps : Timeline;
      return (
        <Tag
          items={directiveChildren(children, ["step", "event"]).map(
            (child, i) => ({
              title: childLabel(child, "Step " + (i + 1)),
              date: field(child.props.node, "date") || undefined,
              content: flow(child.props.children),
            }),
          )}
        />
      );
    }
    case "cards":
      return <CardGroup>{children}</CardGroup>;
    case "card":
      return (
        <MarkdownCard
          variant={allowedValue(attr("variant"), cardVariants, "default")}
        >
          {flow(
            <>
              {label && <strong>{label}</strong>}
              {children}
            </>,
          )}
        </MarkdownCard>
      );
    case "figure":
      return (
        <Figure>
          {children}
          {(attr("caption") || label) && (
            <FigureCaption>{attr("caption") || label}</FigureCaption>
          )}
        </Figure>
      );
    case "image":
      return <ImagePreview src={attr("src")} alt={attr("alt") || label} />;
    case "video":
      return (
        <MarkdownVideo
          src={attr("src")}
          poster={attr("poster")}
          aria-label={label || "Video"}
        />
      );
    case "audio":
      return <MarkdownAudio src={attr("src")} aria-label={label || "Audio"} />;
    case "attachment":
      return inline ? (
        <MarkdownLink href={attr("href")} download>
          {label || attr("filename")}
        </MarkdownLink>
      ) : (
        <FileAttachment
          href={attr("href")}
          filename={attr("filename") || label || "Attachment"}
          description={attr("description")}
        />
      );
    case "link-preview":
      return inline ? (
        <MarkdownLink href={attr("href")}>{label}</MarkdownLink>
      ) : (
        <LinkPreview
          href={attr("href")}
          title={label || attr("title") || "Link"}
          image={attr("src") || undefined}
          description={attr("description")}
        />
      );
    case "preview": {
      const name = attr("name");
      const registered =
        options.previews && Object.hasOwn(options.previews, name)
          ? options.previews[name]
          : undefined;
      if (registered === undefined)
        return (
          <MarkdownCallout type="note" title="Preview unavailable">
            {children}
          </MarkdownCallout>
        );
      const code = findTag(node, "code");
      return (
        <ComponentPreview
          preview={registered}
          code={code ? textOf(code).replace(/\n$/, "") : undefined}
        />
      );
    }
    case "api":
    case "properties": {
      const Tag = kind === "api" ? APIReference : PropertyTable;
      const properties = directiveChildren(children, ["property"]).map(
        (child) => ({
          name: childLabel(child, ""),
          type: field(child.props.node, "type") || "unknown",
          defaultValue: field(child.props.node, "default") || undefined,
          required: field(child.props.node, "required") === "true",
          description:
            field(child.props.node, "description") || child.props.children,
        }),
      );
      return properties.length ? (
        <Tag properties={properties} />
      ) : (
        <div>{children}</div>
      );
    }
    case "toc": {
      let headings: MarkdownHeading[] = [];
      try {
        headings = JSON.parse(attr("headings"));
      } catch {
        /* internally generated metadata only */
      }
      return <TableOfContents headings={headings} />;
    }
    case "definitions":
      return options.extensions?.definitions === false ? (
        <div>{children}</div>
      ) : (
        <DefinitionList>{children}</DefinitionList>
      );
    case "term":
      return options.extensions?.definitions === false ? (
        <div>{label || children}</div>
      ) : (
        <DefinitionTerm style={sourceMargin(node)}>
          {label || children}
        </DefinitionTerm>
      );
    case "description":
      return options.extensions?.definitions === false ? (
        <div>{children}</div>
      ) : (
        <DefinitionDescription style={sourceMargin(node)}>
          {children}
        </DefinitionDescription>
      );
    case "callout":
      return options.extensions?.callouts === false ? (
        <MarkdownBlockquote>{children}</MarkdownBlockquote>
      ) : (
        <MarkdownCallout
          type={allowedValue(attr("type"), callouts, "note")}
          title={label || attr("title") || undefined}
        >
          {flow(children)}
        </MarkdownCallout>
      );
    default:
      return inline ? <span>{children}</span> : <div>{children}</div>;
  }
  function sourceMargin(node: Element | undefined) {
    const count = Number(field(node, "blank-before"));
    return count > 0 && Number.isSafeInteger(count)
      ? { marginBlockStart: count + "lh" }
      : undefined;
  }
}
export const markdownRenderers: Components = {
  h1: function H1({ node, ...props }) { return <Heading {...props} level={1} anchor={useContext(MarkdownRenderContext).headingAnchors !== false} />; },
  h2: function H2({ node, ...props }) { return <Heading {...props} level={2} anchor={useContext(MarkdownRenderContext).headingAnchors !== false && !classNames(node).includes("sr-only")} />; },
  h3: function H3({ node, ...props }) { return <Heading {...props} level={3} anchor={useContext(MarkdownRenderContext).headingAnchors !== false} />; },
  h4: function H4({ node, ...props }) { return <Heading {...props} level={4} anchor={useContext(MarkdownRenderContext).headingAnchors !== false} />; },
  h5: function H5({ node, ...props }) { return <Heading {...props} level={5} anchor={useContext(MarkdownRenderContext).headingAnchors !== false} />; },
  h6: function H6({ node, ...props }) { return <Heading {...props} level={6} anchor={useContext(MarkdownRenderContext).headingAnchors !== false} />; },
  p: ({ node, ...props }) => <MarkdownParagraph {...props} />,
  a: ({ node, ...props }) => <MarkdownLink {...props} />,
  hr: () => <MarkdownRule />,
  img: ({ node, ...props }) => <MarkdownImage {...props} />,
  pre: function Fence({ node, children }) {
    return renderFence(node, children, useContext(MarkdownRenderContext));
  },
  code: function Code({ node, children, ...props }) {
    const options = useContext(MarkdownRenderContext);
    return classNames(node).includes("math-inline") &&
      options.extensions?.math !== false ? (
      <InlineMath expression={textOf(node)} />
    ) : (
      <InlineCode {...props}>{children}</InlineCode>
    );
  },
  blockquote: ({ node, children, ...props }) =>
    field(node, "callout") ? (
      <MarkdownCallout
        type={allowedValue(field(node, "callout"), callouts, "note")}
      >
        {flow(children)}
      </MarkdownCallout>
    ) : (
      <MarkdownBlockquote {...props}>{children}</MarkdownBlockquote>
    ),
  ul: ({ node, ...props }) => <MarkdownList {...props} />,
  ol: ({ node, start, ...props }) => (
    <MarkdownList {...props} ordered start={start} />
  ),
  li: function ListItem({ node, children, ...props }) {
    const options = useContext(MarkdownRenderContext);
    const checkbox = findTag(node, "input");
    const line = Number(field(node, "task-line"));
    if (line && checkbox?.properties.type === "checkbox") {
      const label = node?.children
        .filter(
          (child) =>
            child.type !== "element" || !["ul", "ol"].includes(child.tagName),
        )
        .map(textOf)
        .join("")
        .trim();
      return (
        <MarkdownTaskListItem
          style={props.style}
          data-md-blank-before={field(node, "blank-before") || undefined}
          checked={Boolean(checkbox.properties.checked)}
          taskLabel={label}
          onCheckedChange={
            options.taskListMode === "interactive" && options.onTaskChange
              ? (checked) => options.onTaskChange?.({ line, checked })
              : undefined
          }
        >
          {children}
        </MarkdownTaskListItem>
      );
    }
    return <MarkdownListItem {...props}>{children}</MarkdownListItem>;
  },
  input: () => null,
  table: function TableRenderer({ children }) {
    return renderTable(children, useContext(MarkdownRenderContext));
  },
  thead: ({ node, ...props }) => <MarkdownTableHead {...props} />,
  tbody: ({ node, ...props }) => <MarkdownTableBody {...props} />,
  tr: ({ node, ...props }) => <MarkdownTableRow {...props} />,
  th: ({ node, ...props }) => <MarkdownTableHeader {...props} />,
  td: ({ node, ...props }) => <MarkdownTableCell {...props} />,
  section: ({ node, ...props }) =>
    node?.properties.dataFootnotes !== undefined ||
    node?.properties["data-footnotes"] !== undefined ? (
      <Footnote {...props} />
    ) : (
      <section {...props} />
    ),
  sup: ({ node, ...props }) => <FootnoteReference {...props} />,
  div: function BlockDirective({ node, children, ...props }) {
    const options = useContext(MarkdownRenderContext);
    return field(node, "kind") ? (
      renderDirective(node, children, options)
    ) : (
      <div {...props}>{children}</div>
    );
  },
  span: function InlineDirective({ node, children, ...props }) {
    const options = useContext(MarkdownRenderContext);
    return field(node, "kind") ? (
      renderDirective(node, children, options, true)
    ) : (
      <span {...props}>{children}</span>
    );
  },
};
