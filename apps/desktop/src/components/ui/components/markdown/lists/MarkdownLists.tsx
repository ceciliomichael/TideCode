"use client";
import type { ReactNode } from "react";
import { Checkbox } from "../../checkbox/Checkbox";
import { cx } from "../../../utilities/classes";
import type { ElementProps } from "../../../utilities/types";
import s from "./MarkdownLists.module.css";
export interface MarkdownListProps extends ElementProps<"ul"> {
  ordered?: boolean;
  start?: number;
}
export function MarkdownList({
  ordered,
  start,
  className,
  ...props
}: MarkdownListProps) {
  const Tag = (ordered ? "ol" : "ul") as "ul";
  return (
    <Tag
      {...props}
      {...(ordered ? { start } : {})}
      className={cx(s.list, className)}
    />
  );
}
export type MarkdownListItemProps = ElementProps<"li">;
export function MarkdownListItem({
  className,
  ...props
}: MarkdownListItemProps) {
  return <li {...props} className={cx(s.item, className)} />;
}
export interface MarkdownTaskListItemProps extends ElementProps<"li"> {
  checked: boolean;
  taskLabel?: string;
  onCheckedChange?: (checked: boolean) => void;
  children?: ReactNode;
}
export function MarkdownTaskListItem({
  checked,
  taskLabel,
  onCheckedChange,
  children,
  className,
  ...props
}: MarkdownTaskListItemProps) {
  return (
    <li {...props} className={cx(s.task, className)}>
      <span className={s.taskControl}>
        <Checkbox
          label=""
          aria-label={
            taskLabel || (typeof children === "string" ? children : "Task")
          }
          checked={checked}
          disabled={!onCheckedChange}
          onCheckedChange={onCheckedChange}
        />
      </span>
      <div className={s.taskContent}>{children}</div>
    </li>
  );
}
export type DefinitionListProps = ElementProps<"dl">;
export function DefinitionList({ className, ...props }: DefinitionListProps) {
  return <dl {...props} className={cx(s.definitions, className)} />;
}
export type DefinitionTermProps = ElementProps<"dt">;
export function DefinitionTerm(props: DefinitionTermProps) {
  return <dt {...props} />;
}
export type DefinitionDescriptionProps = ElementProps<"dd">;
export function DefinitionDescription(props: DefinitionDescriptionProps) {
  return <dd {...props} />;
}
export type FootnoteProps = ElementProps<"section">;
export function Footnote({ className, ...props }: FootnoteProps) {
  return <section {...props} className={cx(s.footnotes, className)} />;
}
export type FootnoteReferenceProps = ElementProps<"sup">;
export function FootnoteReference(props: FootnoteReferenceProps) {
  return <sup {...props} />;
}
