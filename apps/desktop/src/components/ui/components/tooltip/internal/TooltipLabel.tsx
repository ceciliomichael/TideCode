"use client";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { hasKeyboardFocusIntent } from "../../../utilities/focusModality";
import { Tooltip } from "../Tooltip";

interface TooltipLabelProps extends ComponentPropsWithoutRef<"span"> {
  hint?: string;
  always?: boolean;
  as?: "span" | "abbr";
}

/** Keep the original label box and focus order. Only clipped labels (or
 * explicit descriptions) get a floating hint, not every visible string. */
export function TooltipLabel({
  hint,
  always = false,
  as: Tag = "span",
  children,
  onPointerMove,
  onPointerLeave,
  onPointerDown,
  ...props
}: TooltipLabelProps) {
  const label = useRef<HTMLSpanElement>(null);
  const [target, setTarget] = useState<Element | null>(null);

  const show = useCallback(
    (element: HTMLElement) => {
      if (
        hint &&
        !element.closest("[data-ss-tooltip-trigger]") &&
        (always || element.scrollWidth > element.clientWidth + 1)
      ) {
        setTarget(element);
      } else {
        setTarget(null);
      }
    },
    [hint, always],
  );

  useLayoutEffect(() => {
    const element = label.current;
    if (!element || !hint) return;
    const focusTarget = element.closest<HTMLElement>(
      "button, a[href], [tabindex], [role=menuitem], [role=option]",
    );
    if (!focusTarget) return;
    const focus = () => {
      if (hasKeyboardFocusIntent()) show(element);
    };
    const dismiss = () => setTarget(null);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    focusTarget.addEventListener("focus", focus);
    focusTarget.addEventListener("blur", dismiss);
    focusTarget.addEventListener("keydown", key);
    return () => {
      focusTarget.removeEventListener("focus", focus);
      focusTarget.removeEventListener("blur", dismiss);
      focusTarget.removeEventListener("keydown", key);
    };
  }, [hint, show]);

  return (
    <Tag
      {...props}
      ref={label}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        if (
          !event.defaultPrevented &&
          event.pointerType !== "touch" &&
          !event.buttons
        ) {
          show(event.currentTarget);
        }
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event);
        setTarget(null);
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        setTarget(null);
      }}
    >
      {children}
      {target && hint && (
        <Tooltip target={target} content={hint} aria-hidden="true" />
      )}
    </Tag>
  );
}
