import {
  getScrollAdapter,
  hasScrollOverflow,
  type ScrollAxis,
} from "./scrollAdapter";
export type { ScrollAxis } from "./scrollAdapter";
export type ScrollTargets = Record<ScrollAxis, HTMLElement | null>;

interface ClipBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  radii: [number, number, number, number];
}

export interface ScrollThumb {
  left: number;
  top: number;
  width: number;
  height: number;
  range: number;
  travel: number;
  position: number;
  scale: number;
  rtl: boolean;
  clip: ClipBox;
  host: HTMLElement;
}

export const axes = ["vertical", "horizontal"] as const;
const scrollOverflow = /^(auto|scroll|overlay)$/;
const clipOverflow = /^(auto|scroll|overlay|hidden|clip)$/;

export function isPage(target: HTMLElement) {
  return target === document.scrollingElement;
}

function isTopLayerHost(node: HTMLElement) {
  return node.matches("dialog[open]") || (CSS.supports("selector(:popover-open)") && node.matches(":popover-open"));
}

export function isLocalLayerHost(node: HTMLElement) {
  return node.hasAttribute("data-ss-scrollbar-host") && !isTopLayerHost(node);
}

export function getLayerHost(target: HTMLElement): HTMLElement {
  // An explicitly positioned, non-scrolling surface can host its own overlay.
  // Unlike a viewport-fixed portal, this layer moves with compositor scrolling
  // of every outer container, even while the main thread is busy rendering.
  // Never leap across another scroller: that would detach an inner thumb again.
  let local = true;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (isTopLayerHost(node)) return node;
    if (!local || node === target || !isLocalLayerHost(node)) continue;
    // Only inspect intermediary layout when an actual local host exists.
    for (let parent: HTMLElement | null = target.parentElement; parent && parent !== node; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if ((clipOverflow.test(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1) ||
          (clipOverflow.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1)) {
        local = false;
        break;
      }
    }
    if (local) return node;
  }
  return document.body;
}

function scrollable(target: HTMLElement, axis: ScrollAxis, computed?: CSSStyleDeclaration) {
  const adapter = getScrollAdapter(target);
  if (adapter) {
    const { viewport, content } = adapter.read(axis);
    return hasScrollOverflow(viewport, content);
  }
  if (target instanceof HTMLSelectElement) return false;
  const style = computed ?? getComputedStyle(target);
  const vertical = axis === "vertical";
  const overflow = vertical ? style.overflowY : style.overflowX;
  if (isPage(target)) {
    const bodyStyle = getComputedStyle(document.body);
    const bodyOverflow = vertical ? bodyStyle.overflowY : bodyStyle.overflowX;
    if (
      /^(hidden|clip)$/.test(overflow) ||
      /^(hidden|clip)$/.test(bodyOverflow)
    )
      return false;
  } else if (!scrollOverflow.test(overflow)) return false;
  return vertical
    ? target.scrollHeight > target.clientHeight + 1
    : target.scrollWidth > target.clientWidth + 1;
}

export function findScrollTargets(hit: Element | null): ScrollTargets {
  const result: ScrollTargets = { horizontal: null, vertical: null };
  const page = document.scrollingElement;
  // A virtual editor's internal DOM is not its scroll source of truth.
  let start = hit;
  for (let node = hit; node; node = node.parentElement) {
    if (node instanceof HTMLElement && getScrollAdapter(node)) {
      start = node;
      break;
    }
    if (node instanceof HTMLElement && (node === document.body || isTopLayerHost(node))) break;
  }
  for (let node = start; node; node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue;
    const computed = getScrollAdapter(node) ? undefined : getComputedStyle(node);
    for (const axis of axes) {
      if (!result[axis] && scrollable(node, axis, computed)) result[axis] = node;
    }
    if (isTopLayerHost(node)) return result;
    if (result.vertical && result.horizontal) return result;
  }
  if (page instanceof HTMLElement && hit) {
    for (const axis of axes) {
      if (!result[axis] && scrollable(page, axis)) result[axis] = page;
    }
  }
  return result;
}

function px(value: string) {
  return Math.max(0, parseFloat(value) || 0);
}

