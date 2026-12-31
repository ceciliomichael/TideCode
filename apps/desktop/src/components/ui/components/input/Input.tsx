"use client";
import "../../utilities/focusModality";
import type {
  InputHTMLAttributes,
  TextareaHTMLAttributes,
  ReactNode,
  Ref,
} from "react";
import type { ControlSize, FieldVariant } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import s from "./Input.module.css";
export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: ControlSize;
  variant?: FieldVariant;
  htmlSize?: number;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  ref?: Ref<HTMLInputElement>;
  onValueChange?: (value: string) => void;
}
export function Input({
  className,
  size = "md",
  variant = "default",
  htmlSize,
  leadingIcon,
  trailingIcon,
  ref,
  onChange,
  onValueChange,
  ...props
}: InputProps) {
  const field = (
    <input
      ref={ref}
      size={htmlSize}
      className={cx(
        s.field,
        s[variant],
        s[size],
        !!leadingIcon && s.leading,
        !!trailingIcon && s.trailing,
        className,
      )}
      {...props}
      onChange={(event) => {
        onChange?.(event);
        onValueChange?.(event.currentTarget.value);
      }}
    />
  );
  if (!leadingIcon && !trailingIcon) return field;
  return (
    <span className={s.wrap}>
      {leadingIcon && (
        <span className={cx(s.icon, s.start)} aria-hidden="true">
          {leadingIcon}
        </span>
      )}
      {field}
      {trailingIcon && (
        <span className={cx(s.icon, s.end)} aria-hidden="true">
          {trailingIcon}
        </span>
      )}
    </span>
  );
}
export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  variant?: FieldVariant;
  ref?: Ref<HTMLTextAreaElement>;
  onValueChange?: (value: string) => void;
}
export function Textarea({
  className,
  variant = "default",
  onChange,
  onValueChange,
  ...props
}: TextareaProps) {
  return (
    <textarea
      className={cx(s.field, s.textarea, s[variant], className)}
      {...props}
      onChange={(event) => {
        onChange?.(event);
        onValueChange?.(event.currentTarget.value);
      }}
    />
  );
}
