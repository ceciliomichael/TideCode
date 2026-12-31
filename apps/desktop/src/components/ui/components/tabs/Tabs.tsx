"use client";
import "../../utilities/focusModality";
import { useId, useRef, type ReactNode, type KeyboardEvent } from "react";
import { cx } from "../../utilities/classes";
import type { ControlSize, RootProps, ValueState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import s from "./Tabs.module.css";
export interface TabItem {
  value: string;
  label: string;
  content?: ReactNode;
  disabled?: boolean;
  icon?: ReactNode;
}
export interface TabsProps
  extends RootProps<"div", "onChange">,
    ValueState<string> {
  label: string;
  items: TabItem[];
  variant?: "default" | "line" | "ghost";
  selectedStyle?: "default" | "ghost" | "none";
  indicator?: "auto" | "top" | "bottom" | "start" | "end" | "none";
  iconPosition?: "start" | "end" | "top" | "bottom";
  orientation?: "horizontal" | "vertical";
  size?: ControlSize;
  fullWidth?: boolean;
  /** Render a single-choice radio group without tab panels. */
  selectionOnly?: boolean;
}
export function Tabs({
  label,
  value: controlled,
  defaultValue,
  items,
  onValueChange,
  variant = "default",
  selectedStyle = "default",
  indicator = "auto",
  iconPosition = "start",
  orientation = "horizontal",
  size = "sm",
  fullWidth = false,
  selectionOnly = false,
  className,
  ...props
}: TabsProps) {
  const [value, setValue] = useControllableState(
    controlled,
    defaultValue ?? items.find((item) => !item.disabled)?.value ?? "",
    onValueChange,
  );
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = items.findIndex(
    (item) => item.value === value && !item.disabled,
  );
  const current =
    selected >= 0 ? selected : items.findIndex((item) => !item.disabled);
  function key(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const arrows =
      orientation === "vertical"
        ? ["ArrowUp", "ArrowDown"]
        : ["ArrowLeft", "ArrowRight"];
    if (![...arrows, "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const rtl =
      orientation === "horizontal" &&
      getComputedStyle(e.currentTarget).direction === "rtl";
    const step =
      e.key === "Home"
        ? 1
        : e.key === "End"
          ? -1
          : (e.key === arrows[0] ? -1 : 1) * (rtl ? -1 : 1);
    let next = e.key === "Home" ? -1 : e.key === "End" ? items.length : index;
    for (let i = 0; i < items.length; i++) {
      next = (next + step + items.length) % items.length;
      if (!items[next].disabled) {
        setValue(items[next].value);
        refs.current[next]?.focus();
        break;
      }
    }
  }
  return (
    <div
      {...props}
      className={cx(s.root, className)}
      data-orientation={orientation}
    >
      <div
        role={selectionOnly ? "radiogroup" : "tablist"}
        aria-label={props["aria-label"] ?? label}
        className={s.list}
        aria-orientation={orientation}
        data-variant={variant}
        data-selected-style={selectedStyle}
        data-indicator={
          indicator === "auto"
            ? variant === "line"
              ? orientation === "vertical"
                ? "end"
                : "bottom"
              : "none"
            : indicator
        }
        data-icon-position={iconPosition}
        data-size={size}
        data-full-width={fullWidth}
      >
        {items.map((item, i) => (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role={selectionOnly ? "radio" : "tab"}
            id={id + "-tab-" + i}
            aria-controls={selectionOnly ? undefined : id + "-panel-" + i}
            aria-selected={selectionOnly ? undefined : i === current}
            aria-checked={selectionOnly ? i === current : undefined}
            data-selected={i === current}
            tabIndex={i === current ? 0 : -1}
            disabled={item.disabled}
            onClick={() => setValue(item.value)}
            onKeyDown={(e) => key(e, i)}
          >
            {item.icon && (
              <span className={s.icon} aria-hidden="true">
                {item.icon}
              </span>
            )}
            <span className={s.label}>{item.label}</span>
          </button>
        ))}
      </div>
      {!selectionOnly &&
        items.map((item, i) => (
          <div
            key={item.value}
            role="tabpanel"
            id={id + "-panel-" + i}
            aria-labelledby={id + "-tab-" + i}
            hidden={i !== current}
            tabIndex={0}
            className={s.panel}
          >
            {item.content}
          </div>
        ))}
    </div>
  );
}
