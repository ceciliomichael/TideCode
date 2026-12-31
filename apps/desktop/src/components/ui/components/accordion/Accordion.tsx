"use client";
import "../../utilities/focusModality";
import { useId, type ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps, ValueState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { Chevron } from "../../utilities/Chevron";
import { TooltipLabel } from "../tooltip/internal/TooltipLabel";
import s from "./Accordion.module.css";

export interface AccordionItem {
  id: string;
  title: string;
  content: ReactNode;
  disabled?: boolean;
  icon?: ReactNode;
}
function Item({
  item,
  open,
  onToggle,
}: {
  item: AccordionItem;
  open: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <div className={s.item} data-open={open}>
      <button
        type="button"
        className={s.trigger}
        id={id + "-trigger"}
        aria-expanded={open}
        aria-controls={id + "-panel"}
        disabled={item.disabled}
        onClick={onToggle}
      >
        {item.icon && (
          <span className={s.icon} aria-hidden="true">
            {item.icon}
          </span>
        )}
        <TooltipLabel className={s.title} hint={item.title}>
          {item.title}
        </TooltipLabel>
        <Chevron className={s.chevron} />
      </button>
      <div
        className={s.content}
        id={id + "-panel"}
        role="region"
        aria-labelledby={id + "-trigger"}
        inert={!open}
        aria-hidden={!open}
      >
        <div className={s.clip}>
          <div className={s.body}>{item.content}</div>
        </div>
      </div>
    </div>
  );
}
export interface AccordionProps
  extends RootProps<"div", "onChange">,
    ValueState<string[]> {
  items: AccordionItem[];
  variant?: "default" | "separated" | "flush";
  indicatorPosition?: "start" | "end";
}
export function Accordion({
  items,
  variant = "default",
  indicatorPosition = "end",
  value: controlled,
  defaultValue = [],
  onValueChange,
  className,
  ...props
}: AccordionProps) {
  const [value, setValue] = useControllableState(
    controlled,
    defaultValue,
    onValueChange,
  );
  return (
    <div
      {...props}
      className={cx(s.root, className)}
      data-variant={variant}
      data-indicator-position={indicatorPosition}
    >
      {items.map((item) => (
        <Item
          key={item.id}
          item={item}
          open={value.includes(item.id)}
          onToggle={() =>
            setValue(
              value.includes(item.id)
                ? value.filter((id) => id !== item.id)
                : [...value, item.id],
            )
          }
        />
      ))}
    </div>
  );
}
