"use client";
import type { ReactNode } from "react";
import type { CommandItem } from "../types";
import type { groupCommands } from "./commandSearch";
import s from "../CommandPalette.module.css";

function Highlight({
  label,
  positions,
}: {
  label: string;
  positions: readonly number[];
}) {
  const marked = new Set(positions);
  const spans: { text: string; highlighted: boolean }[] = [];
  for (let i = 0; i < label.length; i++) {
    const highlighted = marked.has(i);
    const last = spans.at(-1);
    if (last?.highlighted === highlighted) last.text += label[i];
    else spans.push({ text: label[i], highlighted });
  }
  return (
    <>
      {spans.map((span, index) =>
        span.highlighted ? <mark key={index}>{span.text}</mark> : span.text,
      )}
    </>
  );
}

function MiddleDescription({ text }: { text: string }) {
  // Keep graphemes intact. Flex shrink clips the prefix with an ellipsis
  // and exposes the end of the suffix without measuring pixel widths.
  const characters = Array.from(
    new Intl.Segmenter().segment(text),
    (part) => part.segment,
  );
  const middle = Math.ceil(characters.length / 2);
  return (
    <span className={s.middleDescription} data-command-middle-description="">
      <span className={s.descriptionStart}>
        {characters.slice(0, middle).join("")}
      </span>
      <span className={s.descriptionEnd}>
        <span>{characters.slice(middle).join("")}</span>
      </span>
    </span>
  );
}

export function CommandResults({
  groups,
  listId,
  activeId,
  keyboardNavigation,
  optionId,
  onActive,
  onSelect,
  loading,
  emptyContent,
}: {
  groups: ReturnType<typeof groupCommands>;
  listId: string;
  activeId: string | undefined;
  keyboardNavigation: boolean;
  optionId: (id: string) => string;
  onActive: (id: string) => void;
  onSelect: (item: CommandItem) => void;
  loading: boolean;
  emptyContent: ReactNode;
}) {
  return (
    <div
      className={s.results}
      data-command-results=""
      data-navigation={keyboardNavigation ? "keyboard" : "pointer"}
    >
      <div id={listId} role="listbox" aria-label="Commands" aria-busy={loading}>
        {!loading &&
          groups.map(({ label, entries }) => (
            <div
              key={label}
              role={label ? "group" : "presentation"}
              aria-label={label || undefined}
            >
              {label && (
                <div
                  className={s.groupLabel}
                  data-command-group-label=""
                  aria-hidden="true"
                >
                  {label}
                </div>
              )}
              {entries.map(({ item, highlights }) => {
                const icon = item.icon && (
                  <span
                    className={s.icon}
                    data-command-icon=""
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                );
                const label = (
                  <span className={s.label} data-command-label="">
                    {item.labelContent ?? (
                      <Highlight label={item.label} positions={highlights} />
                    )}
                  </span>
                );
                return (
                  <div
                    key={item.id}
                    id={optionId(item.id)}
                    role="option"
                    aria-label={item.label}
                    aria-description={
                      [
                        item.description,
                        typeof item.trailingContent === "string"
                          ? item.trailingContent
                          : undefined,
                        item.shortcut?.join(" + "),
                      ]
                        .filter(Boolean)
                        .join(". ") || undefined
                    }
                    aria-current={item.current || undefined}
                    aria-selected={item.id === activeId}
                    aria-disabled={item.disabled || undefined}
                    data-command-id={item.id}
                    data-current={item.current || undefined}
                    data-active={item.id === activeId}
                    data-keyboard-active={
                      (keyboardNavigation && item.id === activeId) || undefined
                    }
                    className={s.option}
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerMove={(event) => {
                      if (event.pointerType === "mouse" && !item.disabled)
                        onActive(item.id);
                    }}
                    onClick={() => {
                      if (!item.disabled) onSelect(item);
                    }}
                  >
                    {!item.description && icon}
                    <span className={s.optionText}>
                      {item.description ? (
                        <span className={s.primary} data-command-primary="">
                          {icon}
                          {label}
                        </span>
                      ) : (
                        label
                      )}
                      {item.description && (
                        <span
                          className={s.description}
                          data-command-description=""
                        >
                          {item.descriptionTruncate === "middle" ? (
                            <MiddleDescription text={item.description} />
                          ) : (
                            item.description
                          )}
                        </span>
                      )}
                    </span>
                    {item.trailingContent != null && (
                      <span
                        className={s.trailing}
                        data-command-trailing=""
                        aria-hidden="true"
                      >
                        {item.trailingContent}
                      </span>
                    )}
                    {!!item.shortcut?.length && (
                      <span className={s.keys}>
                        {item.shortcut.map((key, i) => (
                          <kbd key={i}>{key}</kbd>
                        ))}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      {(loading || !groups.length) && (
        <div role="status" className={s.empty}>
          {loading ? "Loading commands…" : emptyContent}
        </div>
      )}
    </div>
  );
}
