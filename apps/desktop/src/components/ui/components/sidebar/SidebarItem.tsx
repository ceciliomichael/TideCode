"use client";
import "../../utilities/focusModality";
import type { ReactNode, MouseEvent } from "react";
import { cx } from "../../utilities/classes";
import type { ElementProps } from "../../utilities/types";
import { Button } from "../button/Button";
import { Tooltip } from "../tooltip/Tooltip";
import { useSidebar } from "./sidebarContext";
import s from "./Sidebar.module.css";

interface ItemContent {
  children: ReactNode;
  label?: string;
  icon?: ReactNode;
  collapsedIcon?: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  trailing?: ReactNode;
  active?: boolean;
  disabled?: boolean;
}
export interface SidebarLinkProps
  extends ItemContent,
    Omit<ElementProps<"a">, keyof ItemContent> {
  href: string;
}
export interface SidebarButtonProps
  extends ItemContent,
    Omit<ElementProps<"button">, keyof ItemContent> {
  href?: never;
}
export type SidebarItemProps = SidebarLinkProps | SidebarButtonProps;

function Item({
  children,
  icon,
  collapsedIcon,
  description,
  badge,
  trailing,
}: ItemContent) {
  const { collapsed, collapsible } = useSidebar();
  const rail = collapsed && collapsible === "icon";
  const visibleIcon = rail ? (collapsedIcon ?? icon) : icon;
  return (
    <span className={s.itemInner} data-has-icon={icon != null}>
      {visibleIcon != null && (
        <span className={s.icon} data-sidebar-icon="" aria-hidden="true">
          {visibleIcon}
        </span>
      )}
      <span className={s.itemCopy}>
        <span className={s.itemLabel} data-sidebar-label="">
          {children}
        </span>
        {description != null && (
          <span className={s.description}>{description}</span>
        )}
      </span>
      {badge != null && (
        <span className={s.badge} data-count={typeof badge === "number"}>
          <span className={s.badgeLabel}>{badge}</span>
        </span>
      )}
      {trailing != null && <span className={s.trailing}>{trailing}</span>}
    </span>
  );
}

export function SidebarItem(props: SidebarItemProps) {
  const sidebar = useSidebar();
  const {
    children,
    label,
    icon,
    collapsedIcon,
    description,
    badge,
    trailing,
    active = false,
    disabled = false,
    className,
  } = props;
  const name =
    label ??
    props["aria-label"] ??
    (typeof children === "string" || typeof children === "number"
      ? String(children)
      : "");
  const rail = sidebar.collapsed && sidebar.collapsible === "icon";
  const shared = {
    className: cx(s.item, className),
    "data-sidebar-item": "",
    "data-rail": rail,
    "data-active": active,
    "data-disabled": disabled,
    "data-has-icon": (rail ? (collapsedIcon ?? icon) : icon) != null,
    "aria-label": props["aria-label"] ?? (name || undefined),
    "aria-current":
      props["aria-current"] ?? (active ? ("page" as const) : undefined),
  };
  const content = (
    <Item
      icon={icon}
      collapsedIcon={collapsedIcon}
      description={description}
      badge={badge}
      trailing={trailing}
    >
      {children}
    </Item>
  );
  let control: ReactNode;
  if (props.href !== undefined) {
    const {
      href,
      onClick,
      ref,
      children: _children,
      label: _label,
      icon: _icon,
      collapsedIcon: _collapsedIcon,
      description: _description,
      badge: _badge,
      trailing: _trailing,
      active: _active,
      disabled: _disabled,
      className: _className,
      ...native
    } = props;
    control = (
      <a
        {...native}
        {...shared}
        ref={ref}
        href={disabled ? undefined : href}
        role={disabled ? "link" : native.role}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : native.tabIndex}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (disabled) {
            event.preventDefault();
            return;
          }
          onClick?.(event);
          if (
            !event.defaultPrevented &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            !event.altKey
          )
            sidebar.onItemActivate?.();
        }}
      >
        {content}
      </a>
    );
  } else {
    const {
      href: _href,
      onClick,
      ref,
      children: _children,
      label: _label,
      icon: _icon,
      collapsedIcon: _collapsedIcon,
      description: _description,
      badge: _badge,
      trailing: _trailing,
      active: _active,
      disabled: _disabled,
      className: _className,
      ...native
    } = props;
    control = (
      <Button
        {...native}
        {...shared}
        ref={ref}
        type={native.type ?? "button"}
        variant="ghost"
        size={sidebar.size}
        align="start"
        wrap={false}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) sidebar.onItemActivate?.();
        }}
      >
        {content}
      </Button>
    );
  }
  // Keep the same DOM during collapse so the control retains focus and animates.
  if (
    sidebar.collapsible === "icon" &&
    sidebar.collapsedLabelMode === "tooltip" &&
    name
  ) {
    return (
      <Tooltip
        className={s.itemTooltip}
        data-rail={rail}
        content={name}
        side={sidebar.side === "left" ? "right" : "left"}
        onPointerEnter={(event) => {
          if (!rail || disabled) event.preventDefault();
        }}
        onFocus={(event) => {
          if (!rail || disabled) event.preventDefault();
        }}
      >
        {control}
      </Tooltip>
    );
  }
  return control;
}
