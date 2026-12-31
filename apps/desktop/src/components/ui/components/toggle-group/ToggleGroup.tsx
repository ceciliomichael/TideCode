"use client";
import type { ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps, ValueState, ControlSize } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { Toggle } from "../toggle/Toggle";
import s from "./ToggleGroup.module.css";
export interface ToggleGroupItem {
  value: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}
interface ToggleGroupBase extends RootProps<"div", "onChange"> {
  label: string;
  items: ToggleGroupItem[];
  disabled?: boolean;
  orientation?: "horizontal" | "vertical";
  size?: ControlSize;
  iconOnly?: boolean;
  variant?: "ghost" | "outline" | "solid";
  iconPosition?: "start" | "end" | "top" | "bottom";
}
export type ToggleGroupProps = ToggleGroupBase &
  (
    | ({ type?: "single" } & ValueState<string | null>)
    | ({ type: "multiple" } & ValueState<string[]>)
  );
export function ToggleGroup(props: ToggleGroupProps) {
  const {
    label,
    items,
    disabled,
    orientation = "horizontal",
    size = "md",
    iconOnly = false,
    variant = "ghost",
    iconPosition = "start",
    className,
    type,
    value: controlled,
    defaultValue,
    onValueChange: _onValueChange,
    ...rootProps
  } = props;
  const [value, setValue] = useControllableState<string | null | string[]>(
    controlled,
    defaultValue ?? (type === "multiple" ? [] : null),
    (next) => {
      if (props.type === "multiple" && Array.isArray(next))
        props.onValueChange?.(next);
      else if (props.type !== "multiple" && !Array.isArray(next))
        props.onValueChange?.(next);
    },
  );
  return (
    <div
      {...rootProps}
      role="group"
      aria-label={rootProps["aria-label"] ?? label}
      className={cx(s.group, className)}
      data-orientation={orientation}
    >
      {items.map((item) => {
        const pressed = Array.isArray(value)
          ? value.includes(item.value)
          : value === item.value;
        return (
          <Toggle
            key={item.value}
            label={item.label}
            pressed={pressed}
            iconOnly={iconOnly && !!item.icon}
            leadingIcon={iconOnly ? undefined : item.icon}
            size={size}
            variant={variant}
            iconPosition={iconPosition}
            disabled={disabled || item.disabled}
            onPressedChange={(next) => {
              if (Array.isArray(value))
                setValue(
                  next
                    ? [...value, item.value]
                    : value.filter((v) => v !== item.value),
                );
              else setValue(next ? item.value : null);
            }}
          >
            {iconOnly && item.icon ? item.icon : item.label}
          </Toggle>
        );
      })}
    </div>
  );
}
