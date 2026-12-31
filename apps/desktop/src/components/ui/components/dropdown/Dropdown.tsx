"use client";
import "../../utilities/focusModality";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cx } from "../../utilities/classes";
import type {
  ElementProps,
  ValueState,
  ControlSize,
  FieldVariant,
  OpenState,
} from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { useFormReset } from "../../utilities/useFormReset";
import { useMergedRef } from "../../utilities/useMergedRef";
import { Chevron } from "../../utilities/Chevron";
import { useFloatingLayer } from "../../utilities/useFloatingLayer";
import { TooltipLabel } from "../tooltip/internal/TooltipLabel";
import s from "./Dropdown.module.css";
export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  icon?: ReactNode;
}
export interface DropdownProps
  extends ElementProps<
      "button",
      "type" | "children" | "value" | "defaultValue" | "onChange"
    >,
    ValueState<string>,
    OpenState {
  label: string;
  options: DropdownOption[];
  leadingIcon?: ReactNode;
  size?: ControlSize;
  variant?: FieldVariant;
  disabled?: boolean;
  placeholder?: string;
}
export function Dropdown({
  label,
  value: controlled,
  defaultValue = "",
  options,
  onValueChange,
  leadingIcon,
  size = "md",
  variant = "default",
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  className,
  ref,
  onClick,
  onKeyDown,
  name,
  disabled,
  placeholder = "Select option",
  ...props
}: DropdownProps) {
  const id = useId();
  const [value, setValue, reset] = useControllableState(
    controlled,
    defaultValue,
    onValueChange,
  );
  const selectedLabel =
    options.find((o) => o.value === value)?.label ?? placeholder;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const mergedRef = useMergedRef(trigger, ref);
  useFormReset(trigger, reset, props.form);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useControllableState(
    controlledOpen,
    defaultOpen,
    onOpenChange,
  );
  useFloatingLayer(trigger, list, open && !disabled, { matchWidth: true });
  function selectedIndex(last = false) {
    const selected = options.findIndex((o) => o.value === value && !o.disabled);
    if (selected >= 0) return selected;
    return last
      ? options.map((o) => !o.disabled).lastIndexOf(true)
      : options.findIndex((o) => !o.disabled);
  }
  const [active, setActive] = useState(() => selectedIndex());
  const [keyboardNavigation, setKeyboardNavigation] = useState(false);
  function show(last = false, keyboard = false) {
    if (disabled) return;
    const index = selectedIndex(last);
    if (index < 0) return;
    setKeyboardNavigation(keyboard);
    setActive(index);
    setOpen(true);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function select(index: number) {
    const option = options[index];
    if (!disabled && option && !option.disabled) {
      setValue(option.value);
      close();
    }
  }
  useEffect(() => {
    if (open && !disabled) {
      list.current?.focus();
      list.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [open, disabled]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open, setOpen]);
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      select(active);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    setKeyboardNavigation(true);
    const step = e.key === "ArrowUp" || e.key === "End" ? -1 : 1;
    let index =
      e.key === "Home" ? -1 : e.key === "End" ? options.length : active;
    for (let i = 0; i < options.length; i++) {
      index = (index + step + options.length) % options.length;
      if (!options[index].disabled) {
        setActive(index);
        document
          .getElementById(id + "-" + index)
          ?.scrollIntoView?.({ block: "nearest" });
        break;
      }
    }
  }
  return (
    <div ref={root} className={s.root}>
      <button
        {...props}
        ref={mergedRef}
        type="button"
        className={cx(s.trigger, s[size], s[variant], className)}
        aria-label={props["aria-label"] ?? label}
        aria-haspopup="listbox"
        aria-expanded={open && !disabled}
        aria-controls={open && !disabled ? id : undefined}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) open ? setOpen(false) : show(false, event.detail === 0);
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (e.defaultPrevented) return;
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            close();
            return;
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show(e.key === "ArrowUp", true);
          }
        }}
      >
        {leadingIcon && (
          <span className={s.icon} aria-hidden="true">
            {leadingIcon}
          </span>
        )}
        <TooltipLabel className={s.label} hint={selectedLabel}>
          {selectedLabel}
        </TooltipLabel>
        <Chevron className={s.chevron} />
      </button>
      {name && (
        <input
          type="hidden"
          name={name}
          value={value}
          disabled={disabled}
          form={props.form}
        />
      )}
      {open && !disabled && (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          aria-activedescendant={active >= 0 ? id + "-" + active : undefined}
          onKeyDown={key}
          data-navigation={keyboardNavigation ? "keyboard" : "pointer"}
          onPointerMove={(event) => { if (event.pointerType === "mouse") setKeyboardNavigation(false); }}
          className={s.menu}
        >
          <div className={s.scroll} role="presentation">
            {options.map((o, i) => (
              <div
                key={o.value}
                id={id + "-" + i}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled}
                className={s.option}
                data-active={active === i}
                onPointerMove={() => {
                  if (!o.disabled) setActive(i);
                }}
                onClick={(event) => {
                  // Cancel the implicit label activation of the trigger.
                  event.preventDefault();
                  select(i);
                }}
              >
                {o.icon && (
                  <span className={s.icon} aria-hidden="true">
                    {o.icon}
                  </span>
                )}
                <TooltipLabel className={s.label} hint={o.label}>
                  {o.label}
                </TooltipLabel>
                {o.value === value && (
                  <span className={s.mark} aria-hidden="true">
                    ✓
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
