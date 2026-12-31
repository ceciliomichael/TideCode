"use client";
import "../../utilities/focusModality";
import { useEffect, useId, useState, type ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { ElementProps, OpenState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { Chevron } from "../../utilities/Chevron";
import { Separator } from "../separator/Separator";
import { Popover } from "../popover/Popover";
import { SidebarContext, useSidebar } from "./sidebarContext";
import s from "./Sidebar.module.css";

export interface SidebarGroupProps
  extends ElementProps<"div", "children">,
    OpenState {
  children?: ReactNode;
  label?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  collapsible?: boolean;
  active?: boolean;
  dividerAfter?: boolean;
}
export function SidebarGroup({
  children,
  label,
  icon,
  trailing,
  collapsible = false,
  open: controlled,
  defaultOpen = true,
  onOpenChange,
  dividerAfter = false,
  active = false,
  className,
  ...props
}: SidebarGroupProps) {
  const sidebar = useSidebar();
  const [open, setOpen] = useControllableState(
    controlled,
    defaultOpen,
    onOpenChange,
  );
  const [popup, setPopup] = useState(false);
  const id = useId();
  const rail = sidebar.collapsed && sidebar.collapsible === "icon";
  const canCollapse = collapsible && !!label;
  const flyout = rail && canCollapse;
  useEffect(() => {
    if (!flyout) setPopup(false);
  }, [flyout]);
  const name = label || "Navigation group";
  const groupIcon = icon ?? <span className={s.railText}>{name}</span>;
  return (
    <div
      {...props}
      className={cx(s.group, className)}
      data-sidebar-group=""
      data-open={open}
    >
      {label && (
        <div
          className={s.groupHeading}
          data-rail={rail}
          inert={rail}
          aria-hidden={rail || undefined}
        >
          {canCollapse ? (
            <button
              className={s.groupTrigger}
              type="button"
              aria-expanded={open}
              aria-controls={id}
              onClick={() => setOpen(!open)}
            >
              {icon != null && (
                <span className={s.headingIcon} aria-hidden="true">
                  {icon}
                </span>
              )}
              <span className={s.groupLabel}>{label}</span>
              {trailing != null && (
                <span className={s.groupTrailing}>{trailing}</span>
              )}
              <Chevron className={s.chevron} />
            </button>
          ) : (
            <div className={s.groupTitle}>
              {icon != null && (
                <span className={s.headingIcon} aria-hidden="true">
                  {icon}
                </span>
              )}
              <span className={s.groupLabel}>{label}</span>
              {trailing}
            </div>
          )}
        </div>
      )}
      {flyout && (
        <Popover
          className={s.flyout}
          label={name}
          open={popup}
          onOpenChange={setPopup}
          iconOnly
          side={sidebar.side === "left" ? "right" : "left"}
          align="start"
          panelWidth={240}
          triggerContent={groupIcon}
          triggerProps={{
            className: cx(s.flyoutTrigger, active && s.flyoutActive),
            variant: "ghost",
          }}
        >
          <div className={s.flyoutContent}>
            <div className={s.groupTitle}>{name}</div>
            <SidebarContext.Provider
              value={{
                ...sidebar,
                collapsed: false,
                collapsible: "none",
                onItemActivate: () => {
                  setPopup(false);
                  sidebar.onItemActivate?.();
                },
              }}
            >
              {children}
            </SidebarContext.Provider>
          </div>
        </Popover>
      )}
      <div
        className={s.groupPanel}
        id={id}
        data-open={!flyout && (!canCollapse || open)}
        inert={flyout || (canCollapse && !open)}
        aria-hidden={flyout || (canCollapse && !open) || undefined}
      >
        <div className={s.groupClip}>
          <div className={cx(s.groupItems, canCollapse && s.nested)}>
            {children}
          </div>
        </div>
      </div>
      {dividerAfter && <Separator decorative className={s.divider} />}
    </div>
  );
}
