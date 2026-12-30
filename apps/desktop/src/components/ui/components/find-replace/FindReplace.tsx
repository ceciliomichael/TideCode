"use client";
import { useId, useRef, type ReactNode } from "react";
import { Card } from "../card/Card";
import { Input } from "../input/Input";
import { IconButton } from "../button/Button";
import { Toggle } from "../toggle/Toggle";
import { Tooltip } from "../tooltip/Tooltip";
import { ButtonGroup } from "../button-group/ButtonGroup";
import { Separator } from "../separator/Separator";
import { CloseIcon } from "../../utilities/CloseIcon";
import { Arrow } from "../../utilities/Arrow";
import { cx } from "../../utilities/classes";
import { useControllableState } from "../../utilities/useControllableState";
import type {
  ControlSize,
  RootProps,
  FieldVariant,
} from "../../utilities/types";
import { useFindReplace, type UseFindReplaceProps } from "./useFindReplace";
import type { FindOptions } from "./searchText";
import {
  VscReplace,
  VscReplaceAll,
  VscPreserveCase,
  VscCaseSensitive,
  VscWholeWord,
  VscRegex,
} from "./internal/findReplaceIcons";
import s from "./FindReplace.module.css";

export type FindReplaceIcon =
  | "expand"
  | "collapse"
  | "previous"
  | "next"
  | "close"
  | "matchCase"
  | "wholeWord"
  | "regex"
  | "preserveCase"
  | "replace"
  | "replaceAll";

export interface FindReplaceProps
  extends RootProps<"div">,
    UseFindReplaceProps {
  label?: string;
  variant?: "inline" | "floating";
  size?: ControlSize;
  inputVariant?: FieldVariant;
  background?: string;
  allowReplace?: boolean;
  replaceOpen?: boolean;
  defaultReplaceOpen?: boolean;
  onReplaceOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  autoFocus?: boolean;
  findPlaceholder?: string;
  replacePlaceholder?: string;
  icons?: Partial<Record<FindReplaceIcon, ReactNode>>;
}

