"use client";
import type { ReactNode } from "react";
import type { ElementProps } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import { IconButton } from "../button/Button";
import { Tooltip } from "../tooltip/Tooltip";
import s from "./ActivityBar.module.css";

export interface ActivityBarItem {
  id: string;
  label: string;
  icon: ReactNode;
}
export interface ActivityBarProps extends ElementProps<"nav", "children"> {
  items: ActivityBarItem[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  actions?: (ActivityBarItem & { onClick: () => void })[];
}
export function ActivityBar({
  items,
  value,
  onValueChange,
  actions = [],
  className,
  ...props
}: ActivityBarProps) {
  return (
    <nav className={cx(s.root, className)} {...props}>
      {items.map((item) => (
        <Tooltip key={item.id} content={item.label} side="right">
          <IconButton
            className={s.item}
            label={item.label}
            variant="ghost"
            size="sm"
            aria-pressed={value === item.id}
            onClick={() => onValueChange(value === item.id ? null : item.id)}
          >
            {item.icon}
          </IconButton>
        </Tooltip>
      ))}
      <div className={s.spacer} />
      {actions.map((item) => (
        <Tooltip key={item.id} content={item.label} side="right">
          <IconButton
            className={s.item}
            label={item.label}
            variant="ghost"
            size="sm"
            onClick={item.onClick}
          >
            {item.icon}
          </IconButton>
        </Tooltip>
      ))}
    </nav>
  );
}
