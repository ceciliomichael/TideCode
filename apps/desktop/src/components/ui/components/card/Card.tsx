import type { ElementProps } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import s from "./Card.module.css";
export interface CardProps extends ElementProps<"div"> {
  variant?: "default" | "outline" | "flat" | "recessed";
  /** A theme surface preset or a custom CSS color. Omit to retain the variant background. */
  background?: string;
}
export function Card({
  className,
  variant = "default",
  background,
  style,
  ...props
}: CardProps) {
  const preset =
    background === "default" ||
    background === "secondary" ||
    background === "transparent";
  const custom = background !== undefined && !preset;
  return (
    <div
      className={cx(s.card, className)}
      {...props}
      data-variant={variant}
      data-background={custom ? "custom" : background}
      style={custom ? { backgroundColor: background, ...style } : style}
    />
  );
}
