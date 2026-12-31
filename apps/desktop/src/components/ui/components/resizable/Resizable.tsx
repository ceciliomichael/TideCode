"use client";
import "../../utilities/focusModality";

import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import type { ElementProps, ValueState } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import { useMergedRef } from "../../utilities/useMergedRef";
import {
  ResizeContext,
  ResizeIndex,
  useResizeContext,
} from "./internal/resizeContext";
import {
  normalizeSizes,
  pairRange,
  resizePair,
  sizeLimits,
} from "./internal/resizeGeometry";
import s from "./Resizable.module.css";

export interface ResizableProps
  extends ElementProps<"div", "defaultValue" | "onChange">,
    ValueState<number[]> {
  orientation?: "horizontal" | "vertical";
  keyboardStep?: number;
}
export interface ResizablePanelProps extends ElementProps<"div"> {
  defaultSize?: number;
  minSize?: number;
  maxSize?: number;
}
export interface ResizableHandleProps
  extends ElementProps<
    "div",
    | "role"
    | "aria-orientation"
    | "aria-valuenow"
    | "aria-valuemin"
    | "aria-valuemax"
  > {
  showGrip?: boolean;
  disabled?: boolean;
}

export function Resizable({
  orientation = "horizontal",
  keyboardStep = 3,
  value,
  defaultValue,
  onValueChange,
  className,
  style,
  children,
  ref,
  ...props
}: ResizableProps) {
  const root = useRef<HTMLDivElement>(null);
  const merged = useMergedRef(root, ref);
  const id = useId();
  const childrenArray = Children.toArray(children);
  const panels = childrenArray.filter(
    (child): child is ReactElement<ResizablePanelProps> =>
      isValidElement(child) && child.type === ResizablePanel,
  );
  const limits = sizeLimits(panels.map((panel) => panel.props));
  const defaults =
    defaultValue ?? panels.map((panel) => panel.props.defaultSize);
  const [internal, setInternal] = useState<readonly (number | undefined)[]>(
    () => defaults,
  );
  const sizes = normalizeSizes(value ?? internal, limits);
  const hidden = panels.map((panel) => !!panel.props.hidden);
  const visibleShare = sizes.reduce(
    (sum, size, i) => sum + (hidden[i] ? 0 : size),
    0,
  );
  const panelIds = panels.map(
    (panel, i) => panel.props.id ?? id + "-panel-" + i,
  );
  function change(next: number[]) {
    if (next.every((size, i) => Math.abs(size - sizes[i]) < 1e-8)) return;
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  }
  // A fixed handle track is excluded before the flexible panel shares are
  // resolved, so percentages describe usable panel space, not the handle.
  const tracks: string[] = [];
  let panelIndex = -1;
  const slots = childrenArray.map((child, i) => {
    if (!isValidElement(child)) return null;
    if (child.type === ResizablePanel) {
      panelIndex++;
      if (!hidden[panelIndex])
        tracks.push(
          "minmax(0, " +
            (visibleShare > 0 ? (sizes[panelIndex] / visibleShare) * 100 : 1) +
            "fr)",
        );
    } else if (child.type === ResizableHandle) {
      if (
        !(child.props as ResizableHandleProps).hidden &&
        panelIndex >= 0 &&
        panelIndex + 1 < panels.length &&
        !hidden[panelIndex] &&
        !hidden[panelIndex + 1]
      )
        tracks.push("var(--ss-resizebar-size)");
    } else {
      throw new Error(
        "Resizable accepts ResizablePanel and ResizableHandle children.",
      );
    }
    return (
      <ResizeIndex.Provider key={child.key ?? i} value={panelIndex}>
        {child}
      </ResizeIndex.Provider>
    );
  });
  const grid: CSSProperties =
    orientation === "horizontal"
      ? {
          gridTemplateColumns: tracks.join(" "),
          gridTemplateRows: "minmax(0, 1fr)",
        }
      : {
          gridTemplateRows: tracks.join(" "),
          gridTemplateColumns: "minmax(0, 1fr)",
        };
  return (
    <ResizeContext.Provider
      value={{
        root,
        orientation,
        sizes,
        limits,
        hidden,
        panelIds,
        keyboardStep,
        change,
      }}
    >
      <div
        {...props}
        ref={merged}
        data-resizable=""
        data-orientation={orientation}
        className={cx(s.root, className)}
        style={{ ...grid, ...style }}
      >
        {slots}
      </div>
    </ResizeContext.Provider>
  );
}
export function ResizablePanel({
  defaultSize: _defaultSize,
  minSize: _minSize,
  maxSize: _maxSize,
  className,
  children,
  ...props
}: ResizablePanelProps) {
  const { context, index } = useResizeContext();
  return (
    <div
      {...props}
      id={context.panelIds[index]}
      data-resizable-panel=""
      className={cx(s.panel, className)}
    >
      {children}
    </div>
  );
}

