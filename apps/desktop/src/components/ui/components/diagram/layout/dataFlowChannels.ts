import type {
  DiagramEdgeData,
  DiagramTextMetrics,
  Point,
  PositionedEdge,
  PositionedNode,
} from "../types";
import { labelSize } from "./edgeLabelLayout";

const portPitch = 24;
const margin = 16;
const lanePadding = 24;

type Flow = {
  edge: DiagramEdgeData;
  top: PositionedNode;
  bottom: PositionedNode;
  a: number;
  b: number;
  lane: number;
};

export function channelPortWidth(count: number) {
  return margin * 2 + portPitch * Math.max(1, count);
}

// Allocate distinct vertical axes on alternating grids on either side
// of a corridor. Compact stores retain their natural width.
function ports(flows: Flow[], top: boolean) {
  const groups = new Map<PositionedNode, Flow[]>();
  for (const flow of flows) {
    const node = top ? flow.top : flow.bottom;
    const group = groups.get(node) ?? [];
    group.push(flow);
    groups.set(node, group);
  }
  const used: number[] = [];
  for (const [node, group] of groups) {
    group.sort((a, b) => {
      const peer = (f: Flow) => (top ? f.bottom : f.top);
      return (
        peer(a).x + peer(a).width / 2 - peer(b).x - peer(b).width / 2 ||
        a.edge.from.localeCompare(b.edge.from) ||
        (a.edge.label ?? "").localeCompare(b.edge.label ?? "")
      );
    });
    const inset = Math.min(margin, node.width / 4);
    const low = node.x + inset;
    const high = node.x + node.width - inset;
    const offset = top ? 0 : portPitch / 2;
    const slots: number[] = [];
    for (
      let x = Math.ceil((low - offset) / portPitch) * portPitch + offset;
      x <= high;
      x += portPitch
    )
      slots.push(x);
    // Store faces can be narrower than the ideal pitch. Distribute their
    // ports across the actual face instead of stretching the store.
    const selected =
      slots.length >= group.length
        ? slots.slice(
            Math.floor((slots.length - group.length) / 2),
            Math.floor((slots.length - group.length) / 2) + group.length,
          )
        : group.map(
            (_, i) => low + ((high - low) * (i + 1)) / (group.length + 1),
          );
    for (const [i, flow] of group.entries()) {
      let x = selected[i];
      while (used.some((value) => Math.abs(value - x) < 0.01)) x += 0.1;
      used.push(x);
      if (top) flow.a = x;
      else flow.b = x;
    }
  }
  return used;
}

export function planDataFlowChannel(
  edges: readonly DiagramEdgeData[],
  top: PositionedNode[],
  bottom: PositionedNode[],
  metrics: DiagramTextMetrics,
) {
  const tops = new Map(top.map((node) => [node.node.id, node]));
  const bottoms = new Map(bottom.map((node) => [node.node.id, node]));
  const flows: Flow[] = [];
  for (const edge of edges) {
    const a = tops.get(edge.from) ?? tops.get(edge.to);
    const b = bottoms.get(edge.from) ?? bottoms.get(edge.to);
    if (a && b) flows.push({ edge, top: a, bottom: b, a: 0, b: 0, lane: 0 });
  }
  if (!flows.length)
    return { height: 148, routes: () => [] as PositionedEdge[] };
  ports(flows, true);
  ports(flows, false);
  // The alternating grid normally guarantees different vertical axes.
  // Check the compact-face fallback against the opposite face as well.
  const used = flows.map((flow) => flow.a);
  for (const flow of flows) {
    while (used.some((x) => Math.abs(x - flow.b) < 0.01)) flow.b += 0.1;
    used.push(flow.b);
  }
  // Nearly aligned endpoints can use one vertical segment rather than
  // a tiny dogleg, provided the shared axis is free of every other flow.
  for (const flow of flows) {
    const inset = Math.min(margin, flow.bottom.width / 4);
    if (
      Math.abs(flow.a - flow.b) > portPitch / 2 + 0.01 ||
      flow.a < flow.bottom.x + inset ||
      flow.a > flow.bottom.x + flow.bottom.width - inset ||
      flows.some(
        (other) =>
          other !== flow &&
          (Math.abs(other.a - flow.a) < portPitch / 2 - 0.01 ||
            Math.abs(other.b - flow.a) < portPitch / 2 - 0.01),
      )
    )
      continue;
    flow.b = flow.a;
  }
  const span = (flow: Flow) => Math.abs(flow.a - flow.b);
  const low = (flow: Flow) => Math.min(flow.a, flow.b);
  const high = (flow: Flow) => Math.max(flow.a, flow.b);
  const laneHeight = Math.max(
    36,
    ...flows.map(
      ({ edge }) => labelSize(edge.label ?? "", metrics, true).height + 16,
    ),
  );
  const lanes: Flow[][] = [];
  // Pack disjoint spans onto the same track. Never share a segment.
  for (const flow of flows
    .filter((flow) => span(flow) > 0.01)
    .sort((a, b) => low(a) - low(b) || span(b) - span(a))) {
    let lane = lanes.findIndex((items) =>
      items.every(
        (other) => high(other) + 16 < low(flow) || high(flow) + 16 < low(other),
      ),
    );
    if (lane < 0) {
      lane = lanes.length;
      lanes.push([]);
    }
    lanes[lane].push(flow);
  }
  // Minimize crossings by moving the tracks, without changing port order.
  // A top leg crosses tracks above its own; a bottom leg crosses below.
  const crosses = (upper: Flow[], lower: Flow[]) => {
    let count = 0;
    for (const a of upper)
      for (const b of lower) {
        if (b.a > low(a) && b.a < high(a)) count++;
        if (a.b > low(b) && a.b < high(b)) count++;
      }
    return count;
  };
  for (let pass = 0; pass < lanes.length; pass++) {
    let changed = false;
    for (let i = 0; i + 1 < lanes.length; i++) {
      if (crosses(lanes[i], lanes[i + 1]) <= crosses(lanes[i + 1], lanes[i]))
        continue;
      [lanes[i], lanes[i + 1]] = [lanes[i + 1], lanes[i]];
      changed = true;
    }
    if (!changed) break;
  }
  for (const [index, lane] of lanes.entries())
    for (const flow of lane) flow.lane = index;
  return {
    height: lanePadding * 2 + lanes.length * laneHeight,
    routes: (): PositionedEdge[] => {
      const ceiling = Math.max(...top.map((n) => n.y + n.height));
      const floor = Math.min(...bottom.map((n) => n.y));
      const spare = Math.max(
        0,
        floor - ceiling - lanePadding * 2 - lanes.length * laneHeight,
      );
      return flows.map((flow) => {
        const y =
          ceiling +
          lanePadding +
          laneHeight / 2 +
          flow.lane * laneHeight +
          spare / 2;
        const points: Point[] = [
          { x: flow.a, y: flow.top.y + flow.top.height },
        ];
        if (span(flow) > 0.01) {
          points.push({ x: flow.a, y }, { x: flow.b, y });
        }
        points.push({ x: flow.b, y: flow.bottom.y });
        return {
          edge: flow.edge,
          points:
            flow.edge.from === flow.top.node.id ? points : points.reverse(),
        };
      });
    },
  };
}
