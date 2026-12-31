"use client";
import "../../utilities/focusModality";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps, OpenState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { useMergedRef } from "../../utilities/useMergedRef";
import { IconButton } from "../button/Button";
import { CloseIcon } from "../../utilities/CloseIcon";
import { registerModal } from "../../utilities/modalLayer";
import s from "./Dialog.module.css";

export interface DialogProps
  extends RootProps<"dialog", "open" | "onClose" | "title" | "role">,
    OpenState {
  title: string;
  description?: string;
  children?: ReactNode;
  actions?: ReactNode;
  actionsAlign?: "start" | "center" | "end";
  busy?: boolean;
  className?: string;
  role?: "dialog" | "alertdialog";
  hideClose?: boolean;
  closeOnBackdrop?: boolean;
  size?: "sm" | "md" | "lg" | "xl" | "full";
}

export function Dialog({
  open: controlled,
  defaultOpen = false,
  onOpenChange,
  title,
  size = "md",
  description,
  children,
  actions,
  actionsAlign = "end",
  busy = false,
  className,
  ref: externalRef,
  id: providedId,
  onCancel,
  onClick,
  onPointerDown,
  role,
  hideClose = false,
  closeOnBackdrop = role !== "alertdialog",
  ...props
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const mergedRef = useMergedRef(ref, externalRef);
  const [open, setOpen] = useControllableState(
    controlled,
    defaultOpen,
    onOpenChange,
  );
  const close = () => setOpen(false);
  const backdropPressed = useRef(false);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (open && !el?.open) el?.showModal();
    if (!open && el?.open) el.close();
    backdropPressed.current = false;
    if (open && el?.open) return registerModal(el);
  }, [open]);

  return (
    <dialog
      {...props}
      ref={mergedRef}
      id={providedId}
      className={cx(s.dialog, className)}
      data-size={size}
      role={role}
      aria-labelledby={props["aria-labelledby"] ?? id}
      aria-describedby={
        [props["aria-describedby"], description ? id + "-desc" : undefined]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onClose={() => {
        if (open && !ref.current?.open) close();
      }}
      onCancel={(e) => {
        onCancel?.(e);
        const prevented = e.defaultPrevented;
        e.preventDefault();
        if (!prevented && !busy) close();
      }}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        if (e.defaultPrevented) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        backdropPressed.current =
          e.target === e.currentTarget &&
          (e.clientX < bounds.left ||
            e.clientX >= bounds.right ||
            e.clientY < bounds.top ||
            e.clientY >= bounds.bottom);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) {
          backdropPressed.current = false;
          return;
        }
        const bounds = e.currentTarget.getBoundingClientRect();
        const outside =
          e.target === e.currentTarget &&
          (e.clientX < bounds.left ||
            e.clientX >= bounds.right ||
            e.clientY < bounds.top ||
            e.clientY >= bounds.bottom);
        if (closeOnBackdrop && !busy && backdropPressed.current && outside) {
          close();
        }
        backdropPressed.current = false;
      }}
    >
      <div className={s.scroll}>
        <header className={s.header}>
          <div>
            <h2 id={id}>{title}</h2>
            {description && <p id={id + "-desc"}>{description}</p>}
          </div>
          {!hideClose && (
            <IconButton
              label="Close dialog"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={close}
            >
              <CloseIcon />
            </IconButton>
          )}
        </header>
        {children != null && <div className={s.body}>{children}</div>}
        {actions != null && (
          <footer className={s.actions} data-align={actionsAlign}>
            {actions}
          </footer>
        )}
      </div>
    </dialog>
  );
}
