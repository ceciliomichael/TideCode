"use client";
import "../../utilities/focusModality";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps, OpenState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { useMergedRef } from "../../utilities/useMergedRef";
import { Button, IconButton, type ButtonProps } from "../button/Button";
import { useFloatingLayer } from "../../utilities/useFloatingLayer";
import s from "./Popover.module.css";

export interface PopoverProps extends RootProps<"div", "onChange">, OpenState {
  label: string;
  children: ReactNode;
  triggerContent?: ReactNode;
  iconOnly?: boolean;
  triggerProps?: Omit<ButtonProps, "children" | "ref" | "onClick">;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  disabled?: boolean;
  panelWidth?: number | string;
}
export function Popover({
  label,
  children,
  triggerContent,
  triggerProps,
  iconOnly = false,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  side = "bottom",
  align = "start",
  disabled = false,
  panelWidth,
  className,
  ref,
  onKeyDown,
  onBlur,
  ...props
}: PopoverProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(root, ref);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, changeOpen] = useControllableState(
    controlledOpen,
    defaultOpen,
    onOpenChange,
  );
  useFloatingLayer(
    trigger,
    panel,
    open && !disabled && !triggerProps?.disabled,
    { side, align, gap: 8 },
  );
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) changeOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open, changeOpen]);
  const buttonProps: ButtonProps = {
    ...triggerProps,
    ref: trigger,
    "aria-label": triggerProps?.["aria-label"] ?? label,
    "aria-expanded": open && !disabled,
    "aria-controls": open && !disabled ? id : undefined,
    disabled: disabled || triggerProps?.disabled,
    onClick: () => changeOpen(!open),
  };
  return (
    <div
      {...props}
      className={cx(s.root, className)}
      ref={mergedRef}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented) return;
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          changeOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(e) => {
        onBlur?.(e);
        if (e.defaultPrevented) return;
        if (
          open &&
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget)
        )
          changeOpen(false);
      }}
    >
      {iconOnly && triggerContent != null ? (
        <IconButton {...buttonProps} label={label}>
          {triggerContent}
        </IconButton>
      ) : (
        <Button {...buttonProps}>{triggerContent ?? label}</Button>
      )}
      {open && !disabled && !triggerProps?.disabled && (
        <div
          id={id}
          ref={panel}
          tabIndex={-1}
          className={s.panel}
          style={
            panelWidth === undefined
              ? undefined
              : {
                  width: `min(${typeof panelWidth === "number" ? panelWidth + "px" : panelWidth}, calc(100vw - 48px))`,
                }
          }
          data-side={side}
          data-align={align}
        >
          <div className={s.scroll}>{children}</div>
        </div>
      )}
    </div>
  );
}
