import type { ComponentPropsWithRef, JSX } from "react";

/** Native attributes and a React 19 ref for the documented DOM element. */
export type ElementProps<
  Element extends keyof JSX.IntrinsicElements,
  Excluded extends PropertyKey = never,
> = Omit<ComponentPropsWithRef<Element>, Excluded>;

export type RootProps<
  Element extends keyof JSX.IntrinsicElements,
  Excluded extends PropertyKey = never,
> = ElementProps<
  Element,
  Excluded | "children" | "defaultValue" | "defaultChecked"
>;

export type ControlSize = "sm" | "md" | "lg";
export type FieldVariant = "default" | "outline" | "ghost";
export type Tone = "neutral" | "success" | "warning" | "danger";

export interface ValueState<T> {
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
}

export interface CheckedState {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export interface OpenState {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}
