import type { RootProps } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import s from "./Skeleton.module.css";
export interface SkeletonProps extends RootProps<"div"> {
  shape?: "rectangle" | "circle" | "text";
}
export function Skeleton({
  className,
  shape = "rectangle",
  ...props
}: SkeletonProps) {
  return (
    <div
      {...props}
      aria-hidden="true"
      className={cx(s.skeleton, className)}
      data-shape={shape}
    />
  );
}
