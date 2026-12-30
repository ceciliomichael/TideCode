"use client";
import "../../../utilities/focusModality";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { IconButton } from "../../button/Button";
import { Tooltip } from "../../tooltip/Tooltip";
import { Tabs } from "../../tabs/Tabs";
import { cx } from "../../../utilities/classes";
import type { ElementProps } from "../../../utilities/types";
import type { HighlightLines, HighlightToken } from "./highlight";
import { getCodeLanguageInfo, resolveCodeLanguage } from "./language";
import { TooltipLabel } from "../../tooltip/internal/TooltipLabel";
import { MonacoCodeView } from "./MonacoCodeView";
import s from "./CodeBlock.module.css";

export interface CodeCopyProps
  extends Omit<ElementProps<"button">, "children" | "type"> {
  code: string;
}
export function CodeCopy({ code, onClick, ...props }: CodeCopyProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  const label =
    status === "copied"
      ? "Copied"
      : status === "error"
        ? "Copy unavailable"
        : "Copy code";
  return (
    <Tooltip
      content={label}
      feedback={status !== "idle"}
      onDismiss={() => setStatus("idle")}
    >
      <IconButton
        {...props}
        label={label}
        size="sm"
        variant="ghost"
        onClick={async (event) => {
          onClick?.(event);
          if (event.defaultPrevented) return;
          try {
            await navigator.clipboard.writeText(code);
            setStatus("copied");
          } catch {
            setStatus("error");
          }
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="var(--ss-stroke-width, 1.5px)"
          aria-hidden="true"
        >
          {status === "copied" ? (
            <path d="m3 8 3 3 7-7" />
          ) : (
            <>
              <rect x="5" y="5" width="8" height="9" rx="2" />
              <path d="M10 3H4a2 2 0 0 0-2 2v6" />
            </>
          )}
        </svg>
      </IconButton>
    </Tooltip>
  );
}
export interface CodeHeaderProps extends ElementProps<"div"> {
  language?: string;
  filename?: string;
  code: string;
  copy?: boolean;
}

const fallbackGlyphs: Record<string, string> = {
  sql: "M4 5a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0",
  diff: "M4 6h8M8 2v8M12 18h8",
  csharp: "M10 6a5 5 0 1 0 0 12M15 5l-2 14M20 5l-2 14M12 10h10M11 15h10",
};

export function CodeLanguageIcon({
  info,
}: {
  info: ReturnType<typeof getCodeLanguageInfo>;
}) {
  const glyph = Object.hasOwn(fallbackGlyphs, info.iconLanguage)
    ? fallbackGlyphs[info.iconLanguage]
    : "M14 3H5v18h14V8zM14 3v6h5M10 12l-3 3 3 3M14 12l3 3-3 3";
  return (
    <span
      className={s.languageIcon}
      data-language-icon={info.iconLanguage}
      style={
        {
          "--ss-code-icon-light": info.color,
          "--ss-code-icon-dark": info.darkColor,
        } as CSSProperties
      }
      aria-hidden="true"
    >
      {info.icon ? (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
          <path d={info.icon} />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="var(--ss-stroke-width, 1.5px)"
          strokeLinecap="round"
          strokeLinejoin="round"
          focusable="false"
        >
          <path d={glyph} />
        </svg>
      )}
    </span>
  );
}

export function CodeHeader({
  language,
  filename,
  code,
  copy = true,
  className,
  children,
  ...props
}: CodeHeaderProps) {
  const info = getCodeLanguageInfo(language, filename);
  return (
    <div {...props} className={cx(s.header, className)}>
      <CodeLanguageIcon info={info} />
      <TooltipLabel className={s.filename} hint={filename || info.label}>
        {filename || info.label}
      </TooltipLabel>
      {children}
      {copy && <CodeCopy code={code} />}
    </div>
  );
}
export interface CodeLineProps extends ElementProps<"span"> {
  number?: number;
  tokens: HighlightToken[];
  highlighted?: boolean;
  diff?: "added" | "removed";
}
export function CodeLine({
  number,
  tokens,
  highlighted,
  diff,
  className,
  ...props
}: CodeLineProps) {
  return (
    <span
      {...props}
      className={cx(s.line, className)}
      data-highlighted={highlighted || undefined}
      data-diff={diff}
    >
      {number !== undefined && (
        <span aria-hidden="true" className={s.number}>
          {number}
        </span>
      )}
      <span className={s.lineText}>
        {tokens.map((token, i) => (
          <span
            key={i}
            className={s.token}
            style={
              {
                "--ss-code-light": token.light,
                "--ss-code-dark": token.dark,
              } as CSSProperties
            }
          >
            {token.content}
          </span>
        ))}
      </span>
    </span>
  );
}
export interface CodeBlockProps extends Omit<ElementProps<"div">, "children"> {
  code: string;
  language?: string;
  filename?: string;
  lineNumbers?: boolean;
  highlightLines?: readonly number[];
  diff?: boolean;
  wrap?: boolean;
  showHeader?: boolean;
  copy?: boolean;
  highlight?: boolean;
  maxHeight?: number;
  /** Keep an unfinished fence in its lightweight text surface. */
  streaming?: boolean;
  /** Read-only chat snippets do not need a Monaco instance or language worker. */
  lightweight?: boolean;
}
function PendingCode({
  code,
  language: resolvedLanguage = "text",
  filename,
  lineNumbers = false,
  highlightLines = [],
  diff = false,
  highlight = true,
  maxHeight = 480,
  lightweight = false,
}: CodeBlockProps) {
  const pre = useRef<HTMLPreElement>(null);
  const [near, setNear] = useState(!lightweight);
  useEffect(() => {
    if (!lightweight || !pre.current || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const observer = new IntersectionObserver(entries => setNear(entries.some(entry => entry.isIntersecting)), { rootMargin: "600px" });
    observer.observe(pre.current);
    return () => observer.disconnect();
  }, [lightweight]);
  const [result, setResult] = useState<{
    code: string;
    language: string;
    lines: HighlightLines | null;
  } | null>(null);
  useEffect(() => {
    let active = true;
    if (!near) { setResult(null); return; }
    if (highlight && resolvedLanguage !== "text") {
      import("./highlight")
        .then((module) => module.highlightCode(code, resolvedLanguage))
        .then((lines) => {
          if (active) setResult({ code, language: resolvedLanguage, lines });
        })
        .catch(() => {
          /* Plain text is always visible. */
        });
    }
    return () => {
      active = false;
    };
  }, [code, resolvedLanguage, highlight, near]);
  const lines =
    highlight &&
    result?.code === code &&
    result.language === resolvedLanguage &&
    result.lines
      ? result.lines
      : code.split("\n").map((content) => [{ content }]);
  return (
    <pre
      ref={pre}
      className={s.pre}
      tabIndex={0}
      aria-label={filename || resolvedLanguage + " code"}
      style={{ maxHeight }}
    >
      <code
        style={
          {
            "--ss-code-gutter":
              Math.max(2.4, String(lines.length).length) + "ch",
          } as CSSProperties
        }
      >
        {lines.map((tokens, i) => {
          const text = tokens.map((token) => token.content).join("");
          const change =
            diff || resolvedLanguage === "diff"
              ? text.startsWith("+") && !text.startsWith("+++")
                ? "added"
                : text.startsWith("-") && !text.startsWith("---")
                  ? "removed"
                  : undefined
              : undefined;
          return (
            <Fragment key={i}>
              <CodeLine
                number={lineNumbers ? i + 1 : undefined}
                highlighted={highlightLines.includes(i + 1)}
                diff={change}
                tokens={tokens}
              />
              {i < lines.length - 1 ? "\n" : null}
            </Fragment>
          );
        })}
      </code>
    </pre>
  );
}
export function CodeBlock({
  code,
  language = "text",
  filename,
  lineNumbers = false,
  highlightLines = [],
  diff = false,
  wrap = false,
  showHeader = true,
  copy = true,
  highlight = true,
  maxHeight = 480,
  lightweight = false,
  streaming = false,
  className,
  ...props
}: CodeBlockProps) {
  const [wrapChoice, setWrapChoice] = useState<{
    initial: boolean;
    enabled: boolean;
  }>();
  const wrapped = wrapChoice?.initial === wrap ? wrapChoice.enabled : wrap;
  const actions = copy && (
    <div className={s.actions}>
      <Tooltip content="Word wrap">
        <IconButton
          label="Word wrap"
          size="sm"
          variant="ghost"
          aria-pressed={wrapped}
          className={s.wrapButton}
          onClick={() => setWrapChoice({ initial: wrap, enabled: !wrapped })}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="var(--ss-stroke-width, 1.5px)"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 6h18M3 12h14a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 18h5" />
          </svg>
        </IconButton>
      </Tooltip>
      <CodeCopy code={code} />
    </div>
  );
  const resolvedLanguage = resolveCodeLanguage(language, filename);
  const limit = Number.isFinite(maxHeight) ? Math.max(40, maxHeight) : 480;
  // For exceptionally large fences retain Monaco's virtualized viewport rather
  // than mounting thousands of spans. Typical snippets need only static text.
  const large = code.length > 24_576 || code.split("\n").length > 200;
  const staticViewer = streaming || (lightweight && !large);
  const source = large ? <pre className={s.pre} data-raw-code tabIndex={0} style={{ maxHeight: limit }} aria-label={filename || resolvedLanguage + " code"}><code>{code}</code></pre> : <PendingCode
    code={code} language={resolvedLanguage} filename={filename}
    lineNumbers={lineNumbers} highlightLines={highlightLines} diff={diff}
    highlight={highlight} maxHeight={limit} lightweight={staticViewer}
  />;
  return (
    <div
      {...props}
      className={cx(s.block, className)}
      data-wrap={wrapped || undefined}
      data-copy-only={(!showHeader && copy) || undefined}
      data-code-block=""
      data-ss-scrollbar-host=""
    >
      {showHeader ? (
        <CodeHeader
          code={code}
          filename={filename}
          language={resolvedLanguage}
          copy={false}
        >
          {actions}
        </CodeHeader>
      ) : (
        copy && <div className={s.copyOnly}>{actions}</div>
      )}
      {staticViewer ? <div className={s.viewer} data-viewer-status="ready" data-code-viewer="static">{source}</div> : (
        <MonacoCodeView
          code={code}
          language={resolvedLanguage}
          label={filename || resolvedLanguage + " code"}
          lineNumbers={lineNumbers}
          highlightLines={highlightLines}
          diff={diff || resolvedLanguage === "diff"}
          wrap={wrapped}
          highlight={highlight}
          maxHeight={limit}
          releaseOffscreen={lightweight}
        >{source}</MonacoCodeView>
      )}
    </div>
  );
}
export interface CodePreviewProps extends CodeBlockProps {
  preview: ReactNode;
}
export function CodePreview({ preview, ...props }: CodePreviewProps) {
  return (
    <Tabs
      label="Code preview"
      variant="line"
      items={[
        { value: "preview", label: "Preview", content: preview },
        { value: "code", label: "Code", content: <CodeBlock {...props} /> },
      ]}
    />
  );
}
