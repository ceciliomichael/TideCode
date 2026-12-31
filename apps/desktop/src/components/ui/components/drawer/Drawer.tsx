"use client";
import { cx } from "../../utilities/classes";
import { Dialog, type DialogProps } from "../dialog/Dialog";
import s from "./Drawer.module.css";
export interface DrawerProps extends Omit<DialogProps, "hideClose" | "role"> {
  side?: "left" | "right" | "top" | "bottom";
}
export function Drawer({
  side = "right",
  className,
  closeOnBackdrop = true,
  ...props
}: DrawerProps) {
  return (
    <Dialog
      {...props}
      hideClose
      closeOnBackdrop={closeOnBackdrop}
      className={cx(s.drawer, s[side], className)}
    />
  );
}