function clientBox(target: HTMLElement, computed?: CSSStyleDeclaration) {
  if (isPage(target)) {
    return {
      left: 0,
      top: 0,
      right: target.clientWidth,
      bottom: target.clientHeight,
      scaleX: 1,
      scaleY: 1,
    };
  }
  const rect = target.getBoundingClientRect();
  const style = computed ?? getComputedStyle(target);
  const leftBorder = px(style.borderLeftWidth);
  const rightBorder = px(style.borderRightWidth);
  const topBorder = px(style.borderTopWidth);
  const bottomBorder = px(style.borderBottomWidth);
  const contentBox = style.boxSizing === "content-box";
  const width = px(style.width) + (contentBox
    ? leftBorder + rightBorder + px(style.paddingLeft) + px(style.paddingRight)
    : 0);
  const height = px(style.height) + (contentBox
    ? topBorder + bottomBorder + px(style.paddingTop) + px(style.paddingBottom)
    : 0);
  const scaleX = rect.width / (width || target.offsetWidth || rect.width || 1);
  const scaleY = rect.height / (height || target.offsetHeight || rect.height || 1);
  // The overlay hides native scrollbars. Keep fractional border geometry
  // instead of rounding the client and layout measurements to whole CSS pixels.
  return {
    left: rect.left + leftBorder * scaleX,
    top: rect.top + topBorder * scaleY,
    right: rect.right - rightBorder * scaleX,
    bottom: rect.bottom - bottomBorder * scaleY,
    scaleX,
    scaleY,
  };
}

// A scrollbar uses the full track. Only its paint is clipped by rounded
// surfaces; using the radius as track padding leaves a gap at each end.
function cornerRadii(element: HTMLElement, box: ReturnType<typeof clientBox>, computed?: CSSStyleDeclaration) {
  const style = computed ?? getComputedStyle(element);
  const corners = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ];
  return corners.map((radius) => px(radius) * Math.min(box.scaleX, box.scaleY));
}

function roundedClip(
  visible: Omit<ClipBox, "radii">,
  surfaces: { box: ReturnType<typeof clientBox>; radii: number[] }[],
): ClipBox {
  const radii: ClipBox["radii"] = [0, 0, 0, 0];
  for (const { box, radii: corners } of surfaces) {
    const insets = [
      Math.max(visible.left - box.left, visible.top - box.top),
      Math.max(box.right - visible.right, visible.top - box.top),
      Math.max(box.right - visible.right, box.bottom - visible.bottom),
      Math.max(visible.left - box.left, box.bottom - visible.bottom),
    ];
    for (let i = 0; i < radii.length; i++) {
      radii[i] = Math.max(radii[i], corners[i] - insets[i]);
    }
  }
  return { ...visible, radii };
}

