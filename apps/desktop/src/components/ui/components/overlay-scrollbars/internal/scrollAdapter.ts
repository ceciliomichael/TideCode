export type ScrollAxis = "horizontal" | "vertical";

/** Integer layout metrics can disagree by one CSS pixel at fractional scaling. */
export function hasScrollOverflow(viewport: number, content: number) {
  return viewport > 0 && content > viewport + 1;
}

export interface ScrollMetrics {
  viewport: number;
  content: number;
  position: number;
  /** Distance from the target's leading edge to the scrollable track. */
  insetStart?: number;
}

export interface ScrollAdapter {
  /** Real viewport wall when the virtual editor rounds its internal DOM. */
  trackElement?: HTMLElement;
  read: (axis: ScrollAxis) => ScrollMetrics;
  write: (axis: ScrollAxis, position: number) => void;
}

export const overlayScrollbarAttribute = "data-ss-overlay-scrollbars";
export const scrollAdapterChangeEvent = "ss-scroll-adapter-change";

const adapters = new WeakMap<HTMLElement, ScrollAdapter>();

export function getScrollAdapter(target: HTMLElement) {
  return adapters.get(target);
}

export function registerScrollAdapter(
  target: HTMLElement,
  adapter: ScrollAdapter,
) {
  adapters.set(target, adapter);
  notifyScrollAdapter(target);
  return () => {
    if (adapters.get(target) === adapter) {
      adapters.delete(target);
      notifyScrollAdapter(target);
    }
  };
}

export function notifyScrollAdapter(target: HTMLElement) {
  target.dispatchEvent(new Event(scrollAdapterChangeEvent, { bubbles: true }));
}
