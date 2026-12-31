import { useLayoutEffect, type RefObject } from "react";
import { getActiveModal, subscribeModal } from "./modalLayer";

type Side = "top" | "bottom" | "left" | "right";
type Align = "start" | "center" | "end";

interface FloatingOptions {
  side?: Side;
  align?: Align;
  gap?: number;
  matchWidth?: boolean;
  stableSide?: boolean;
}

const opposite: Record<Side, Side> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** Native manual popovers keep DOM ownership, theme inheritance and focus
 * inside the modal while escaping ancestor clipping and stacking contexts. */
export function useFloatingLayer(
  anchorRef: RefObject<Element | null>,
  panelRef: RefObject<HTMLElement | null>,
  open: boolean,
  {
    side = "bottom",
    align = "start",
    gap = 6,
    matchWidth = false,
    stableSide = false,
  }: FloatingOptions = {},
) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!open || !anchor || !panel || typeof panel.showPopover !== "function")
      return;

    let frame = 0;
    let lockedPlacement: Side | undefined;
    const owner = anchor.closest("dialog");
    const position = () => {
      if (!panel.matches(":popover-open")) return;
      const rect = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const right =
        (viewport?.offsetLeft ?? 0) +
        (viewport?.width ?? document.documentElement.clientWidth) -
        8;
      const bottom =
        (viewport?.offsetTop ?? 0) +
        (viewport?.height ?? document.documentElement.clientHeight) -
        8;
      const available = {
        top: rect.top - top - gap,
        bottom: bottom - rect.bottom - gap,
        left: rect.left - left - gap,
        right: right - rect.right - gap,
      };
      panel.style.setProperty(
        "--ss-floating-width",
        Math.max(0, right - left) + "px",
      );
      panel.style.setProperty(
        "--ss-floating-height",
        Math.max(0, bottom - top) + "px",
      );
      if (matchWidth)
        panel.style.setProperty(
          "--ss-floating-anchor-width",
          Math.min(rect.width, Math.max(0, right - left)) + "px",
        );
      const width = panel.getBoundingClientRect().width;
      // scrollHeight includes the full content even when previously constrained.
      const naturalHeight = Math.min(
        panel.scrollHeight + panel.offsetHeight - panel.clientHeight,
        parseFloat(getComputedStyle(panel).maxHeight) || Infinity,
      );
      let placement = lockedPlacement ?? side;
      const required =
        side === "top" || side === "bottom" ? naturalHeight : width;
      if (
        (!stableSide || lockedPlacement === undefined) &&
        available[side] < required &&
        available[opposite[side]] > available[side]
      )
        placement = opposite[side];
      if (stableSide && lockedPlacement === undefined) lockedPlacement = placement;
      const vertical = placement === "top" || placement === "bottom";
      if (vertical)
        panel.style.setProperty(
          "--ss-floating-height",
          Math.max(0, available[placement]) + "px",
        );
      const box = panel.getBoundingClientRect();
      const rtl = getComputedStyle(anchor).direction === "rtl";
      const horizontalAlign =
        rtl && align !== "center"
          ? align === "start"
            ? "end"
            : "start"
          : align;
      let x: number;
      let y: number;
      if (vertical) {
        x =
          horizontalAlign === "start"
            ? rect.left
            : horizontalAlign === "end"
              ? rect.right - box.width
              : rect.left + (rect.width - box.width) / 2;
        y =
          placement === "bottom"
            ? rect.bottom + gap
            : rect.top - gap - box.height;
      } else {
        x =
          placement === "right"
            ? rect.right + gap
            : rect.left - gap - box.width;
        y =
          align === "start"
            ? rect.top
            : align === "end"
              ? rect.bottom - box.height
              : rect.top + (rect.height - box.height) / 2;
      }
      panel.style.left = clamp(x, left, right - box.width) + "px";
      panel.style.top = clamp(y, top, bottom - box.height) + "px";
      panel.dataset.ssPlacement = placement;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const sync = () => {
      const modal = getActiveModal();
      if ((owner && !owner.open) || (modal && !modal.contains(anchor))) {
        if (panel.matches(":popover-open")) panel.hidePopover();
        return;
      }
      if (!panel.matches(":popover-open")) panel.showPopover();
      position();
    };
    panel.setAttribute("popover", "manual");
    panel.dataset.ssFloating = "";
    sync();
    const unsubscribe = subscribeModal(sync);
    const ownerObserver = owner ? new MutationObserver(sync) : null;
    ownerObserver?.observe(owner!, {
      attributes: true,
      attributeFilter: ["open"],
    });
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(schedule);
    observer?.observe(anchor);
    observer?.observe(panel);
    const intersection =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            panel.style.visibility = entry.isIntersecting ? "" : "hidden";
            if (entry.isIntersecting) schedule();
          });
    intersection?.observe(anchor);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      intersection?.disconnect();
      ownerObserver?.disconnect();
      unsubscribe();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      if (panel.matches(":popover-open")) panel.hidePopover();
      panel.removeAttribute("popover");
      delete panel.dataset.ssFloating;
      delete panel.dataset.ssPlacement;
      for (const property of [
        "left",
        "top",
        "visibility",
        "--ss-floating-width",
        "--ss-floating-height",
        "--ss-floating-anchor-width",
      ])
        panel.style.removeProperty(property);
    };
  }, [anchorRef, panelRef, open, side, align, gap, matchWidth, stableSide]);
}
