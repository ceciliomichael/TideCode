"use client";
import { type CSSProperties } from "react";
import { cx } from "../../utilities/classes";
import { useControllableState } from "../../utilities/useControllableState";
import { Drawer, type DrawerProps } from "../drawer/Drawer";
import { Sidebar, type SidebarProps } from "./Sidebar";
import s from "./Sidebar.module.css";

export interface SidebarDrawerProps extends Omit<DrawerProps, "side" | "size"> {
  side?: "left" | "right";
  sidebarProps?: Omit<SidebarProps, "children" | "collapsible" | "side">;
  closeOnNavigate?: boolean;
}

export function SidebarDrawer({
  children,
  side = "left",
  open: controlled,
  defaultOpen = false,
  onOpenChange,
  sidebarProps,
  closeOnNavigate = true,
  className,
  style,
  ...props
}: SidebarDrawerProps) {
  const [open, setOpen] = useControllableState(
    controlled,
    defaultOpen,
    onOpenChange,
  );
  const width = sidebarProps?.width ?? 280;
  const boundedWidth =
    "min(" + (typeof width === "number" ? width + "px" : width) + ", 100vw)";
  return (
    <Drawer
      {...props}
      side={side}
      open={open}
      onOpenChange={setOpen}
      className={cx(s.drawer, className)}
      style={{ ...style, width: boundedWidth } as CSSProperties}
    >
      <Sidebar
        {...sidebarProps}
        width={boundedWidth}
        side={side}
        collapsible="none"
        variant="default"
        border={false}
        onItemActivate={() => {
          sidebarProps?.onItemActivate?.();
          if (closeOnNavigate) setOpen(false);
        }}
      >
        {children}
      </Sidebar>
    </Drawer>
  );
}
