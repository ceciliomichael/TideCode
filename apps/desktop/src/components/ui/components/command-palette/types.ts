import type { ReactNode } from "react";
import type { DialogProps } from "../dialog/Dialog";
import type { ValueState } from "../../utilities/types";

export interface CommandItem {
  /** Unique, stable identifier within the palette. */
  id: string;
  /** Plain text used for filtering and the accessible option name. */
  label: string;
  /** Noninteractive visual label; custom content owns its match highlighting. */
  labelContent?: ReactNode;
  /** Noninteractive right-aligned metadata or decoration. String values are announced. */
  trailingContent?: ReactNode;
  description?: string;
  /** Preserve both ends of a long description at narrow widths. */
  descriptionTruncate?: "middle";
  group?: string;
  icon?: ReactNode;
  keywords?: readonly string[];
  /** Display only; does not register an action shortcut. */
  shortcut?: readonly string[];
  /** Marks the current destination independently of keyboard or pointer focus. */
  current?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type CommandFilter = "fuzzy" | "substring" | "external";

export interface CommandPaletteProps
  extends Omit<
      DialogProps,
      | "title"
      | "description"
      | "children"
      | "actions"
      | "actionsAlign"
      | "busy"
      | "role"
      | "hideClose"
      | "size"
    >,
    ValueState<string> {
  items: readonly CommandItem[];
  title?: string;
  searchLabel?: string;
  placeholder?: string;
  shortcut?: string;
  filter?: CommandFilter;
  loading?: boolean;
  emptyContent?: ReactNode;
  showFooter?: boolean;
  size?: "sm" | "md" | "lg";
  closeOnSelect?: boolean;
}
