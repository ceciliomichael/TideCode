import type {
  DiagramGroupData,
  DiagramEdgeData,
  DiagramTextMetrics,
  PositionedNode,
  PositionedGroup,
} from "../types";
import { groupHeaderHeight, groupTextLines } from "./textMetrics";
import { labelSize, relationshipEndClearance } from "./edgeLabelLayout";
import { activityDecisionText } from "../utilities/umlNotation";

/** Preserve the shared graph's global activity ranks inside vertical swimlanes. */
export function layoutActivityLanes(
  nodes: PositionedNode[],
  groups: readonly DiagramGroupData[],
  contentHeight: number,
  metrics: DiagramTextMetrics,
  edges: readonly DiagramEdgeData[] = [],
) {
  const rows = new Map<number, PositionedNode[]>();
  for (const node of nodes) {
    const y = Math.round((node.y + node.height / 2) * 1000) / 1000;
    const row = rows.get(y) ?? [];
    row.push(node);
    rows.set(y, row);
  }
  const padding = 24;
  const lanes = groups.map((group) => {
    const laneRows = [...rows.values()].map((row) =>
      row
        .filter((node) => (node.node.group ?? groups[0].id) === group.id)
        .sort((a, b) => a.x - b.x),
    );
    const localNodes = laneRows.flat();
    const decisions = localNodes.filter(
      (node) => node.node.type === "decision",
    );
    // Give opposing branches a full side stub and a vertical approach to
    // their target centers, instead of forcing a tiny corrective dogleg.
    const ids = new Set(localNodes.map((node) => node.node.id));
    const laneLabels = edges
      .filter((edge) => edge.label && (ids.has(edge.from) || ids.has(edge.to)))
      .map((edge) =>
        labelSize(edge.label!, metrics, !activityDecisionText(edge.label)),
      );
    let gap = Math.max(
      56,
      ...laneLabels.map((size) => size.width + relationshipEndClearance * 2),
    );
    for (const decision of decisions) {
      const targets = edges
        .filter((edge) => edge.from === decision.node.id)
        .map((edge) => localNodes.find((node) => node.node.id === edge.to))
        .filter((node): node is PositionedNode => !!node);
      if (
        targets.length === 2 &&
        Math.abs(
          targets[0].y +
            targets[0].height / 2 -
            targets[1].y -
            targets[1].height / 2,
        ) < 1
      ) {
        gap = Math.max(
          gap,
          decision.width + 64 - Math.min(...targets.map((node) => node.width)),
        );
      }
    }
    const rowWidth = (row: PositionedNode[]) =>
      row.reduce((sum, node) => sum + node.width, 0) +
      Math.max(0, row.length - 1) * gap;
    const width = Math.max(
      180,
      ...groupTextLines(group, metrics).map(
        (line) => metrics.width(line, 600) + padding * 2,
      ),
      ...laneRows.map((row) => rowWidth(row) + padding * 2),
      ...laneLabels.map((size) => size.width + padding * 2),
    );
    return { group, laneRows, rowWidth, width, gap };
  });
  const header = Math.max(
    ...groups.map((group) => groupHeaderHeight(group, metrics)),
  );
  const height = contentHeight + header + padding * 2;
  const positioned: PositionedGroup[] = [];
  let x = 0;
  for (const lane of lanes) {
    positioned.push({
      group: { ...lane.group, kind: "partition" },
      x,
      y: 0,
      width: lane.width,
      height,
      headerHeight: header,
    });
    for (const row of lane.laneRows) {
      let nextX = x + (lane.width - lane.rowWidth(row)) / 2;
      for (const node of row) {
        node.x = nextX;
        node.y += header + padding;
        nextX += node.width + lane.gap;
      }
    }
    x += lane.width;
  }
  return { id: "$root", nodes, groups: positioned, width: x, height };
}