export function readThumb(
  target: HTMLElement,
  axis: ScrollAxis,
): ScrollThumb | null {
  if (!target.isConnected) return null;
  const style = getComputedStyle(target);
  if (!scrollable(target, axis, style)) return null;
  const vertical = axis === "vertical";
  const adapter = getScrollAdapter(target);
  const metrics = adapter?.read(axis);
  const track = adapter?.trackElement ?? target;
  const trackStyle = track === target ? style : getComputedStyle(track);
  const box = clientBox(track, trackStyle);
  const thickness = px(style.getPropertyValue("--ss-scrollbar-size")) || 4;
  const { scaleX, scaleY } = box;
  if (!scaleX || !scaleY) return null;
  // Intersect the target's client box with the viewport and clipping ancestors.
  // Top-layer surfaces escape their ordinary DOM ancestors.
  // clientWidth/clientHeight are rounded integers, whereas the layout
  // viewport and a full-window panel can end on fractional CSS pixels.
  // Keep the ordinary desktop viewport wall precise for the clipping test.
  const visualViewport = window.visualViewport;
  const viewportWidth = visualViewport?.scale === 1
    ? visualViewport.width : document.documentElement.clientWidth;
  const viewportHeight = visualViewport?.scale === 1
    ? visualViewport.height : document.documentElement.clientHeight;
  const host = getLayerHost(track);
  // Local overlays are clipped natively by outer scrollports. Calculating
  // their track from a viewport intersection would change the thumb's travel
  // as its entire component moves in or out of the outer viewport.
  const local = isLocalLayerHost(host);
  const visible = local ? {
    left: box.left, top: box.top, right: box.right, bottom: box.bottom,
  } : {
    left: Math.max(0, box.left),
    top: Math.max(0, box.top),
    right: Math.min(viewportWidth, box.right),
    bottom: Math.min(viewportHeight, box.bottom),
  };
  const surfaces = isPage(track)
    ? []
    : [{ box, radii: cornerRadii(track, box, trackStyle) }];
  for (
    let parent = track.parentElement;
    parent && track !== host && !isPage(track);
    parent = parent.parentElement
  ) {
    if (parent === document.body || parent === document.documentElement) break;
    const parentStyle = getComputedStyle(parent);
    const clipsX = clipOverflow.test(parentStyle.overflowX);
    const clipsY = clipOverflow.test(parentStyle.overflowY);
    if (!clipsX && !clipsY) {
      if (parent === host) break;
      continue;
    }
    const clip = clientBox(parent, parentStyle);
    if (clipsX) {
      visible.left = Math.max(visible.left, clip.left);
      visible.right = Math.min(visible.right, clip.right);
    }
    if (clipsY) {
      visible.top = Math.max(visible.top, clip.top);
      visible.bottom = Math.min(visible.bottom, clip.bottom);
    }
    if (clipsX && clipsY)
      surfaces.push({ box: clip, radii: cornerRadii(parent, clip, parentStyle) });
    if (parent === host) break;
  }
  if (visible.right <= visible.left || visible.bottom <= visible.top)
    return null;
  const viewport =
    metrics?.viewport ?? (vertical ? target.clientHeight : target.clientWidth);
  const content =
    metrics?.content ?? (vertical ? target.scrollHeight : target.scrollWidth);
  const range = content - viewport;
  const rtl = !adapter && !vertical && style.direction === "rtl";
  const position =
    metrics?.position ??
    (vertical ? target.scrollTop : target.scrollLeft + (rtl ? range : 0));
  const scale = vertical ? scaleY : scaleX;
  const crossSize = thickness * (vertical ? scaleX : scaleY);
  // Only real occupied space (resize handle or the other thumb)
  // shortens a track. Rounded corners clip the paint rather than its travel.
  const reserveCorner =
    !vertical && scrollable(target, "vertical", style) ? thickness : 0;
  const resizeInset =
    target instanceof HTMLTextAreaElement && style.resize !== "none" ? 14 : 0;
  const start = Math.max(
    vertical ? visible.top : visible.left,
    (vertical ? box.top : box.left) + (metrics?.insetStart ?? 0) * scale,
  );
  const end = Math.min(
    vertical ? visible.bottom : visible.right,
    (vertical ? box.bottom : box.right) -
      Math.max(reserveCorner, resizeInset) * scale,
  );
  const cross = vertical ? box.right - crossSize : box.bottom - crossSize;
  // Do not relocate a bar to an unrelated interior edge of a clipped scroller.
  if (
    vertical
      ? cross < visible.left || box.right > visible.right + 0.5
      : cross < visible.top || box.bottom > visible.bottom + 0.5
  )
    return null;
  const length = end - start;
  if (length <= 0 || range <= 0) return null;
  const size = Math.min(
    length,
    Math.max(24 * scale, (viewport / content) * length),
  );
  const travel = length - size;
  // The integer scroll dimensions can differ from the browser's fractional
  // maximum scroll position by less than a CSS pixel.
  const progress = position >= range - 1 ? 1 : Math.max(0, position / range);
  const offset = progress * travel;
  return {
    left: vertical ? cross : start + offset,
    top: vertical ? start + offset : cross,
    width: vertical ? crossSize : size,
    height: vertical ? size : crossSize,
    range,
    travel,
    position,
    scale,
    rtl,
    clip: roundedClip(visible, surfaces),
    host,
  };
}

export function setScrollPosition(
  target: HTMLElement,
  axis: ScrollAxis,
  position: number,
  thumb: ScrollThumb,
) {
  const next = Math.min(thumb.range, Math.max(0, position));
  const adapter = getScrollAdapter(target);
  if (adapter) {
    adapter.write(axis, next);
    return;
  }
  if (axis === "vertical") target.scrollTop = next;
  else target.scrollLeft = next - (thumb.rtl ? thumb.range : 0);
}

export function scrollTargetBy(target: HTMLElement, event: WheelEvent) {
  const adapter = getScrollAdapter(target);
  const unit =
    event.deltaMode === 1
      ? 16
      : event.deltaMode === 2
        ? (adapter?.read("vertical").viewport ?? target.clientHeight)
        : 1;
  if (!adapter) {
    target.scrollBy({
      top: event.deltaY * unit,
      left: event.deltaX * unit,
      behavior: "instant",
    });
    return;
  }
  const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
  const dy = event.shiftKey && !event.deltaX ? 0 : event.deltaY;
  for (const [axis, delta] of [
    ["horizontal", dx],
    ["vertical", dy],
  ] as const) {
    if (!delta) continue;
    const { viewport, content, position } = adapter.read(axis);
    adapter.write(
      axis,
      Math.min(
        Math.max(0, content - viewport),
        Math.max(0, position + delta * unit),
      ),
    );
  }
}
