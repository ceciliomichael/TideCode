"use client";
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { getActiveModal } from "../../../utilities/modalLayer";
import {
  type Point,
  panCamera,
  pinchCamera,
  resolveZoom,
  type Size,
  touchGeometry,
  wheelPanDelta,
  type ZoomMode,
  zoomCamera,
} from "./viewportGeometry";

const zero = { x: 0, y: 0 };
const emptySize = { width: 0, height: 0 };
/** Lightweight view state, independent of the rendered viewport. */
export interface DiagramCameraState { current?: { center: Point; scale: number } }
export function useDiagramNavigation({
  natural,
  zoom,
  onZoomChange,
  onResolvedZoom,
  resetKey,
  gantt,
  active,
  onGalleryNavigate,
  cameraState,
}: {
  natural: Size;
  zoom: ZoomMode;
  onZoomChange: (zoom: number) => void;
  onResolvedZoom: (zoom: number) => void;
  resetKey: number;
  gantt: boolean;
  active: boolean;
  onGalleryNavigate?: (direction: -1 | 1) => void;
  cameraState?: DiagramCameraState;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>(emptySize);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinchMinimum = useRef(0.25);
  const hovering = useRef(false);
  const camera = useRef<Point>(zero);
  const applied = useRef<{
    scale: number;
    resetKey: number;
  } | null>(null);
  const pendingZoom = useRef<{ scale: number; center: Point } | null>(null);
  const scale = resolveZoom(zoom, natural, size, gantt);
  // The geometry fallback of 1 is only for rendering before measurement.
  // Publish the real scale before paint, never an unmeasured 100% readout.
  useLayoutEffect(() => {
    if (active && size.width && size.height) onResolvedZoom(scale);
  }, [active, size, scale, resetKey, onResolvedZoom]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !active) return;
    const sync = () => {
      const next = { width: element.clientWidth, height: element.clientHeight };
      if (next.width && next.height)
        setSize((old) =>
          old.width === next.width && old.height === next.height ? old : next,
        );
    };
    sync();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(sync);
    observer?.observe(element);
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [active]);

  const place = useCallback((center: Point) => {
    camera.current = center;
    if (cameraState && applied.current) cameraState.current = { center, scale: applied.current.scale };
    stage.current?.style.setProperty("--ss-diagram-pan-x", `${-center.x}px`);
    stage.current?.style.setProperty("--ss-diagram-pan-y", `${-center.y}px`);
  }, [cameraState]);
  const move = useCallback(
    (dx: number, dy: number) => {
      const delta = { x: dx, y: dy };
      place(panCamera(camera.current, delta));
      if (pendingZoom.current) {
        pendingZoom.current.center = panCamera(
          pendingZoom.current.center,
          delta,
        );
      }
    },
    [place],
  );

  // Capture only the active gallery's shortcuts, before the canvas can pan.
  useEffect(() => {
    if (!active || !onGalleryNavigate) return;
    const element = viewport.current;
    const dialog = element?.closest("dialog");
    if (!element || !dialog) return;
    function onGalleryKey(event: globalThis.KeyboardEvent) {
      if (
        getActiveModal() !== dialog ||
        !dialog?.open ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (target instanceof Element) {
        if (
          target !== document.body &&
          target !== document.documentElement &&
          !dialog.contains(target)
        )
          return;
        if (
          target.closest(
            "input,textarea,select,[contenteditable]:not([contenteditable='false']),[role='textbox'],[role='combobox'],[role='listbox'],[role='slider'],[role='spinbutton'],[role='menu'],[data-diagram-toolbar-grip]",
          )
        )
          return;
      }
      const horizontal =
        event.key === "ArrowLeft" || event.key === "ArrowRight";
      const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
      if (!horizontal && !vertical) return;
      if (!event.shiftKey && !horizontal) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        const x =
          event.key === "ArrowLeft"
            ? -160
            : event.key === "ArrowRight"
              ? 160
              : 0;
        const y =
          event.key === "ArrowUp" ? -160 : event.key === "ArrowDown" ? 160 : 0;
        element?.focus({ preventScroll: true });
        move(x, y);
      } else {
        // The selected canvas and toolbar remount; keep focus in the dialog.
        dialog.focus({ preventScroll: true });
        onGalleryNavigate?.(event.key === "ArrowLeft" ? -1 : 1);
      }
    }
    document.addEventListener("keydown", onGalleryKey, true);
    return () => document.removeEventListener("keydown", onGalleryKey, true);
  }, [active, onGalleryNavigate, move]);

  useLayoutEffect(() => {
    if (!active || !size.width || !size.height) return;
    const previous = applied.current;
    const reset = !previous || previous.resetKey !== resetKey;
    const pending = pendingZoom.current;
    const saved = !previous ? cameraState?.current : undefined;
    const center = reset
      ? saved ? zoomCamera(saved.center, zero, saved.scale, scale) : zero
      : pending
        ? zoomCamera(pending.center, zero, pending.scale, scale)
        : zoomCamera(camera.current, zero, previous.scale, scale);
    pendingZoom.current = null;
    applied.current = { scale, resetKey };
    place(center);
  }, [active, size, scale, resetKey, natural.width, natural.height, place, cameraState]);

  useEffect(() => {
    const element = viewport.current;
    if (!element || !active) return;
    const onWheel = (event: WheelEvent) => {
      const visible = {
        width: element.clientWidth,
        height: element.clientHeight,
      };
      const delta = wheelPanDelta(event, visible);
      if (!event.ctrlKey) {
        if (!delta.x && !delta.y) return;
        event.preventDefault();
        move(delta.x, delta.y);
        return;
      }
      event.preventDefault();
      if (!event.deltaY) return;
      const pending = pendingZoom.current;
      const current = pending?.scale ?? scale;
      const next = Math.min(
        3,
        Math.max(Math.min(0.25, current), current * Math.exp(-delta.y * 0.002)),
      );
      if (next === current) return;
      const rect = element.getBoundingClientRect();
      const point = {
        x: event.clientX - rect.left - element.clientWidth / 2,
        y: event.clientY - rect.top - element.clientHeight / 2,
      };
      // Preserve each wheel event's anchor even when React batches updates.
      pendingZoom.current = {
        scale: next,
        center: zoomCamera(
          pending?.center ?? camera.current,
          point,
          current,
          next,
        ),
      };
      onZoomChange(next);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [active, scale, onZoomChange, move]);

  function stopDrag() {
    drag.current = null;
    touches.current.clear();
    setDragging(false);
  }
  useEffect(() => {
    if (!active) {
      setDragging(false);
      setSpaceHeld(false);
      return;
    }
    function down(event: globalThis.KeyboardEvent) {
      const element = viewport.current;
      if (
        event.code !== "Space" ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.defaultPrevented ||
        !element
      )
        return;
      if (!hovering.current && !element.contains(document.activeElement))
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          "input,textarea,select,button,a[href],[contenteditable]:not([contenteditable='false']),[role='textbox'],[role='button']",
        )
      )
        return;
      event.preventDefault();
      setSpaceHeld(true);
    }
    function up(event: globalThis.KeyboardEvent) {
      if (event.code === "Space") setSpaceHeld(false);
    }
    function cancel() {
      setSpaceHeld(false);
      stopDrag();
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", cancel);
      touches.current.clear();
      drag.current = null;
    };
  }, [active]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") {
      if (drag.current || touches.current.size >= 2) return;
      const element = event.currentTarget;
      if (!touches.current.size) element.focus({ preventScroll: true });
      touches.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (touches.current.size === 2)
        pinchMinimum.current = Math.min(
          0.25,
          pendingZoom.current?.scale ?? scale,
        );
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      setDragging(true);
      return;
    }
    if (touches.current.size) return;
    if (event.button !== 0 || drag.current || !event.isPrimary) return;
    const element = event.currentTarget;
    element.focus({ preventScroll: true });
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const touch = touches.current.get(event.pointerId);
    if (touch) {
      const nextPoint = { x: event.clientX, y: event.clientY };
      const before = [...touches.current.values()];
      touches.current.set(event.pointerId, nextPoint);
      if (before.length === 1) {
        move(touch.x - nextPoint.x, touch.y - nextPoint.y);
        return;
      }
      const after = [...touches.current.values()];
      const prior = touchGeometry(before[0], before[1]);
      const next = touchGeometry(after[0], after[1]);
      const element = event.currentTarget;
      const rect = element.getBoundingClientRect();
      const anchor = (point: Point) => ({
        x: point.x - rect.left - element.clientWidth / 2,
        y: point.y - rect.top - element.clientHeight / 2,
      });
      const pending = pendingZoom.current;
      const current = pending?.scale ?? applied.current?.scale ?? scale;
      // Avoid a jump if the fingers briefly cross or coincide.
      const ratio =
        prior.distance < 4 || next.distance < 4
          ? 1
          : next.distance / prior.distance;
      const target = Math.min(
        3,
        Math.max(pinchMinimum.current, current * ratio),
      );
      const center = pinchCamera(
        pending?.center ?? camera.current,
        anchor(prior.center),
        anchor(next.center),
        current,
        target,
      );
      if (target === (applied.current?.scale ?? scale)) {
        pendingZoom.current = null;
        place(center);
      } else {
        pendingZoom.current = { scale: target, center };
      }
      if (target !== current) onZoomChange(target);
      return;
    }
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    move(start.x - event.clientX, start.y - event.clientY);
    drag.current = { id: start.id, x: event.clientX, y: event.clientY };
  }
  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (touches.current.delete(event.pointerId)) {
      if (!touches.current.size) setDragging(false);
      return;
    }
    if (drag.current?.id === event.pointerId) stopDrag();
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.target !== event.currentTarget ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const distance = event.shiftKey ? 160 : 40;
    const vectors: Record<string, Point> = {
      ArrowLeft: { x: -distance, y: 0 },
      ArrowRight: { x: distance, y: 0 },
      ArrowUp: { x: 0, y: -distance },
      ArrowDown: { x: 0, y: distance },
    };
    const vector = vectors[event.key];
    if (!vector) return;
    event.preventDefault();
    move(vector.x, vector.y);
  }
  return {
    viewport,
    stage,
    scale,
    spaceHeld,
    dragging,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
    onKeyDown,
    onPointerEnter: () => {
      hovering.current = true;
    },
    onPointerLeave: () => {
      hovering.current = false;
      if (!drag.current && !touches.current.size) setSpaceHeld(false);
    },
  };
}
