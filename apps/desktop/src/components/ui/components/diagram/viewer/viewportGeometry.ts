export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type ZoomMode = "auto" | "fit" | number;

export function resolveZoom(
  mode: ZoomMode,
  natural: Size,
  viewport: Size,
  gantt: boolean,
) {
  if (typeof mode === "number") return mode;
  if (!viewport.width || !viewport.height) return 1;
  const width = Math.max(1, viewport.width - 24) / natural.width;
  const height = Math.max(1, viewport.height - 24) / natural.height;
  if (mode === "fit") return Math.min(1, width, height);
  return gantt ? 1 : Math.min(1, Math.max(0.85, width));
}

export function zoomCamera(
  center: Point,
  anchor: Point,
  previous: number,
  next: number,
): Point {
  const ratio = next / previous;
  return {
    x: (center.x + anchor.x) * ratio - anchor.x,
    y: (center.y + anchor.y) * ratio - anchor.y,
  };
}

export function panCamera(center: Point, delta: Point): Point {
  return {
    x: center.x + delta.x,
    y: center.y + delta.y,
  };
}

export function touchGeometry(first: Point, second: Point) {
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(second.x - first.x, second.y - first.y),
  };
}

/** Keep the same world point underneath a moving two-finger midpoint. */
export function pinchCamera(
  center: Point,
  before: Point,
  after: Point,
  previous: number,
  next: number,
): Point {
  return panCamera(zoomCamera(center, before, previous, next), {
    x: before.x - after.x,
    y: before.y - after.y,
  });
}

export function wheelPanDelta(
  event: Pick<
    WheelEvent,
    "deltaX" | "deltaY" | "deltaMode" | "shiftKey" | "ctrlKey"
  >,
  viewport: Size,
): Point {
  const line = 16;
  const x =
    event.deltaX *
    (event.deltaMode === 1 ? line : event.deltaMode === 2 ? viewport.width : 1);
  const y =
    event.deltaY *
    (event.deltaMode === 1
      ? line
      : event.deltaMode === 2
        ? viewport.height
        : 1);
  if (!event.ctrlKey && event.shiftKey && !x) {
    return {
      x:
        event.deltaY *
        (event.deltaMode === 1
          ? line
          : event.deltaMode === 2
            ? viewport.width
            : 1),
      y: 0,
    };
  }
  return { x, y };
}
