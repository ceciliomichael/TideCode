"use client";
import { hasKeyboardFocusIntent } from "../../utilities/focusModality";
import {
  cloneElement,
  Fragment,
  isValidElement,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cx } from "../../utilities/classes";
import type { RootProps } from "../../utilities/types";
import { useFloatingLayer } from "../../utilities/useFloatingLayer";
import { getActiveModal, subscribeModal } from "../../utilities/modalLayer";
import s from "./Tooltip.module.css";
export interface TooltipProps extends RootProps<"span", "content"> {
  content: ReactNode;
  children?: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  /** Temporarily suppress feedback without unmounting the trigger. */
  disabled?: boolean;
  /** Keep the initially selected placement until this open session ends. */
  stableSide?: boolean;
  /** Distance in pixels from the anchor, defaults to 8. */
  gap?: number;
  /** Anchor directly to an existing DOM element (including SVG marks). */
  target?: Element | null;
  /** Keep transient action feedback visible even after the pointer leaves. */
  feedback?: boolean;
  onDismiss?: () => void;
}
export function Tooltip(props: TooltipProps) {
  if (props.target !== undefined) {
    return <AttachedTooltip {...props} />;
  }
  return <TriggerTooltip {...props} />;
}

function AttachedTooltip({
  target,
  content,
  side = "top",
  align = "center",
  stableSide = false,
  gap = 8,
  disabled,
  children: _children,
  feedback: _feedback,
  onDismiss: _onDismiss,
  className,
  "aria-hidden": ariaHidden,
  ...props
}: TooltipProps) {
  const anchor = useMemo(() => ({ current: target ?? null }), [target]);
  const tip = useRef<HTMLSpanElement>(null);
  const visible = !!target && !disabled;
  useFloatingLayer(anchor, tip, visible, { side, align, gap, stableSide });
  return (
    <span
      {...props}
      className={cx(s.wrap, s.attached, className)}
      data-open={visible}
    >
      <span
        ref={tip}
        role="tooltip"
        aria-hidden={ariaHidden}
        className={s.tip}
        data-side={side}
        data-align={align}
      >
        {content}
      </span>
    </span>
  );
}

function TriggerTooltip({
  content,
  children,
  side = "top",
  align = "center",
  stableSide = false,
  gap = 8,
  disabled = false,
  feedback = false,
  onDismiss,
  className,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  onFocus,
  onBlur,
  onKeyDown,
  onClickCapture,
  ...props
}: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const pointerBlocked = useRef(false);
  const open = !disabled && (feedback || hovered || focused);
  function dismiss() {
    pointerBlocked.current = true;
    setHovered(false);
    setFocused(false);
    onDismiss?.();
  }
  useLayoutEffect(() => {
    if (disabled) {
      pointerBlocked.current = true;
      setHovered(false);
      setFocused(false);
    }
  }, [disabled]);
  // Do not revive a stale tooltip when a modal returns focus to its opener.
  useLayoutEffect(() => {
    if (!open) return;
    return subscribeModal(() => {
      pointerBlocked.current = false;
      setHovered(false);
      setFocused(false);
      onDismiss?.();
    });
  }, [open, onDismiss]);
  useFloatingLayer(anchor, tip, open, { side, align, gap, stableSide });
  const child =
    isValidElement<{ tabIndex?: number; "aria-describedby"?: string }>(
      children,
    ) && children.type !== Fragment
      ? children
      : null;
  const trigger = child
    ? cloneElement(child, {
        tabIndex: child.props.tabIndex ?? 0,
        "aria-describedby": [child.props["aria-describedby"], id]
          .filter(Boolean)
          .join(" "),
      })
    : children;
  return (
    <span
      {...props}
      className={cx(s.wrap, className)}
      data-ss-tooltip-trigger=""
      data-open={open}
      onClickCapture={(e) => {
        onClickCapture?.(e);
        if (anchor.current?.contains(e.target as Node)) {
          dismiss();
        }
      }}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        pointerBlocked.current = disabled;
      }}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        const modal = getActiveModal();
        if (
          !disabled &&
          !e.defaultPrevented &&
          e.pointerType !== "touch" &&
          !pointerBlocked.current &&
          (!modal || modal.contains(e.currentTarget))
        ) {
          setHovered(true);
        }
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        pointerBlocked.current = false;
        setHovered(false);
      }}
      onFocus={(e) => {
        onFocus?.(e);
        if (
          !disabled &&
          !e.defaultPrevented &&
          hasKeyboardFocusIntent() &&
          !e.currentTarget.contains(e.relatedTarget)
        ) {
          setFocused(true);
        }
      }}
      onBlur={(e) => {
        onBlur?.(e);
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (!e.defaultPrevented && e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }
      }}
    >
      <span
        ref={anchor}
        className={s.anchor}
        tabIndex={child ? undefined : 0}
        aria-describedby={child ? undefined : id}
      >
        {trigger}
      </span>
      <span
        ref={tip}
        id={id}
        role="tooltip"
        className={s.tip}
        data-side={side}
        data-align={align}
      >
        {content}
      </span>
    </span>
  );
}
