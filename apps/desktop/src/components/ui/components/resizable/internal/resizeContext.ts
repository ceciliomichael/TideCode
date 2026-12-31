"use client";
import { createContext, useContext, type RefObject } from "react";
import type { SizeLimit } from "./resizeGeometry";

export interface ResizeContextValue {
  root: RefObject<HTMLDivElement | null>;
  orientation: "horizontal" | "vertical";
  sizes: number[];
  limits: SizeLimit[];
  hidden: boolean[];
  panelIds: string[];
  keyboardStep: number;
  change: (sizes: number[]) => void;
}
export const ResizeContext = createContext<ResizeContextValue | null>(null);
export const ResizeIndex = createContext(-1);
export function useResizeContext() {
  const context = useContext(ResizeContext);
  const index = useContext(ResizeIndex);
  if (!context || index < 0)
    throw new Error(
      "ResizablePanel and ResizableHandle must be direct children of Resizable.",
    );
  return { context, index };
}
