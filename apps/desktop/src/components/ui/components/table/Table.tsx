import type { ReactNode } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps } from "../../utilities/types";
import s from "./Table.module.css";
export interface TableProps extends RootProps<"table"> {
  columns: ReactNode[];
  children: ReactNode;
  caption?: string;
  wrapperClassName?: string;
  variant?: "default" | "striped" | "outline" | "flat";
  density?: "default" | "compact";
  cellAlign?: "start" | "center" | "end";
}
export function Table({
  columns,
  children,
  caption,
  wrapperClassName,
  variant = "default",
  density = "default",
  cellAlign = "start",
  className,
  ...props
}: TableProps) {
  return (
    <div className={cx(s.wrap, wrapperClassName)} data-variant={variant} data-ss-scrollbar-host="">
      <div className={s.scroll}>
        <table
          {...props}
          className={cx(s.table, className)}
          data-density={density}
          data-align={cellAlign}
        >
          {caption && <caption>{caption}</caption>}
          <thead>
            <tr>
              {columns.map((column, i) => (
                <th scope="col" key={i}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}
