import { Alert, type AlertProps } from "../../alert/Alert";
import type { ElementProps, Tone } from "../../../utilities/types";
import { cx } from "../../../utilities/classes";
import s from "./MarkdownCallout.module.css";
export type MarkdownCalloutType =
  | "note"
  | "tip"
  | "important"
  | "warning"
  | "caution";
export interface MarkdownCalloutProps
  extends Omit<AlertProps, "tone" | "title"> {
  type?: MarkdownCalloutType;
  title?: string;
}
const tones: Record<MarkdownCalloutType, Tone> = {
  note: "neutral",
  tip: "success",
  important: "neutral",
  warning: "warning",
  caution: "danger",
};
const paths: Record<MarkdownCalloutType, string> = {
  note: "M8 7v4M8 4.5v.5",
  tip: "m4.5 8 2.5 2.5 4.5-5",
  important: "M8 4v5M8 11.5v.5",
  warning: "M8 5v4M8 11.5v.5",
  caution: "m5.5 5.5 5 5m0-5-5 5",
};
export function MarkdownCallout({
  type = "note",
  title,
  children,
  className,
  icon,
  ...props
}: MarkdownCalloutProps) {
  return (
    <Alert
      {...props}
      role={props.role ?? "note"}
      title={title || type[0].toUpperCase() + type.slice(1)}
      tone={tones[type]}
      icon={
        icon ?? (
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="var(--ss-stroke-width, 1.5px)"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {type === "warning" ? (
              <path d="M8 1.5 15 14H1z" />
            ) : (
              <circle cx="8" cy="8" r="6.5" />
            )}
            <path d={paths[type]} />
          </svg>
        )
      }
      className={cx(s.callout, className)}
    >
      {children}
    </Alert>
  );
}
export type MarkdownBlockquoteProps = ElementProps<"blockquote">;
export function MarkdownBlockquote({
  className,
  ...props
}: MarkdownBlockquoteProps) {
  return <blockquote {...props} className={cx(s.quote, className)} />;
}
