"use client";
import "../../utilities/focusModality";
import { useId, type CSSProperties, type ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { ElementProps, ControlSize } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { Card } from "../card/Card";
import { IconButton, type IconButtonProps } from "../button/Button";
import {
  SidebarContext,
  useSidebar,
  type SidebarContextValue,
} from "./sidebarContext";
import s from "./Sidebar.module.css";

type Length = number | string;
export interface SidebarProps extends ElementProps<"aside", "children"> {
  children?: ReactNode;
  label?: string;
  variant?: "default" | "floating" | "inset";
  side?: "left" | "right";
  collapsible?: "none" | "icon" | "offcanvas";
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  width?: Length;
  collapsedWidth?: Length;
  margin?: Length;
  padding?: Length;
  itemGap?: Length;
  iconSize?: Length;
  itemRadius?: Length;
  tileSize?: Length;
  size?: ControlSize;
  background?: string;
  border?: boolean;
  collapsedActiveStyle?: "tile" | "indicator";
  collapsedLabelMode?: "tooltip" | "hidden";
  justifyCollapsedItems?: "start" | "center" | "end";
  onItemActivate?: () => void;
}

function length(value: Length | undefined) {
  return typeof value === "number" ? value + "px" : value;
}

export function Sidebar({
  children,
  label = "Sidebar",
  variant = "default",
  side = "left",
  collapsible = "none",
  collapsed: controlled,
  defaultCollapsed = false,
  onCollapsedChange,
  width,
  collapsedWidth,
  margin,
  padding,
  itemGap,
  iconSize,
  itemRadius,
  tileSize,
  size = "md",
  background,
  border = variant === "default",
  collapsedActiveStyle = "tile",
  collapsedLabelMode = "tooltip",
  justifyCollapsedItems = "center",
  onItemActivate,
  className,
  style,
  ...props
}: SidebarProps) {
  const [requested, setRequested] = useControllableState(
    controlled,
    defaultCollapsed,
    onCollapsedChange,
  );
  const collapsed = collapsible !== "none" && requested;
  const contentId = useId();
  const setCollapsed = (next: boolean) => {
    if (collapsible !== "none") setRequested(next);
  };
  const context: SidebarContextValue = {
    collapsed,
    collapsible,
    setCollapsed,
    toggle: () => setCollapsed(!collapsed),
    side,
    size,
    contentId,
    collapsedLabelMode,
    onItemActivate,
  };
  const variables = {
    "--sidebar-width": length(width),
    "--sidebar-rail": length(collapsedWidth),
    "--sidebar-margin": length(margin),
    "--sidebar-padding": length(padding),
    "--sidebar-gap": length(itemGap),
    "--sidebar-icon": length(iconSize),
    "--sidebar-radius": length(itemRadius),
    "--sidebar-tile": length(tileSize),
    ...style,
  } as CSSProperties;
  const offcanvas = collapsed && collapsible === "offcanvas";
  return (
    <SidebarContext.Provider value={context}>
      <aside
        {...props}
        aria-label={
          props["aria-labelledby"] ? undefined : (props["aria-label"] ?? label)
        }
        className={cx(s.root, className)}
        data-sidebar=""
        data-variant={variant}
        data-side={side}
        data-size={size}
        data-collapsible={collapsible}
        data-collapsed={collapsed}
        data-border={border}
        data-active-style={collapsedActiveStyle}
        data-justify={justifyCollapsedItems}
        style={variables}
      >
        <Card
          id={contentId}
          className={s.surface}
          variant={variant === "floating" ? "default" : "flat"}
          background={
            background ?? (variant === "inset" ? "transparent" : "default")
          }
          inert={offcanvas}
          aria-hidden={offcanvas || undefined}
        >
          {children}
        </Card>
      </aside>
    </SidebarContext.Provider>
  );
}

export interface SidebarSectionProps extends ElementProps<"div", "children"> {
  children?: ReactNode;
  /** Optional icon-rail content, e.g. a workspace selector or avatar. */
  collapsedContent?: ReactNode;
  /** Keep custom content mounted and visible in both layouts. */
  keepVisible?: boolean;
}
function Section({
  children,
  collapsedContent,
  keepVisible,
  className,
  ...props
}: SidebarSectionProps) {
  const { collapsed, collapsible } = useSidebar();
  const rail = collapsed && collapsible === "icon";
  return (
    <div {...props} className={cx(s.section, className)}>
      {keepVisible ? (
        children
      ) : (
        <>
          <div
            className={s.sectionExpanded}
            inert={rail}
            aria-hidden={rail || undefined}
            data-visible={!rail}
          >
            {children}
          </div>
          {collapsedContent != null && (
            <div
              className={s.sectionCollapsed}
              inert={!rail}
              aria-hidden={!rail || undefined}
              data-visible={rail}
            >
              {collapsedContent}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function SidebarHeader({
  className,
  collapsedContent,
  ...props
}: SidebarSectionProps) {
  const { collapsible } = useSidebar();
  return (
    <Section
      {...props}
      className={cx(s.header, className)}
      collapsedContent={
        collapsedContent ??
        (collapsible === "icon" ? <SidebarToggle /> : undefined)
      }
    />
  );
}

export function SidebarFooter({ className, ...props }: SidebarSectionProps) {
  return <Section {...props} className={cx(s.footer, className)} />;
}

export interface SidebarBrandProps extends ElementProps<"div", "children"> {
  children: ReactNode;
  icon?: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
}

/** Optional aligned brand row. Images and SVGs share the navigation icon slot. */
export function SidebarBrand({
  children,
  icon,
  description,
  trailing,
  className,
  ...props
}: SidebarBrandProps) {
  return (
    <div {...props} className={cx(s.brand, className)} data-sidebar-brand="">
      {icon != null && (
        <span className={s.icon} aria-hidden="true" data-sidebar-brand-icon="">
          {icon}
        </span>
      )}
      <span className={s.brandCopy}>
        <span className={s.brandLabel} data-sidebar-brand-label="">
          {children}
        </span>
        {description != null && (
          <span className={s.brandDescription}>{description}</span>
        )}
      </span>
      {trailing != null && <span className={s.brandTrailing}>{trailing}</span>}
    </div>
  );
}

export interface SidebarContentProps extends ElementProps<"nav"> {}

export function SidebarContent({
  className,
  children,
  ...props
}: SidebarContentProps) {
  return (
    <nav {...props} className={cx(s.content, className)}>
      <div className={s.contentInner}>{children}</div>
    </nav>
  );
}

export interface SidebarToggleProps
  extends Omit<IconButtonProps, "children" | "label" | "size"> {
  label?: string;
  children?: ReactNode;
  size?: ControlSize;
}

export function SidebarToggle({
  children,
  label,
  size,
  onClick,
  ...props
}: SidebarToggleProps) {
  const sidebar = useSidebar();
  if (sidebar.collapsible === "none") return null;
  return (
    <IconButton
      {...props}
      label={
        label ?? (sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar")
      }
      size={size ?? sidebar.size}
      variant={props.variant ?? "ghost"}
      aria-expanded={!sidebar.collapsed}
      aria-controls={sidebar.contentId}
      data-sidebar-toggle=""
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        const button = event.currentTarget;
        const root = button.closest("[data-sidebar]");
        const focused = document.activeElement === button;
        sidebar.toggle();
        if (focused && sidebar.collapsible === "icon") {
          requestAnimationFrame(() => {
            if (button.closest("[inert]")) {
              root
                ?.querySelector<HTMLButtonElement>(
                  "[data-sidebar-toggle]:not([inert] *)",
                )
                ?.focus({ preventScroll: true });
            }
          });
        }
      }}
    >
      {children ?? (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="var(--ss-stroke-width, 1.5px)"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="2.5" width="12" height="11" rx="2" />
          <path d={sidebar.side === "left" ? "M6 3v10" : "M10 3v10"} />
        </svg>
      )}
    </IconButton>
  );
}

export { SidebarGroup } from "./SidebarGroup";
export { SidebarItem } from "./SidebarItem";
export { SidebarDrawer } from "./SidebarDrawer";
export { useSidebar } from "./sidebarContext";
export type { SidebarContextValue } from "./sidebarContext";
export type { SidebarGroupProps } from "./SidebarGroup";
export type {
  SidebarItemProps,
  SidebarLinkProps,
  SidebarButtonProps,
} from "./SidebarItem";
export type { SidebarDrawerProps } from "./SidebarDrawer";
