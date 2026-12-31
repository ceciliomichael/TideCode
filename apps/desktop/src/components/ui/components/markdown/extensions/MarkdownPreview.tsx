import type { ReactNode } from "react";
import { Card, type CardProps } from "../../card/Card";
import { CodePreview } from "../code/CodeBlock";
import { Table, type TableProps } from "../../table/Table";
import { InlineCode } from "../typography/MarkdownTypography";
import { Badge } from "../../badge/Badge";
import { cx } from "../../../utilities/classes";
import s from "./MarkdownExtensions.module.css";
export interface ComponentPreviewProps extends CardProps {
  preview: ReactNode;
  code?: string;
  language?: string;
}
export function ComponentPreview({
  preview,
  code,
  language = "tsx",
  className,
  ...props
}: ComponentPreviewProps) {
  return (
    <Card {...props} className={cx(s.preview, className)}>
      {code !== undefined ? (
        <CodePreview code={code} language={language} preview={preview} />
      ) : (
        preview
      )}
    </Card>
  );
}
export interface MarkdownProperty {
  name: string;
  type: string;
  description?: ReactNode;
  defaultValue?: string;
  required?: boolean;
}
export interface PropertyTableProps
  extends Omit<TableProps, "columns" | "children"> {
  properties: readonly MarkdownProperty[];
}
export function PropertyTable({ properties, ...props }: PropertyTableProps) {
  return (
    <Table
      density="compact"
      {...props}
      columns={["Property", "Type", "Default", "Description"]}
    >
      {properties.map((property) => (
        <tr key={property.name}>
          <td>
            <InlineCode>{property.name}</InlineCode>
            {property.required && (
              <>
                {" "}
                <Badge>Required</Badge>
              </>
            )}
          </td>
          <td>
            <InlineCode>{property.type}</InlineCode>
          </td>
          <td>{property.defaultValue ?? "None"}</td>
          <td>{property.description}</td>
        </tr>
      ))}
    </Table>
  );
}
export type APIReferenceProps = PropertyTableProps;
export function APIReference(props: APIReferenceProps) {
  return <PropertyTable {...props} />;
}
