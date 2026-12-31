import { DiagramNode, type DiagramNodeProps } from "./DiagramNode";
export type UseCaseNodeProps = DiagramNodeProps;
export type ActorNodeProps = DiagramNodeProps;
export type ClassNodeProps = DiagramNodeProps;
export type EntityNodeProps = DiagramNodeProps;
export type StateNodeProps = DiagramNodeProps;
export type ForkNodeProps = DiagramNodeProps;
export type JoinNodeProps = DiagramNodeProps;
export function UseCaseNode(props: UseCaseNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "usecase" } }}
    />
  );
}
export function ActorNode(props: ActorNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "actor" } }}
    />
  );
}
export function ClassNode(props: ClassNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "class" } }}
    />
  );
}
export function EntityNode(props: EntityNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "entity" } }}
    />
  );
}
export function StateNode(props: StateNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "state" } }}
    />
  );
}
export function ForkNode(props: ForkNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "fork" } }}
    />
  );
}
export function JoinNode(props: JoinNodeProps) {
  return (
    <DiagramNode
      {...props}
      node={{ ...props.node, node: { ...props.node.node, type: "join" } }}
    />
  );
}
