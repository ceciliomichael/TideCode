"use client";
import "../../utilities/focusModality";
import {
  type ButtonHTMLAttributes,
  Children,
  type ReactNode,
  type Ref,
  useId,
} from "react";
import { cx } from "../../utilities/classes";
import type { ControlSize } from "../../utilities/types";
import { Tooltip } from "../tooltip/Tooltip";
import { TooltipLabel } from "../tooltip/internal/TooltipLabel";
import s from "./Button.module.css";
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "primary"
    | "secondary"
    | "ghost"
    | "destructive"
    | "outline"
    | "link";
  size?: ControlSize;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  description?: ReactNode;
  align?: "start" | "center" | "end";
  wrap?: boolean;
  ref?: Ref<HTMLButtonElement>;
}
export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  children,
  leadingIcon,
  trailingIcon,
  description,
  align = "center",
  wrap,
  title,
  ...props
}: ButtonProps) {
  const id = useId();
  const hasDescription = description != null && description !== false;
  const shouldWrap = wrap ?? hasDescription;
  const managedContent = hasDescription || shouldWrap;
  const labelId = id + "-label";
  const descriptionId = id + "-description";
  const describedBy = hasDescription
    ? [props["aria-describedby"], descriptionId].filter(Boolean).join(" ")
    : props["aria-describedby"];
  const labelledBy =
    hasDescription && !props["aria-label"]
      ? (props["aria-labelledby"] ?? labelId)
      : props["aria-labelledby"];

  const button = (
    <button
      type={type}
      className={cx(
        s.button,
        s[variant],
        s[size],
        align !== "center" && s[align],
        managedContent && s.managed,
        hasDescription && s.descriptive,
        shouldWrap && s.wrap,
        className,
      )}
      {...props}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
    >
      {leadingIcon && (
        <span className={s.slot} aria-hidden="true">
          {leadingIcon}
        </span>
      )}
      {managedContent ? (
        <span className={s.content}>
          <TooltipLabel
            id={hasDescription ? labelId : undefined}
            className={s.primaryLabel}
            hint={
              !shouldWrap && typeof children === "string" ? children : undefined
            }
          >
            {children}
          </TooltipLabel>
          {hasDescription && (
            <TooltipLabel
              id={descriptionId}
              className={s.description}
              hint={
                !shouldWrap && typeof description === "string"
                  ? description
                  : undefined
              }
            >
              {description}
            </TooltipLabel>
          )}
        </span>
      ) : (
        Children.map(children, (child) =>
          typeof child === "string" || typeof child === "number" ? (
            <TooltipLabel className={s.label} hint={String(child)}>
              {child}
            </TooltipLabel>
          ) : (
            child
          ),
        )
      )}
      {trailingIcon && (
        <span className={s.slot} aria-hidden="true">
          {trailingIcon}
        </span>
      )}
    </button>
  );
  return title ? <Tooltip content={title}>{button}</Tooltip> : button;
}
export interface IconButtonProps
  extends Omit<
    ButtonProps,
    | "leadingIcon"
    | "trailingIcon"
    | "children"
    | "description"
    | "align"
    | "wrap"
  > {
  label: string;
  /** Circle preserves the square target size while rounding all visual states. */
  shape?: "default" | "circle";
  children: ReactNode;
}
export function IconButton({
  label,
  shape = "default",
  children,
  className,
  ...props
}: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      className={cx(s.icon, shape === "circle" && s.circle, className)}
      data-shape={shape}
      {...props}
      description={undefined}
      align="center"
      wrap={false}
    >
      {children}
    </Button>
  );
}
