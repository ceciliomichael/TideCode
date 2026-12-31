import type { ReactNode } from "react";
import type { Components } from "react-markdown";
import type { ElementProps } from "../../utilities/types";
import type { TableProps } from "../table/Table";
import type { CodeBlockProps } from "./code/CodeBlock";

export type MarkdownExtension =
  | "directives"
  | "math"
  | "diagrams"
  | "callouts"
  | "definitions";
export interface MarkdownHeading {
  id: string;
  depth: number;
  text: string;
}
export interface MarkdownTaskChange {
  line: number;
  checked: boolean;
}
export interface MarkdownProps
  extends Omit<ElementProps<"div">, "children" | "content"> {
  content: string;
  size?: "sm" | "md" | "lg";
  variant?: "default" | "compact";
  /** Preserve editor line breaks and authored blank lines, with explicit quote depths. */
  preserveWhitespace?: boolean;
  /** Treat incomplete syntax at the trailing stream boundary as provisional. */
  streaming?: boolean;
  /** Set false for conversation headings without section-link buttons. */
  headingAnchors?: boolean;
  components?: Components;
  extensions?: Partial<Record<MarkdownExtension, boolean>>;
  codeOptions?: Omit<CodeBlockProps, "code" | "language" | "filename" | "ref">;
  /** Set false to omit the Source toggle from rendered diagrams. */
  showDiagramSource?: boolean;
  tableOptions?: Pick<TableProps, "variant" | "density" | "cellAlign">;
  taskListMode?: "readonly" | "interactive";
  onTaskChange?: (change: MarkdownTaskChange) => void;
  previews?: Readonly<Record<string, ReactNode>>;
  idPrefix?: string;
}
