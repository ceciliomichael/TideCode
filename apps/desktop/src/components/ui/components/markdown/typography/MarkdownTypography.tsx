"use client";
import "../../../utilities/focusModality";
import { useEffect, useState, type ReactNode } from "react";
import { cx } from "../../../utilities/classes";
import type { ElementProps } from "../../../utilities/types";
import { Separator } from "../../separator/Separator";
import { IconButton } from "../../button/Button";
import { Tooltip } from "../../tooltip/Tooltip";
import { TooltipLabel } from "../../tooltip/internal/TooltipLabel";
import { safeMarkdownUrl } from "../parser/security";
import s from "./MarkdownTypography.module.css";
export interface MarkdownHeadingProps extends ElementProps<"h2"> {
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  anchor?: boolean;
}
export function MarkdownHeading({
  level = 2,
  anchor = true,
  children,
  id,
  className,
  ...props
}: MarkdownHeadingProps) {
  const Tag = ("h" + level) as "h2";
  return (
    <Tag
      {...props}
      id={id}
      className={cx(s.heading, className)}
      data-level={level}
    >
      <span className={s.headingText}>{children}</span>
      {anchor && id && <HeadingAnchor target={id} />}
    </Tag>
  );
}
export interface HeadingAnchorProps
  extends ElementProps<"button", "children" | "type"> {
  target: string;
}
export function HeadingAnchor({
  target,
  className,
  onClick,
  title,
  ...props
}: HeadingAnchorProps) {
  const idle = title || "Copy section link";
  const [feedback, setFeedback] = useState<string | null>(null);
  const status = feedback ?? idle;
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 1800);
    return () => clearTimeout(timer);
  }, [feedback]);
  return (
    <Tooltip
      content={status}
      feedback={!!feedback}
      onDismiss={() => setFeedback(null)}
    >
      <IconButton
        {...props}
        label={status}
        size="sm"
        variant="ghost"
        className={cx(s.anchor, className)}
        onClick={async (event) => {
          onClick?.(event);
          if (event.defaultPrevented) return;
          const url = new URL(window.location.href);
          url.hash = target;
          try {
            await navigator.clipboard.writeText(url.href);
            setFeedback("Link copied");
          } catch {
            setFeedback("Copy unavailable");
          }
        }}
      >
        <svg
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="var(--ss-stroke-width, 1.5px)"
          aria-hidden="true"
        >
          <path
            d="M6 10l4-4M5 11l-1 1a2.8 2.8 0 0 1-4-4l4-4a2.8 2.8 0 0 1 4 0M11 5l1-1a2.8 2.8 0 0 1 4 4l-4 4a2.8 2.8 0 0 1-4 0"
            transform="translate(1 1) scale(.85)"
          />
        </svg>
      </IconButton>
    </Tooltip>
  );
}
export type MarkdownParagraphProps = ElementProps<"p">;
export function MarkdownParagraph({
  className,
  ...props
}: MarkdownParagraphProps) {
  return <p {...props} className={cx(s.paragraph, className)} />;
}
export type InlineCodeProps = ElementProps<"code">;
export function InlineCode({ className, ...props }: InlineCodeProps) {
  return <code {...props} className={cx(s.inlineCode, className)} />;
}
export type MarkdownLinkProps = ElementProps<"a">;
export function MarkdownLink({
  href,
  className,
  children,
  target,
  rel,
  title,
  ...props
}: MarkdownLinkProps) {
  const url = safeMarkdownUrl(href);
  return url ? (
    <a
      {...props}
      href={url}
      target={target}
      rel={target === "_blank" ? "noopener noreferrer" : rel}
      aria-description={props["aria-description"] ?? title}
      className={cx(s.link, className)}
    >
      {title ? (
        <TooltipLabel hint={title} always>
          {children}
        </TooltipLabel>
      ) : (
        children
      )}
    </a>
  ) : (
    <span>{children}</span>
  );
}
export type MarkdownRuleProps = React.ComponentProps<typeof Separator>;
export function MarkdownRule(props: MarkdownRuleProps) {
  return <Separator {...props} />;
}
export interface MarkdownInlineProps extends ElementProps<"span"> {
  kind: "strong" | "em" | "del" | "u" | "mark" | "sup" | "sub" | "abbr" | "kbd";
  children?: ReactNode;
}
export function MarkdownInline({
  kind,
  className,
  title,
  children,
  ...props
}: MarkdownInlineProps) {
  const Tag = kind as "span";
  if (kind === "abbr" && title) {
    return (
      <TooltipLabel
        {...props}
        as="abbr"
        hint={title}
        always
        tabIndex={props.tabIndex ?? 0}
        aria-description={title}
        className={cx(s.inline, className)}
        data-kind={kind}
      >
        {children}
      </TooltipLabel>
    );
  }
  return (
    <Tag {...props} className={cx(s.inline, className)} data-kind={kind}>
      {title ? (
        <TooltipLabel hint={title} always>
          {children}
        </TooltipLabel>
      ) : (
        children
      )}
    </Tag>
  );
}
