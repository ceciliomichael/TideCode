import { DiagramNode, type DiagramNodeProps } from "./DiagramNode";
export type ProcessNodeProps = DiagramNodeProps;
export type DecisionNodeProps = DiagramNodeProps;
export type TerminalNodeProps = DiagramNodeProps;
export type DatabaseNodeProps = DiagramNodeProps;
export function ProcessNode(props: ProcessNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "process" } }}
    />
  );
}
export function DecisionNode(props: DecisionNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "decision" } }}
    />
  );
}
export function TerminalNode(props: TerminalNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "terminal" } }}
    />
  );
}
export function DatabaseNode(props: DatabaseNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "database" } }}
    />
  );
}