export function ResizableHandle({
  className,
  showGrip = true,
  disabled = false,
  hidden,
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  onKeyDown,
  ...props
}: ResizableHandleProps) {
  const { context, index } = useResizeContext();
  const { root, orientation, sizes, limits } = context;
  const horizontal = orientation === "horizontal";
  const active =
    index >= 0 &&
    index + 1 < sizes.length &&
    !context.hidden[index] &&
    !context.hidden[index + 1];
  const range = active ? pairRange(sizes, limits, index) : { min: 0, max: 0 };
  const locked = disabled || !active || range.max - range.min < 1e-8;
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointer: number;
    start: number;
    available: number;
    visibleShare: number;
    initial: number[];
    sign: number;
  } | null>(null);
  const sign = () =>
    horizontal &&
    root.current &&
    getComputedStyle(root.current).direction === "rtl"
      ? -1
      : 1;
  function coordinate(event: { clientX: number; clientY: number }) {
    return horizontal ? event.clientX : event.clientY;
  }
  function finish(event: { pointerId: number }) {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  }
  const label = props["aria-label"] ?? "Resize panels";
  const content: ReactNode =
    children ??
    (showGrip ? <span aria-hidden="true" className={s.grip} /> : null);
  return (
    <div
      {...props}
      className={cx(s.handle, className)}
      data-resizable-handle=""
      data-orientation={orientation}
      data-dragging={dragging || undefined}
      hidden={hidden || !active}
      role="separator"
      aria-label={label}
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-controls={context.panelIds.slice(index, index + 2).join(" ")}
      aria-valuemin={Math.round(range.min * 100) / 100}
      aria-valuemax={Math.round(range.max * 100) / 100}
      aria-valuenow={Math.round((sizes[index] ?? 0) * 100) / 100}
      aria-disabled={locked || undefined}
      tabIndex={locked ? -1 : (props.tabIndex ?? 0)}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (
          event.defaultPrevented ||
          locked ||
          event.button !== 0 ||
          !root.current
        )
          return;
        const elements = Array.from(root.current.children).filter(
          (element) =>
            element.hasAttribute("data-resizable-panel") &&
            !element.hasAttribute("hidden"),
        );
        const available = elements.reduce((sum, element) => {
          const rect = element.getBoundingClientRect();
          return sum + (horizontal ? rect.width : rect.height);
        }, 0);
        if (!available) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId,
          start: coordinate(event),
          available,
          visibleShare: sizes.reduce(
            (sum, size, i) => sum + (context.hidden[i] ? 0 : size),
            0,
          ),
          initial: [...sizes],
          sign: sign(),
        };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        const current = drag.current;
        if (
          event.defaultPrevented ||
          locked ||
          !current ||
          current.pointer !== event.pointerId
        )
          return;
        const next =
          current.initial[index] +
          (((coordinate(event) - current.start) * current.sign) /
            current.available) *
            current.visibleShare;
        context.change(resizePair(current.initial, limits, index, next));
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        finish(event);
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        finish(event);
      }}
      onLostPointerCapture={(event) => {
        onLostPointerCapture?.(event);
        finish(event);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || locked) return;
        let next = sizes[index];
        const step = Math.max(
          0.1,
          Number.isFinite(context.keyboardStep) ? context.keyboardStep : 3,
        );
        if (event.key === "Home") next = range.min;
        else if (event.key === "End") next = range.max;
        else if (event.key === (horizontal ? "ArrowRight" : "ArrowDown"))
          next += step * sign();
        else if (event.key === (horizontal ? "ArrowLeft" : "ArrowUp"))
          next -= step * sign();
        else return;
        event.preventDefault();
        context.change(resizePair(sizes, limits, index, next));
      }}
    >
      {content}
    </div>
  );
}
