"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "../dialog/Dialog";
import { Input } from "../input/Input";
import { cx } from "../../utilities/classes";
import { Arrow } from "../../utilities/Arrow";
import { useControllableState } from "../../utilities/useControllableState";
import { useMergedRef } from "../../utilities/useMergedRef";
import { groupCommands, searchCommands } from "./internal/commandSearch";
import { CommandResults } from "./internal/CommandResults";
import { useCommandShortcut } from "./internal/useCommandShortcut";
import type { CommandItem, CommandPaletteProps } from "./types";
import s from "./CommandPalette.module.css";
export type { CommandItem, CommandFilter, CommandPaletteProps } from "./types";

export function CommandPalette({
  items,
  open: controlled,
  defaultOpen = false,
  onOpenChange,
  value: controlledQuery,
  defaultValue = "",
  onValueChange,
  title = "Command palette",
  searchLabel = "Search commands",
  placeholder = "Type a command or search…",
  shortcut,
  filter = "fuzzy",
  loading = false,
  emptyContent = "No commands found.",
  showFooter = true,
  size = "lg",
  closeOnSelect = true,
  className,
  ref,
  onKeyDown,
  onPointerMove,
  ...native
}: CommandPaletteProps) {
  const [open, setOpen] = useControllableState(
    controlled,
    defaultOpen,
    onOpenChange,
  );
  const [query, setQuery, resetQuery] = useControllableState(
    controlledQuery,
    defaultValue,
    onValueChange,
  );
  const [active, setActive] = useState<{ query: string; id: string } | null>(
    null,
  );
  const [keyboardNavigation, setKeyboardNavigation] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(dialog, ref);
  const id = useId();
  const listId = id + "-commands";
  const optionId = (itemId: string) =>
    id + "-option-" + encodeURIComponent(itemId);
  const groups = useMemo(
    () => groupCommands(searchCommands(items, query, filter)),
    [items, query, filter],
  );
  const enabled = loading
    ? []
    : groups
        .flatMap((group) => group.entries.map((entry) => entry.item))
        .filter((item) => !item.disabled);
  const activeItem =
    (active?.query === query &&
      enabled.find((item) => item.id === active.id)) ||
    enabled[0];
  const activeId = activeItem?.id;

  useCommandShortcut(shortcut, dialog, open, setOpen);
  useEffect(() => {
    if (open) {
      input.current?.focus();
    } else {
      resetQuery();
      setActive(null);
      setKeyboardNavigation(false);
    }
  }, [open, resetQuery]);
  useEffect(() => {
    if (open && keyboardNavigation && activeId !== undefined) {
      document
        .getElementById(id + "-option-" + encodeURIComponent(activeId))
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [open, keyboardNavigation, activeId, id, query]);

  function choose(item: CommandItem) {
    if (loading || item.disabled) return;
    if (closeOnSelect) setOpen(false);
    item.onSelect();
  }
  function move(direction: number) {
    if (!enabled.length) return;
    const index = enabled.findIndex((item) => item.id === activeId);
    const next = (index + direction + enabled.length) % enabled.length;
    setActive({ query, id: enabled[next].id });
  }

  return (
    <Dialog
      {...native}
      ref={mergedRef}
      title={title}
      open={open}
      onOpenChange={setOpen}
      size={size}
      hideClose
      className={cx(s.dialog, className)}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        if (event.pointerType === "mouse") setKeyboardNavigation(false);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.target !== input.current ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setKeyboardNavigation(true);
          move(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter") {
          event.preventDefault();
          if (activeItem) choose(activeItem);
        }
      }}
    >
      <div className={s.content} data-command-palette="">
        <div className={s.search} data-command-search="">
          <div className={s.searchField}>
            <Input
              ref={input}
              autoFocus
              type="text"
              role="combobox"
              aria-label={searchLabel}
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={listId}
              aria-activedescendant={
                open && activeId !== undefined ? optionId(activeId) : undefined
              }
              autoComplete="off"
              spellCheck={false}
              placeholder={placeholder}
              value={query}
              leadingIcon={
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m16 16 4 4" />
                </svg>
              }
              onValueChange={(next) => {
                setKeyboardNavigation(true);
                setActive(null);
                setQuery(next);
              }}
            />
          </div>
        </div>
        <CommandResults
          groups={groups}
          listId={listId}
          activeId={activeId}
          keyboardNavigation={keyboardNavigation}
          optionId={optionId}
          onActive={(itemId) => setActive({ query, id: itemId })}
          onSelect={choose}
          loading={loading}
          emptyContent={emptyContent}
        />
        {showFooter && (
          <footer
            className={s.footer}
            data-command-footer=""
            aria-hidden="true"
          >
            <span>
              <kbd aria-label="Up">
                <Arrow direction="up" />
              </kbd>
              <kbd aria-label="Down">
                <Arrow direction="down" />
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd><span className={s.keyLabel}>Enter</span></kbd> Select
            </span>
            <span>
              <kbd><span className={s.keyLabel}>Esc</span></kbd> Close
            </span>
          </footer>
        )}
      </div>
    </Dialog>
  );
}
