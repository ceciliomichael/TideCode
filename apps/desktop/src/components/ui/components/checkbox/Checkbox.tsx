"use client";
import "../../utilities/focusModality";
import type { ElementProps } from "../../utilities/types";
import s from "./Checkbox.module.css";
export interface CheckboxProps extends ElementProps<"input", "type"> {
  label: string;
  variant?: "default" | "card";
  onCheckedChange?: (checked: boolean) => void;
}
export function Checkbox({
  label,
  variant = "default",
  onChange,
  onCheckedChange,
  ...props
}: CheckboxProps) {
  return (
    <label className={s.label} data-variant={variant}>
      <span className={s.control}>
        <input
          {...props}
          type="checkbox"
          onChange={(e) => {
            onChange?.(e);
            onCheckedChange?.(e.currentTarget.checked);
          }}
        />
        <span className={s.surface} aria-hidden="true">
          <svg
            className={s.check}
            viewBox="0 0 14 14"
            fill="none"
            focusable="false"
          >
            {/* Optical offset tuned for the rendered checkmark. */}
            <path
              d="M3.5 7.25 L6.5 10.25 L11.5 4.25"
              stroke="currentColor"
              strokeWidth="var(--ss-stroke-width, 1.5px)"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </span>
      <span className={s.text}>{label}</span>
    </label>
  );
}
