import type { CSSProperties } from "react";
import type {
  ExtendedChart,
  ExtendedChartKind,
} from "../charts/internal/chartModels";

export type Direction = "TB" | "BT" | "LR" | "RL";
export type DiagramKind =
  | "dfd"
  | "flowchart"
  | "class"
  | "state"
  | "activity"
  | "deployment"
  | "usecase"
  | "sequence"
  | "er"
  | "mindmap"
  | "gantt"
  | "pie"
  | "xy"
  | ExtendedChartKind;
export type NodeType =
  | "dfd-external"
  | "dfd-process"
  | "dfd-store"
  | "process"
  | "decision"
  | "terminal"
  | "database"
  | "circle"
  | "input"
  | "subprocess"
  | "asymmetric"
  | "usecase"
  | "actor"
  | "class"
  | "entity"
  | "state"
  | "action"
  | "merge"
  | "object"
  | "note"
  | "artifact"
  | "fork"
  | "join"
  | "start"
  | "end";
export type Marker =
  | "arrow"
  | "open"
  | "triangle"
  | "diamond"
  | "filled-diamond"
  | "crow"
  | "one"
  | "optional"
  | "many"
  | "zero-many"
  | "zero-one"
  | "one-many";
export interface DiagramStyle {
  fill?: string;
  stroke?: string;
  color?: string;
  headerFill?: string;
  headerColor?: string;
  memberColor?: string;
  divider?: string;
  keyFill?: string;
  keyColor?: string;
  lifeline?: string;
  labelFill?: string;
  strokeWidth?: number;
  dash?: string;
}
export interface DiagramNodeData {
  id: string;
  type: NodeType;
  label: string;
  /** Display identifier for DFD processes and stores. */
  number?: string;
  actorKind?: "human" | "system";
  group?: string;
  stereotype?: string;
  attributes?: readonly string[];
  methods?: readonly string[];
  style?: DiagramStyle;
}
export interface DiagramEdgeData {
  from: string;
  to: string;
  label?: string;
  startLabel?: string;
  endLabel?: string;
  start?: Marker;
  end?: Marker;
  dashed?: boolean;
  thick?: boolean;
  style?: DiagramStyle;
}
export interface DiagramGroupData {
  id: string;
  label: string;
  kind?: "partition" | "device" | "node" | "environment";
  group?: string;
  direction?: Direction;
  style?: DiagramStyle;
}
export interface DiagramTask {
  id: string;
  label: string;
  section?: string;
  start: number;
  end: number;
  status?: "done" | "active" | "crit" | "milestone";
  after?: string;
  color?: string;
}
export interface DiagramChartData {
  yAxisTitle?: string;
  labels: readonly string[];
  series: readonly {
    name: string;
    values: readonly number[];
    type: "bar" | "line" | "pie";
    color?: string;
    colors?: readonly (string | undefined)[];
  }[];
  palette?: readonly string[];
  min?: number;
  max?: number;
}
export interface DiagramData {
  kind?: DiagramKind;
  /** Actor inheritance presentation for use-case diagrams. Defaults to shared. */
  actorGeneralization?: "shared" | "separate";
  /** Level 0 is context; positive numbers are decomposition levels. "context" aliases 0. */
  level?: "context" | number;
  title?: string;
  direction?: Direction;
  nodes: readonly DiagramNodeData[];
  edges: readonly DiagramEdgeData[];
  groups?: readonly DiagramGroupData[];
  tasks?: readonly DiagramTask[];
  chart?: DiagramChartData;
  extendedChart?: ExtendedChart;
  taskColors?: {
    sections?: Readonly<Record<string, string>>;
    statuses?: Readonly<
      Partial<Record<NonNullable<DiagramTask["status"]> | "default", string>>
    >;
  };
}
export interface Point {
  x: number;
  y: number;
}
export interface Bounds extends Point {
  width: number;
  height: number;
  /** Rotation about the center, in degrees, for relationship text bounds. */
  angle?: number;
}
export interface PositionedNode extends Bounds {
  node: DiagramNodeData;
}
export interface PositionedGroup extends Bounds {
  group: DiagramGroupData;
  labelX?: number;
  headerHeight?: number;
}
export interface PositionedEdge {
  edge: DiagramEdgeData;
  points: Point[];
  /** A shared inheritance branch terminates at a junction, without a marker. */
  sharedBranch?: boolean;
  curve?: [Point, Point];
  label?: Bounds;
  startLabel?: Bounds;
  endLabel?: Bounds;
}
export interface DiagramLayout {
  nodes: PositionedNode[];
  groups: PositionedGroup[];
  edges: PositionedEdge[];
  width: number;
  height: number;
}
export interface DiagramTextMetrics {
  width: (text: string, weight?: number) => number;
  baseline: (text: string, weight?: number) => number;
  lineHeight: number;
  fontSize: number;
}
export interface DiagramViewProps {
  className?: string;
  style?: CSSProperties;
}
