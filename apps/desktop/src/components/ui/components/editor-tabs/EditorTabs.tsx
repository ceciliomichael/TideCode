"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { ElementProps } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import { IconButton } from "../button/Button";
import { Tooltip } from "../tooltip/Tooltip";
import { useMergedRef } from "../../utilities/useMergedRef";
import s from "./EditorTabs.module.css";

export interface EditorTab {
  id: string;
  label: string;
  /** Style the visible label independently of the icon and tab controls. */
  labelClassName?: string;
  /** Distinguishes tabs with the same visible label for assistive technology. */
  accessibleLabel?: string;
  icon?: ReactNode;
  dirty?: boolean;
  title?: string;
  /** Wrap the tab selector in a SoftSurface tooltip instead of a native title. */
  tooltip?: ReactNode;
}
export interface EditorTabsProps extends ElementProps<"div", "children"> {
  tabs: EditorTab[];
  value?: string;
  onValueChange: (id: string) => void;
  onClose: (id: string) => void;
}
export function EditorTabs({
  tabs,
  value,
  onValueChange,
  onClose,
  className,
  ref,
  ...props
}: EditorTabsProps) {
  const strip = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(strip, ref);
  const tabCount = tabs.length;
  useLayoutEffect(() => {
    const row = strip.current;
    const tab = row?.querySelector<HTMLElement>('[data-active="true"]');
    if (!row || !tab) return;

    function reveal() {
      if (!row || !tab || row.clientWidth === 0) return;
      const position = tab.getBoundingClientRect();
      const start = row.getBoundingClientRect().left + row.clientLeft;
      const end = start + row.clientWidth;
      if (position.width > row.clientWidth) {
        row.scrollLeft +=
          getComputedStyle(row).direction === "rtl"
            ? position.right - end
            : position.left - start;
      } else if (position.left < start) {
        row.scrollLeft += position.left - start;
      } else if (position.right > end) {
        row.scrollLeft += position.right - end;
      }
    }

    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [value, tabCount]);

  return (
    <div
      className={cx(s.root, className)}
      {...props}
      ref={mergedRef}
      role="group"
      aria-label={props["aria-label"] ?? "Open files"}
      onWheel={(event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX))
          event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      {tabs.map((tab, index) => {
        const button = (
          <button
            type="button"
            className={s.select}
            data-tab-id={tab.id}
            title={tab.tooltip == null ? (tab.title ?? tab.label) : undefined}
            aria-label={tab.accessibleLabel ?? tab.label}
            aria-pressed={tab.id === value}
            onClick={() => onValueChange(tab.id)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              const next =
                (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                tabs.length;
              onValueChange(tabs[next].id);
              const buttons = event.currentTarget
                .closest('[role="group"]')
                ?.querySelectorAll<HTMLButtonElement>("." + s.select);
              buttons?.[next]?.focus({ preventScroll: true });
            }}
          >
            <span className={s.icon} aria-hidden="true">
              {tab.icon}
            </span>
            <span className={cx(s.label, tab.labelClassName)}>{tab.label}</span>
          </button>
        );
        return (
          <div
            className={s.tab}
            key={tab.id}
            data-active={tab.id === value}
            onMouseDown={(event) => {
              if (event.button === 1) event.preventDefault();
            }}
            onAuxClick={(event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              onClose(tab.id);
            }}
          >
            {tab.tooltip == null ? (
              button
            ) : (
              <Tooltip
                content={tab.tooltip}
                side="bottom"
                className={s.tabTooltip}
              >
                {button}
              </Tooltip>
            )}
            <IconButton
              className={s.close}
              size="sm"
              variant="ghost"
              label={"Close " + (tab.accessibleLabel ?? tab.label)}
              title={"Close " + (tab.accessibleLabel ?? tab.label)}
              onClick={() => onClose(tab.id)}
            >
              {tab.dirty ? (
                <span className={s.dirty} aria-label="Unsaved changes" />
              ) : (
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path
                    d="m3 3 6 6m0-6-6 6"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
