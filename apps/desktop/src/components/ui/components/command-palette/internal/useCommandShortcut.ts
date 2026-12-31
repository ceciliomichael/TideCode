"use client";
import { useEffect, type RefObject } from "react";
import { getActiveModal } from "../../../utilities/modalLayer";

export function matchesCommandShortcut(event: KeyboardEvent, shortcut: string) {
  const parts = shortcut
    .toLowerCase()
    .split("+")
    .map((part) => part.trim());
  const key = parts.pop();
  if (
    !key ||
    !parts.length ||
    parts.some(
      (part) => !["mod", "ctrl", "meta", "alt", "shift"].includes(part),
    )
  )
    return false;
  const mod = parts.includes("mod");
  const ctrl = parts.includes("ctrl");
  const meta = parts.includes("meta");
  if (mod && (ctrl || meta)) return false;
  const primary = mod
    ? event.ctrlKey !== event.metaKey
    : event.ctrlKey === ctrl && event.metaKey === meta;
  return (
    primary &&
    event.altKey === parts.includes("alt") &&
    event.shiftKey === parts.includes("shift") &&
    event.key.toLowerCase() === key
  );
}

export function useCommandShortcut(
  shortcut: string | undefined,
  dialog: RefObject<HTMLDialogElement | null>,
  open: boolean,
  setOpen: (open: boolean) => void,
) {
  useEffect(() => {
    if (!shortcut) return;
    function keydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        !matchesCommandShortcut(event, shortcut!)
      )
        return;
      const active = getActiveModal();
      if (active && active !== dialog.current) return;
      event.preventDefault();
      if (!open) setOpen(true);
      else dialog.current?.querySelector("input")?.focus();
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [shortcut, dialog, open, setOpen]);
}
