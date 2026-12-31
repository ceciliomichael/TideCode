"use client";

import { createContext, useContext } from "react";
import type { ControlSize } from "../../utilities/types";

export interface SidebarContextValue {
  collapsed: boolean;
  collapsible: "none" | "icon" | "offcanvas";
  setCollapsed: (collapsed: boolean) => void;
  toggle: () => void;
  side: "left" | "right";
  size: ControlSize;
  contentId: string;
  collapsedLabelMode: "tooltip" | "hidden";
  onItemActivate?: () => void;
}

export const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const value = useContext(SidebarContext);
  if (!value) throw new Error("Sidebar components must be inside a Sidebar.");
  return value;
}
