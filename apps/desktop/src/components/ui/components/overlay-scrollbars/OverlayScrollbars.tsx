"use client";

import { useEffect } from "react";
import {
  axes,
  findScrollTargets,
  isLocalLayerHost,
  readThumb,
  setScrollPosition,
  scrollTargetBy,
  type ScrollAxis,
  type ScrollTargets,
  type ScrollThumb,
} from "./internal/scrollGeometry";
import {
  overlayScrollbarAttribute as attribute,
  scrollAdapterChangeEvent,
} from "./internal/scrollAdapter";
import s from "./OverlayScrollbars.module.css";

interface Bar {
  layer: HTMLDivElement;
  thumb: HTMLDivElement;
  target: HTMLElement | null;
  geometry: ScrollThumb | null;
}
interface Drag {
  axis: ScrollAxis;
  target: HTMLElement;
  pointerId: number;
  start: number;
  geometry: ScrollThumb;
}

const enabledMedia =
  "(hover: hover) and (pointer: fine) and (forced-colors: none)";

function createBar(axis: ScrollAxis): Bar {
  const layer = document.createElement("div");
  layer.className = s.layer;
  layer.setAttribute("data-ss-scrollbar-layer", "");
  layer.setAttribute("aria-hidden", "true");
  const thumb = document.createElement("div");
  thumb.className = s.thumb;
  thumb.setAttribute("data-ss-scrollbar-thumb", axis);
  layer.append(thumb);
  return { layer, thumb, target: null, geometry: null };
}

function hide(bar: Bar) {
  bar.target = null;
  bar.geometry = null;
  bar.thumb.style.display = "none";
  bar.layer.remove();
}

function paint(bar: Bar, target: HTMLElement | null, axis: ScrollAxis) {
  const geometry = target && readThumb(target, axis);
  if (!target || !geometry) {
    hide(bar);
    return;
  }
  const { host } = geometry;
  const local = isLocalLayerHost(host);
  if (bar.layer.hasAttribute("data-local") !== local)
    bar.layer.toggleAttribute("data-local", local);
  if (bar.layer.parentElement !== host) host.append(bar.layer);
  const rect = bar.layer.getBoundingClientRect();
  const layerStyle = getComputedStyle(bar.layer);
  const sx = rect.width / (parseFloat(layerStyle.width) || bar.layer.offsetWidth || rect.width || 1);
  const sy = rect.height / (parseFloat(layerStyle.height) || bar.layer.offsetHeight || rect.height || 1);
  if (!sx || !sy) {
    hide(bar);
    return;
  }
  const { clip } = geometry;
  // Snap the paint and the clip to the same physical pixel grid. At Windows
  // fractional scaling, independent rasterization can leave a one-pixel seam.
  const dpr = window.devicePixelRatio || 1;
  const snap = (value: number) => Math.round(value * dpr) / dpr;
  const inset = [
    (snap(clip.top) - rect.top) / sy,
    (rect.right - snap(clip.right)) / sx,
    (rect.bottom - snap(clip.bottom)) / sy,
    (snap(clip.left) - rect.left) / sx,
  ].map((value) => value + "px");
  const radiusX = clip.radii.map((radius) => radius / sx + "px");
  const radiusY = clip.radii.map((radius) => radius / sy + "px");
  const clipPath = `inset(${inset.join(" ")} round ${radiusX.join(" ")} / ${radiusY.join(" ")})`;
  if (bar.layer.style.clipPath !== clipPath) bar.layer.style.clipPath = clipPath;
  const style = getComputedStyle(target);
  for (const token of ["--ss-scrollbar-thumb", "--ss-scrollbar-thumb-hover"]) {
    const value = style.getPropertyValue(token);
    if (bar.thumb.style.getPropertyValue(token) !== value) bar.thumb.style.setProperty(token, value);
  }
  const right = snap(geometry.left + geometry.width);
  const bottom = snap(geometry.top + geometry.height);
  // Anchor the cross-axis thickness to the wall after rounding it once.
  const left = axis === "vertical"
    ? right - Math.max(1, Math.round(geometry.width * dpr + 0.001)) / dpr
    : snap(geometry.left);
  const top = axis === "horizontal"
    ? bottom - Math.max(1, Math.round(geometry.height * dpr + 0.001)) / dpr
    : snap(geometry.top);
  const thumbStyle = bar.thumb.style;
  // Position changes on every wheel frame. Keep the thumb's stable layout
  // dimensions and clipping separate from its compositor translation.
  const width = (right - left) / sx + "px";
  const height = (bottom - top) / sy + "px";
  const transform = "translate3d(" + (left - rect.left) / sx + "px," +
    (top - rect.top) / sy + "px,0)";
  if (thumbStyle.display !== "block") thumbStyle.display = "block";
  if (thumbStyle.width !== width) thumbStyle.width = width;
  if (thumbStyle.height !== height) thumbStyle.height = height;
  if (thumbStyle.transform !== transform) thumbStyle.transform = transform;
  bar.target = target;
  bar.geometry = geometry;
}

/**
 * Mount once at the application root. Native and registered virtual scrollers
 * own their positions and interactions; only the visible thumbs overlay.
 */
