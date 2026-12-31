"use client";
import { useEffect, useState } from "react";
import { cx } from "../../../utilities/classes";
import type { ElementProps } from "../../../utilities/types";
import { TooltipLabel } from "../../tooltip/internal/TooltipLabel";
import s from "./MarkdownMath.module.css";
export interface MarkdownMathProps
  extends Omit<ElementProps<"span">, "children"> {
  expression: string;
  display?: boolean;
}
export function MarkdownMath({
  expression,
  display = false,
  className,
  ...props
}: MarkdownMathProps) {
  const [result, setResult] = useState<{
    expression: string;
    display: boolean;
    html?: string;
    failed?: boolean;
  }>();
  useEffect(() => {
    let current = true;
    if (expression.length > 10000) {
      setResult({ expression, display, failed: true });
      return;
    }
    Promise.all([import("katex"), import("katex/dist/katex.min.css")])
      .then(([{ default: katex }]) => {
        const html = katex.renderToString(expression, {
          displayMode: display,
          throwOnError: true,
          trust: false,
          strict: "error",
          maxExpand: 500,
          maxSize: 20,
          output: "htmlAndMathml",
        });
        if (current) setResult({ expression, display, html });
      })
      .catch(() => {
        if (current) setResult({ expression, display, failed: true });
      });
    return () => {
      current = false;
    };
  }, [expression, display]);
  const match =
    result?.expression === expression && result.display === display
      ? result
      : undefined;
  return (
    <span
      {...props}
      className={cx(s.math, className)}
      data-display={display || undefined}
      data-error={match?.failed || undefined}
    >
      {match?.html ? (
        <span dangerouslySetInnerHTML={{ __html: match.html }} />
      ) : (
        <TooltipLabel
          hint={match?.failed ? "Unable to render equation" : undefined}
          always
          tabIndex={match?.failed ? 0 : undefined}
          aria-description={
            match?.failed ? "Unable to render equation" : undefined
          }
        >
          {expression}
        </TooltipLabel>
      )}
    </span>
  );
}
export type InlineMathProps = Omit<MarkdownMathProps, "display">;
export function InlineMath(props: InlineMathProps) {
  return <MarkdownMath {...props} />;
}
export type MathBlockProps = InlineMathProps;
export function MathBlock(props: MathBlockProps) {
  return <MarkdownMath {...props} display />;
}
