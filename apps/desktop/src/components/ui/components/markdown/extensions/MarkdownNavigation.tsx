"use client";
import { Tabs, type TabsProps } from "../../tabs/Tabs";
import { Accordion, type AccordionProps } from "../../accordion/Accordion";
import type { ElementProps } from "../../../utilities/types";
import type { MarkdownHeading } from "../types";
import type { ReactNode } from "react";
import { cx } from "../../../utilities/classes";
import s from "./MarkdownExtensions.module.css";
export type MarkdownTabsProps = TabsProps;
export function MarkdownTabs(props: MarkdownTabsProps) {
  return <Tabs variant="line" {...props} />;
}
export type MarkdownAccordionProps = AccordionProps;
export function MarkdownAccordion(props: MarkdownAccordionProps) {
  return <Accordion {...props} />;
}
export interface MarkdownDetailsProps extends ElementProps<"div", "title"> {
  title: string;
  defaultOpen?: boolean;
  children?: ReactNode;
}
export function MarkdownDetails({
  title,
  defaultOpen = false,
  children,
  ...props
}: MarkdownDetailsProps) {
  return (
    <Accordion
      {...props}
      defaultValue={defaultOpen ? ["details"] : []}
      items={[{ id: "details", title, content: children }]}
    />
  );
}
export interface TableOfContentsProps extends ElementProps<"nav"> {
  headings: readonly MarkdownHeading[];
}
export function TableOfContents({
  headings,
  className,
  ...props
}: TableOfContentsProps) {
  return (
    <nav
      {...props}
      aria-label={props["aria-label"] ?? "Table of contents"}
      className={cx(s.toc, className)}
    >
      <strong>On this page</strong>
      <ul>
        {headings.map((heading) => (
          <li
            key={heading.id}
            style={{ paddingInlineStart: Math.max(0, heading.depth - 1) * 12 }}
          >
            <a href={"#" + heading.id}>{heading.text}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
