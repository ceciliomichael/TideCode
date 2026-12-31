import { Fragment, type ReactNode } from "react";
import { Card, type CardProps } from "../../card/Card";
import { Badge, type BadgeProps } from "../../badge/Badge";
import { cx } from "../../../utilities/classes";
import { FocusModality } from "../../../utilities/focusModality";
import type { ElementProps } from "../../../utilities/types";
import s from "./MarkdownExtensions.module.css";
export interface MarkdownStep {
  title: string;
  content?: ReactNode;
  date?: string;
}
export interface MarkdownStepsProps extends ElementProps<"ol"> {
  items: readonly MarkdownStep[];
}
export function MarkdownSteps({
  items,
  className,
  ...props
}: MarkdownStepsProps) {
  return (
    <ol {...props} className={cx(s.steps, className)}>
      {items.map((item, i) => (
        <li key={i}>
          <span className={s.marker} aria-hidden="true">
            {i + 1}
          </span>
          <div>
            <strong>{item.title}</strong>
            {item.date && <small>{item.date}</small>}
            {item.content && <div>{item.content}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
export type TimelineProps = MarkdownStepsProps;
export function Timeline(props: TimelineProps) {
  return (
    <MarkdownSteps {...props} className={cx(s.timeline, props.className)} />
  );
}
export interface FileTreeProps extends ElementProps<"pre"> {
  tree: string;
}

function renderTreeLine(line: string) {
  const prefix = /^[ \t│├└─]+/.exec(line)?.[0] ?? "";
  return (
    <>
      {prefix.split(/([│├└─])/).map((part, index) =>
        /^[│├└─]$/.test(part) ? (
          <span key={index} className={s.treeConnector} data-branch={part}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
      {line.slice(prefix.length)}
    </>
  );
}

export function FileTree({ tree, className, ...props }: FileTreeProps) {
  return (
    <pre
      {...props}
      className={cx(s.fileTree, className)}
      tabIndex={props.tabIndex ?? 0}
      aria-label={props["aria-label"] ?? "File tree"}
    >
      <FocusModality />
      {tree.split("\n").map((line, index) => (
        <Fragment key={index}>
          {index > 0 && "\n"}
          {renderTreeLine(line)}
        </Fragment>
      ))}
    </pre>
  );
}
export type MarkdownCardProps = CardProps;
export function MarkdownCard(props: MarkdownCardProps) {
  return <Card {...props} />;
}
export type CardGroupProps = ElementProps<"div">;
export function CardGroup({ className, ...props }: CardGroupProps) {
  return <div {...props} className={cx(s.cards, className)} />;
}
export type MarkdownBadgeProps = BadgeProps;
export function MarkdownBadge(props: MarkdownBadgeProps) {
  return <Badge {...props} />;
}
export interface KeyboardShortcutProps extends ElementProps<"span"> {
  keys: readonly string[];
}
export function KeyboardShortcut({
  keys,
  className,
  ...props
}: KeyboardShortcutProps) {
  return (
    <span {...props} className={cx(s.keys, className)}>
      {keys.map((key, index) => (
        <kbd key={index}>{key}</kbd>
      ))}
    </span>
  );
}
