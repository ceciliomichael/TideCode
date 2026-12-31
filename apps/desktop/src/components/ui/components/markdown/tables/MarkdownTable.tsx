import { Table, type TableProps } from "../../table/Table";
import type { ElementProps } from "../../../utilities/types";
export type MarkdownTableProps = TableProps;
export function MarkdownTable({
  density = "compact",
  ...props
}: MarkdownTableProps) {
  return <Table {...props} density={density} />;
}
export type MarkdownTableHeadProps = ElementProps<"thead">;
export function MarkdownTableHead(props: MarkdownTableHeadProps) {
  return <thead {...props} />;
}
export type MarkdownTableBodyProps = ElementProps<"tbody">;
export function MarkdownTableBody(props: MarkdownTableBodyProps) {
  return <tbody {...props} />;
}
export type MarkdownTableRowProps = ElementProps<"tr">;
export function MarkdownTableRow(props: MarkdownTableRowProps) {
  return <tr {...props} />;
}
export type MarkdownTableHeaderProps = ElementProps<"th">;
export function MarkdownTableHeader({
  scope = "col",
  ...props
}: MarkdownTableHeaderProps) {
  return <th {...props} scope={scope} />;
}
export type MarkdownTableCellProps = ElementProps<"td">;
export function MarkdownTableCell(props: MarkdownTableCellProps) {
  return <td {...props} />;
}