function Glyph({ name }: { name: FindReplaceIcon }) {
  if (name === "close") return <CloseIcon />;
  if (name === "matchCase") return <VscCaseSensitive />;
  if (name === "wholeWord") return <VscWholeWord />;
  if (name === "regex") return <VscRegex />;
  if (name === "preserveCase") return <VscPreserveCase />;
  if (name === "replace") return <VscReplace />;
  if (name === "replaceAll") return <VscReplaceAll />;
  if (name === "previous") return <Arrow direction="up" />;
  if (name === "next") return <Arrow direction="down" />;
  const paths = {
    expand: "m6 4 4 4-4 4",
    collapse: "m4 6 4 4 4-4",
  };
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="var(--ss-stroke-width, 1.5px)"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function FindReplaceDisclosure({
  open, controls, onToggle, size = "sm", disabled, icon,
}: {
  open: boolean;
  controls: string;
  onToggle: () => void;
  size?: ControlSize;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className={s.disclosure}>
      <IconButton className={s.disclosureButton} label={open ? "Hide replace" : "Show replace"}
        size={size} variant="ghost" disabled={disabled} aria-expanded={open} aria-controls={controls} onClick={onToggle}>
        {icon ?? <Glyph name={open ? "collapse" : "expand"} />}
      </IconButton>
      <Separator orientation="vertical" decorative className={s.separator} />
    </div>
  );
}

export function FindReplace({
  text,
  defaultText,
  onTextChange,
  query,
  defaultQuery,
  onQueryChange,
  replacement,
  defaultReplacement,
  onReplacementChange,
  options,
  defaultOptions,
  onOptionsChange,
  onMatchChange,
  enabledOptions,
  disabled = false,
  readOnly = false,
  label = "Find and replace",
  variant = "inline",
  size = "sm",
  inputVariant = "default",
  background,
  allowReplace = true,
  replaceOpen: controlledOpen,
  defaultReplaceOpen = false,
  onReplaceOpenChange,
  onClose,
  autoFocus = false,
  findPlaceholder = "Find",
  replacePlaceholder = "Replace",
  icons,
  className,
  onKeyDown,
  ...props
}: FindReplaceProps) {
  const search = useFindReplace({
    text,
    defaultText,
    onTextChange,
    query,
    defaultQuery,
    onQueryChange,
    replacement,
    defaultReplacement,
    onReplacementChange,
    options,
    defaultOptions,
    onOptionsChange,
    onMatchChange,
    enabledOptions,
    disabled,
    readOnly,
  });
  const [requestedOpen, setOpen] = useControllableState(
    controlledOpen,
    defaultReplaceOpen,
    onReplaceOpenChange,
  );
  const open = allowReplace && requestedOpen;
  const id = useId();
  const findRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const icon = (name: FindReplaceIcon) =>
    icons?.[name] ?? <Glyph name={name} />;
  const enabled = (key: keyof FindOptions) =>
    !enabledOptions || enabledOptions.includes(key);
  function action(
    name: FindReplaceIcon,
    title: string,
    run: () => void,
    blocked = false,
  ) {
    return (
      <Tooltip content={title}>
        <IconButton
          size={size}
          variant="ghost"
          label={title}
          disabled={disabled || blocked}
          onClick={() => {
            run();
            if (name === "replace" || name === "replaceAll") {
              replaceRef.current?.focus({ preventScroll: true });
            }
          }}
        >
          {icon(name)}
        </IconButton>
      </Tooltip>
    );
  }
  function toggle(key: keyof FindOptions, title: string) {
    if (!enabled(key)) return null;
    return (
      <Tooltip content={title}>
        <Toggle
          size={size}
          label={title}
          iconOnly
          pressed={search.options[key]}
          onPressedChange={(value) => search.setOption(key, value)}
          disabled={disabled}
        >
          {icon(key)}
        </Toggle>
      </Tooltip>
    );
  }
  const status =
    search.error ??
    (!search.query
      ? "Find text"
      : !search.matches.length
        ? "No results"
        : search.index + 1 + " of " + search.matches.length);
  return (
    <Card
      {...props}
      role={props.role ?? "search"}
      aria-label={
        props["aria-labelledby"] ? undefined : (props["aria-label"] ?? label)
      }
      className={cx(s.root, className)}
      variant={variant === "floating" ? "default" : "flat"}
      background={
        background ?? (variant === "floating" ? "secondary" : undefined)
      }
      data-find-replace=""
      data-size={size}
      data-presentation={variant}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented && event.key === "Escape" && onClose) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className={s.layout}>
        {allowReplace && (
          <FindReplaceDisclosure open={open} controls={id} size={size} disabled={disabled}
            icon={icon(open ? "collapse" : "expand")} onToggle={() => {
              if (open && replaceRef.current === document.activeElement) findRef.current?.focus();
              setOpen(!open);
            }} />
        )}
        <div className={s.fields}>
          <div className={s.row}>
            <Input
              className={s.input}
              size={size}
              variant={inputVariant}
              ref={findRef}
              aria-label="Find"
              autoFocus={autoFocus}
              autoComplete="off"
              spellCheck={false}
              placeholder={findPlaceholder}
              value={search.query}
              onValueChange={search.setQuery}
              disabled={disabled}
              aria-invalid={!!search.error}
              aria-describedby={id + "-status"}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (event.shiftKey) search.previous();
                  else search.next();
                }
              }}
            />
            <ButtonGroup className={s.actions} label="Search options">
              {toggle("matchCase", "Match case")}
              {toggle("wholeWord", "Match whole word")}
              {toggle("regex", "Use regular expression")}
            </ButtonGroup>
            <span
              className={s.status}
              id={id + "-status"}
              role="status"
              data-error={!!search.error}
            >
              {status}
            </span>
            <ButtonGroup className={s.actions} label="Match navigation">
              {action(
                "previous",
                "Previous match",
                search.previous,
                search.index < 0,
              )}
              {action("next", "Next match", search.next, search.index < 0)}
              {onClose && action("close", "Close find and replace", onClose)}
            </ButtonGroup>
          </div>
          <div id={id} className={s.row} hidden={!open}>
            <Input
              className={s.input}
              size={size}
              variant={inputVariant}
              ref={replaceRef}
              aria-label="Replace"
              placeholder={replacePlaceholder}
              value={search.replacement}
              onValueChange={search.setReplacement}
              disabled={disabled || readOnly}
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  search.replaceCurrent();
                }
              }}
            />
            <ButtonGroup className={s.actions} label="Replacement actions">
              {action(
                "replace",
                "Replace current match",
                search.replaceCurrent,
                !search.canReplace,
              )}
              {action(
                "replaceAll",
                "Replace all matches",
                search.replaceAll,
                !search.canReplace,
              )}
              {toggle("preserveCase", "Preserve case")}
            </ButtonGroup>
          </div>
        </div>
      </div>
    </Card>
  );
}
export { useFindReplace } from "./useFindReplace";
export type { UseFindReplaceProps } from "./useFindReplace";
export type { FindOptions, TextMatch, SearchResult } from "./searchText";
