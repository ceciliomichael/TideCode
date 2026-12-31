import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

const inset = 16;
const collisionGap = 12;
const preferenceKey = "softsurface.diagram-toolbar-position.v1";
type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Rect = Point & Size;

function bounds(viewer: Size, toolbar: Size) {
  const maxX = Math.max(0, viewer.width - toolbar.width);
  const maxY = Math.max(0, viewer.height - toolbar.height);
  const minX = Math.min(inset, maxX / 2);
  const minY = Math.min(inset, maxY / 2);
  return { minX, minY, maxX: maxX - minX, maxY: maxY - minY };
}

export function resolveToolbarPosition(
  point: Point,
  viewer: Size,
  toolbar: Size,
  navigation?: Rect,
  previous?: Point,
): Point {
  const { minX, minY, maxX, maxY } = bounds(viewer, toolbar);
  const clamp = ({ x, y }: Point) => ({
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  });
  const target = clamp(point);
  if (!navigation) return target;
  const left = navigation.x - toolbar.width - collisionGap;
  const right = navigation.x + navigation.width + collisionGap;
  const above = navigation.y - toolbar.height - collisionGap;
  const below = navigation.y + navigation.height + collisionGap;
  const safe = ({ x, y }: Point) =>
    x <= left || x >= right || y <= above || y >= below;

  // During a drag, slide along the approached side rather than snapping
  // to a different edge as the nearest collision-free position changes.
  if (previous) {
    const start = clamp(previous);
    // CSS layout can round fractional coordinates to a subpixel boundary.
    const epsilon = 1 / 32;
    const aboveObstacle = start.y <= above + epsilon;
    const belowObstacle = start.y >= below - epsilon;
    const leftOfObstacle = start.x <= left + epsilon;
    const rightOfObstacle = start.x >= right - epsilon;
    if (aboveObstacle || belowObstacle || leftOfObstacle || rightOfObstacle) {
      const next = { ...target };
      if (aboveObstacle || belowObstacle) {
        if (next.x > left && next.x < right) {
          next.y = aboveObstacle
            ? Math.min(next.y, above)
            : Math.max(next.y, below);
        }
      } else {
        if (next.y > above && next.y < below) {
          next.x = leftOfObstacle
            ? Math.min(next.x, left)
            : Math.max(next.x, right);
        }
      }
      return clamp(next);
    }
  }
  if (safe(target)) return target;

  const candidates = [
    { x: target.x, y: above },
    { x: left, y: target.y },
    { x: right, y: target.y },
    { x: target.x, y: below },
  ]
    .map(clamp)
    .filter(safe);
  candidates.sort(
    (a, b) =>
      Math.hypot(a.x - target.x, a.y - target.y) -
      Math.hypot(b.x - target.x, b.y - target.y),
  );
  // If the viewer is too small to fit both surfaces, prefer the upper edge.
  return candidates[0] ?? { x: target.x, y: minY };
}

function normalized(point: Point, viewer: Size, toolbar: Size): Point {
  const { minX, minY, maxX, maxY } = bounds(viewer, toolbar);
  return {
    x: maxX > minX ? (point.x - minX) / (maxX - minX) : 0.5,
    y: maxY > minY ? (point.y - minY) / (maxY - minY) : 0,
  };
}

function readPreference(): Point | null {
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (
      value &&
      [value.x, value.y].every(
        (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1,
      )
    ) {
      return { x: value.x, y: value.y };
    }
  } catch {
    // Storage may be unavailable in private or embedded environments.
  }
  return null;
}

export function useToolbarDrag(enabled: boolean) {
  const toolbar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const preference = useRef<Point | null>(null);
  const [dragging, setDragging] = useState(false);

  const place = useCallback(
    (point: Point, relative = false, remember = false) => {
      const element = toolbar.current;
      const host = element?.parentElement;
      if (!element || !host || !host.clientWidth || !host.clientHeight) return;
      const viewer = { width: host.clientWidth, height: host.clientHeight };
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      const limits = bounds(viewer, size);
      const desired = relative
        ? {
            x: limits.minX + point.x * (limits.maxX - limits.minX),
            y: limits.minY + point.y * (limits.maxY - limits.minY),
          }
        : point;
      const hostRect = host.getBoundingClientRect();
      const nav = host.querySelector<HTMLElement>(
        "[data-diagram-gallery-navigation]",
      );
      const rect = nav?.getBoundingClientRect();
      const obstacle =
        rect && rect.width && rect.height
          ? {
              x: rect.left - hostRect.left,
              y: rect.top - hostRect.top,
              width: rect.width,
              height: rect.height,
            }
          : undefined;
      const toolbarRect = element.getBoundingClientRect();
      const previous = remember
        ? {
            x: toolbarRect.left - hostRect.left,
            y: toolbarRect.top - hostRect.top,
          }
        : undefined;
      const position = resolveToolbarPosition(
        desired,
        viewer,
        size,
        obstacle,
        previous,
      );
      host.style.setProperty("--diagram-toolbar-left", position.x + "px");
      host.style.setProperty("--diagram-toolbar-top", position.y + "px");
      host.style.setProperty("--diagram-toolbar-translate", "0 0");
      if (remember) {
        preference.current = normalized(position, viewer, size);
      }
    },
    [],
  );

  function savePreference() {
    if (!preference.current) return;
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(preference.current));
    } catch {
      // The live position remains usable without persistent storage.
    }
  }

  useLayoutEffect(() => {
    if (!enabled) return;
    const element = toolbar.current;
    const host = element?.parentElement;
    if (!element || !host) return;
    preference.current = readPreference();
    const sync = () => place(preference.current ?? { x: 0.5, y: 0 }, true);
    sync();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(sync);
    observer?.observe(host);
    observer?.observe(element);
    const watchNavigation = () => {
      const nav = host.querySelector("[data-diagram-gallery-navigation]");
      if (nav) observer?.observe(nav);
      sync();
    };
    watchNavigation();
    // Gallery navigation can appear or disappear while the viewer is open.
    const children = new MutationObserver(watchNavigation);
    children.observe(host, { childList: true });
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      children.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [enabled, place]);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!enabled || event.button !== 0 || drag.current) return;
    const element = toolbar.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    setDragging(true);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    const host = toolbar.current?.parentElement;
    if (!current || current.id !== event.pointerId || !host) return;
    const rect = host.getBoundingClientRect();
    place(
      {
        x: event.clientX - rect.left - current.x,
        y: event.clientY - rect.top - current.y,
      },
      false,
      true,
    );
  }

  function onPointerEnd(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    savePreference();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const distance = event.shiftKey ? 40 : 10;
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-distance, 0],
      ArrowRight: [distance, 0],
      ArrowUp: [0, -distance],
      ArrowDown: [0, distance],
    };
    const offset = offsets[event.key];
    const element = toolbar.current;
    const host = element?.parentElement;
    if (!offset || !element || !host) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = element.getBoundingClientRect();
    const parent = host.getBoundingClientRect();
    place(
      {
        x: rect.left - parent.left + offset[0],
        y: rect.top - parent.top + offset[1],
      },
      false,
      true,
    );
    savePreference();
  }

  return {
    toolbar,
    dragging,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
    onKeyDown,
  };
}
