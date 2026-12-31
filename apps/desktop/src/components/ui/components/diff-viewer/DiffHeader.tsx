"use client";
import type { ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { ElementProps } from "../../utilities/types";
import { CodeCopy, CodeLanguageIcon } from "../markdown/code/CodeBlock";
import { getCodeLanguageInfo } from "../markdown/code/language";
import { TooltipLabel } from "../tooltip/internal/TooltipLabel";
import { Tooltip } from "../tooltip/Tooltip";
import s from "./DiffHeader.module.css";

export type DiffStatus =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked"
  | "conflicted";

const statuses: Record<DiffStatus, { letter: string; label: string }> = {
  modified: { letter: "M", label: "Modified" },
  added: { letter: "A", label: "Added" },
  deleted: { letter: "D", label: "Deleted" },
  renamed: { letter: "R", label: "Renamed" },
  untracked: { letter: "U", label: "Untracked" },
  conflicted: { letter: "U", label: "Conflicted" },
};

export interface DiffHeaderProps extends Omit<ElementProps<"div">, "children"> {
  filename?: string;
  language?: string;
  status?: DiffStatus;
  headerContent?: ReactNode;
  headerActions?: ReactNode;
  collapsible?: boolean;
  expanded?: boolean;
  controlsId?: string;
  onToggle?: () => void;
  code?: string;
  copy?: boolean;
}

export function DiffHeader({
  filename,
  language,
  status,
  headerContent,
  headerActions,
  collapsible = false,
  expanded = true,
  controlsId,
  onToggle,
  code = "",
  copy = true,
  className,
  ...props
}: DiffHeaderProps) {
  const info = getCodeLanguageInfo(language, filename);
  const label = filename || info.label;
  const change = status ? statuses[status] : undefined;
  const title = (
    <>
      <CodeLanguageIcon info={info} />
      <TooltipLabel className={s.filename} hint={label}>
        {label}
      </TooltipLabel>
    </>
  );
  return (
    <div
      {...props}
      className={cx(s.header, className)}
      data-diff-header=""
      data-expanded={expanded}
    >
      <div className={s.main}>
        {collapsible ? (
          <button
            type="button"
            className={s.toggle}
            aria-label={(expanded ? "Collapse " : "Expand ") + label}
            aria-expanded={expanded}
            aria-controls={controlsId}
            onClick={onToggle}
          >
            <svg
              className={s.chevron}
              data-expanded={expanded}
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="m6 4 4 4-4 4" />
            </svg>
            {title}
          </button>
        ) : (
          <span className={s.title}>{title}</span>
        )}
        {change && (
          <Tooltip content={change.label}>
            <span
              className={s.status}
              data-status={status}
              aria-label={change.label}
            >
              {change.letter}
            </span>
          </Tooltip>
        )}
        {headerContent}
      </div>
      {(headerActions || copy) && (
        <div className={s.actions}>
          {headerActions}
          {copy && <CodeCopy code={code} />}
        </div>
      )}
    </div>
  );
}