export function OverlayScrollbars() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.hasAttribute(attribute)) return;
    if (
      !CSS.supports("scrollbar-width", "none") &&
      !CSS.supports("selector(::-webkit-scrollbar)")
    )
      return;
    const media = window.matchMedia(enabledMedia);
    let enabled = media.matches;
    let pointer: { x: number; y: number } | null = null;
    let targets: ScrollTargets = { horizontal: null, vertical: null };
    let drag: Drag | null = null;
    let frame = 0;
    const bars = {
      vertical: createBar("vertical"),
      horizontal: createBar("horizontal"),
    };
    const observed = new Set<HTMLElement>();
    const resize =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    const mutations = new MutationObserver((records) => {
      // Painting our own bars must not trigger a continuous observer loop.
      if (
        records.some(
          ({ target }) =>
            !(
              target instanceof Element &&
              target.closest("[data-ss-scrollbar-layer]")
            ),
        )
      )
        schedule();
    });

    function schedule() {
      if (enabled && (pointer || drag) && !frame)
        frame = requestAnimationFrame(update);
    }

    function observe(next: ScrollTargets) {
      const elements = new Set(
        Object.values(next).filter(
          (item): item is HTMLElement => item !== null,
        ),
      );
      if (
        elements.size === observed.size &&
        [...elements].every((item) => observed.has(item))
      )
        return;
      resize?.disconnect();
      observed.clear();
      for (const item of elements) {
        resize?.observe(item);
        observed.add(item);
      }
    }

    function update() {
      frame = 0;
      if (!enabled) return;
      if (!drag && pointer) {
        const hit = document.elementFromPoint(pointer.x, pointer.y);
        if (!hit?.closest("[data-ss-scrollbar-layer]"))
          targets = findScrollTargets(hit);
      } else if (!drag) {
        targets = { horizontal: null, vertical: null };
      }
      observe(targets);
      for (const axis of axes) paint(bars[axis], targets[axis], axis);
      if (
        drag &&
        (!drag.target.isConnected || bars[drag.axis].target !== drag.target)
      )
        clearDrag();
    }

    function clearDrag() {
      if (!drag) return;
      const { thumb } = bars[drag.axis];
      const id = drag.pointerId;
      drag = null;
      thumb.removeAttribute("data-dragging");
      if (thumb.hasPointerCapture(id)) thumb.releasePointerCapture(id);
    }

    function clear() {
      pointer = null;
      clearDrag();
      targets = { horizontal: null, vertical: null };
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      observe(targets);
      for (const axis of axes) hide(bars[axis]);
    }

    function onMediaChange(event?: MediaQueryListEvent) {
      enabled = event?.matches ?? media.matches;
      if (enabled) {
        root.setAttribute(attribute, "");
        schedule();
      } else {
        clear();
        root.removeAttribute(attribute);
      }
    }

    function move(event: PointerEvent) {
      if (!enabled || event.pointerType === "touch") return;
      pointer = { x: event.clientX, y: event.clientY };
      if (drag && drag.pointerId === event.pointerId) {
        const { axis, target, start, geometry } = drag;
        const coordinate = axis === "vertical" ? event.clientY : event.clientX;
        const delta = geometry.travel
          ? ((coordinate - start) / geometry.travel) * geometry.range
          : 0;
        setScrollPosition(target, axis, geometry.position + delta, geometry);
      }
      schedule();
    }

    function leave(event: PointerEvent) {
      if (!event.relatedTarget && !drag) clear();
    }

    function finish(event: PointerEvent) {
      if (drag?.pointerId !== event.pointerId) return;
      clearDrag();
      pointer =
        event.type === "pointercancel"
          ? null
          : { x: event.clientX, y: event.clientY };
      schedule();
      if (!pointer) clear();
    }

    for (const axis of axes) {
      const bar = bars[axis];
      bar.thumb.addEventListener("pointerdown", (event) => {
        if (
          event.button !== 0 ||
          !bar.target ||
          !bar.geometry ||
          !bar.geometry.travel
        )
          return;
        event.preventDefault();
        bar.thumb.setPointerCapture(event.pointerId);
        drag = {
          axis,
          target: bar.target,
          pointerId: event.pointerId,
          start: axis === "vertical" ? event.clientY : event.clientX,
          geometry: bar.geometry,
        };
        bar.thumb.setAttribute("data-dragging", "");
      });
      bar.thumb.addEventListener("lostpointercapture", finish);
      bar.thumb.addEventListener(
        "wheel",
        (event) => {
          if (!bar.target || event.ctrlKey) return;
          event.preventDefault();
          scrollTargetBy(bar.target, event);
        },
        { passive: false },
      );
    }

    onMediaChange();
    media.addEventListener("change", onMediaChange);
    document.addEventListener("pointerover", move, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerout", leave, true);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", finish, true);
    document.addEventListener("scroll", schedule, true);
    document.addEventListener(scrollAdapterChangeEvent, schedule, true);
    document.addEventListener("input", schedule, true);
    document.addEventListener("toggle", schedule, true);
    document.addEventListener("transitionend", schedule, true);
    window.addEventListener("resize", schedule);
    window.addEventListener("blur", clear);
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "open", "hidden", "data-theme"],
    });

    return () => {
      clear();
      root.removeAttribute(attribute);
      resize?.disconnect();
      mutations.disconnect();
      media.removeEventListener("change", onMediaChange);
      document.removeEventListener("pointerover", move, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerout", leave, true);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", finish, true);
      document.removeEventListener("scroll", schedule, true);
      document.removeEventListener(scrollAdapterChangeEvent, schedule, true);
      document.removeEventListener("input", schedule, true);
      document.removeEventListener("toggle", schedule, true);
      document.removeEventListener("transitionend", schedule, true);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return null;
}
