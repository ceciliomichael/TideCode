import type {
  Bounds,
  DiagramEdgeData,
  DiagramTextMetrics,
  Direction,
  Point,
  PositionedEdge,
} from "../types";
import {
  center,
  relationshipPort,
  connectionSides,
  nodeType,
  opposite,
  portStub,
  type Side,
} from "./nodeGeometry";
import {
  endpointLabelRun,
  labelSize,
  relationshipEndClearance,
  relationshipRun,
  segmentHits,
} from "./edgeLabelLayout";
import { availablePortOffsets, portCrowding } from "./edgeGeometry";
const forward: Record<Direction, Side> = {
  TB: "bottom",
  BT: "top",
  LR: "right",
  RL: "left",
};
const gap = 18;
// Leave enough room for the rendered rounded corners and marker outlines.
const hits = (a: Point, b: Point, bounds: Bounds) =>
  segmentHits(a, b, bounds, 8);
function compact(points: Point[]) {
  const result: Point[] = [];
  for (const p of points) {
    const last = result.at(-1);
    if (last && last.x === p.x && last.y === p.y) continue;
    const first = result.at(-2);
    if (
      first &&
      last &&
      ((first.x === last.x &&
        last.x === p.x &&
        (last.y - first.y) * (p.y - last.y) >= 0) ||
        (first.y === last.y &&
          last.y === p.y &&
          (last.x - first.x) * (p.x - last.x) >= 0))
    ) {
      result[result.length - 1] = p;
    } else result.push(p);
  }
  return result;
}
function distance(a: Point, b: Point) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
function pathLength(points: Point[]) {
  return points
    .slice(1)
    .reduce((length, point, i) => length + distance(points[i], point), 0);
}
function collisionCount(points: Point[], obstacles: readonly Bounds[]) {
  let count = 0;
  for (let i = 1; i < points.length; i++) {
    for (const obstacle of obstacles)
      if (hits(points[i - 1], points[i], obstacle)) count++;
  }
  return count;
}
function reverses(points: Point[]) {
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return true;
  }
  return false;
}

// Parallel shared segments obscure which label belongs to which branch.
// Crossings are less harmful than long overlapping or nearly touching lanes.
type LabelExtent = Pick<Bounds, "width" | "height">;
function congestion(
  points: Point[],
  routed: readonly PositionedEdge[],
  extent: LabelExtent | undefined,
  labelExtents: ReadonlyMap<PositionedEdge, LabelExtent>,
) {
  let cost = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const vertical = a.x === b.x;
    if (!vertical && a.y !== b.y) continue;
    for (const edge of routed) {
      for (let j = 1; j < edge.points.length; j++) {
        const c = edge.points[j - 1],
          d = edge.points[j];
        const otherVertical = c.x === d.x;
        if (!otherVertical && c.y !== d.y) continue;
        if (vertical === otherVertical) {
          const separation = Math.abs(vertical ? a.x - c.x : a.y - c.y);
          const prior = labelExtents.get(edge);
          const crossSize = (label: LabelExtent | undefined) =>
            label ? (vertical ? label.width : label.height) : 0;
          const required = Math.max(
            14,
            (crossSize(extent) + crossSize(prior)) / 2 + 10,
          );
          if (separation >= required) continue;
          const [a1, a2, c1, c2] = vertical
            ? [a.y, b.y, c.y, d.y]
            : [a.x, b.x, c.x, d.x];
          const overlap =
            Math.min(Math.max(a1, a2), Math.max(c1, c2)) -
            Math.max(Math.min(a1, a2), Math.min(c1, c2));
          // A shared origin may fan out from the same attachment point.
          const sharedOrigin = i === 1 && j === 1 && a.x === c.x && a.y === c.y;
          const crowdedLength = sharedOrigin
            ? Math.max(0, overlap - 64)
            : overlap;
          if (crowdedLength > 0)
            cost +=
              (crowdedLength * (extent || prior ? 10 : 5) + 36) *
              (1 - separation / required);
        } else {
          const v = vertical ? a : c,
            vEnd = vertical ? b : d;
          const h = vertical ? c : a,
            hEnd = vertical ? d : b;
          if (
            v.x > Math.min(h.x, hEnd.x) + 1 &&
            v.x < Math.max(h.x, hEnd.x) - 1 &&
            h.y > Math.min(v.y, vEnd.y) + 1 &&
            h.y < Math.max(v.y, vEnd.y) - 1
          )
            cost += 28;
        }
      }
    }
  }
  return cost;
}
function gridRoute(
  a: Point,
  b: Point,
  obstacles: readonly Bounds[],
  xRails: number[],
  yRails: number[],
) {
  // Sparse Manhattan visibility grid: obstacle boundaries and endpoint axes.
  const xs = [...new Set([a.x, b.x, ...xRails])].sort((m, n) => m - n);
  const ys = [...new Set([a.y, b.y, ...yRails])].sort((m, n) => m - n);
  const width = xs.length;
  const height = ys.length;
  const start = ys.indexOf(a.y) * width + xs.indexOf(a.x);
  const end = ys.indexOf(b.y) * width + xs.indexOf(b.x);
  const costs = new Map<number, number>([[start, 0]]);
  const previous = new Map<number, number>();
  const open = new Set<number>([start]);
  const point = (id: number): Point => ({
    x: xs[id % width],
    y: ys[Math.floor(id / width)],
  });
  let visited = 0;
  while (open.size && visited++ < 5000) {
    let current = -1;
    let best = Infinity;
    for (const id of open) {
      const score = costs.get(id)! + distance(point(id), b);
      if (score < best) {
        best = score;
        current = id;
      }
    }
    if (current === end) {
      const points = [b];
      let id = end;
      while (id !== start) {
        id = previous.get(id)!;
        points.push(point(id));
      }
      return compact(points.reverse());
    }
    open.delete(current);
    const x = current % width,
      y = Math.floor(current / width),
      p = point(current);
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ]) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const id = ny * width + nx,
        next = point(id);
      if (obstacles.some((r) => hits(p, next, r))) continue;
      const cost = costs.get(current)! + distance(p, next);
      if (cost >= (costs.get(id) ?? Infinity)) continue;
      costs.set(id, cost);
      previous.set(id, current);
      open.add(id);
    }
  }
  return undefined;
}

/** Reserve common face coordinates for a straight DFD connector or parallel pair. */
function straightDataFlow(
  edge: DiagramEdgeData,
  source: Bounds,
  target: Bounds,
  obstacles: readonly Bounds[],
  routed: readonly PositionedEdge[],
  flows: readonly DiagramEdgeData[],
  metrics?: DiagramTextMetrics,
): PositionedEdge | undefined {
  const sc = center(source),
    tc = center(target);
  const store =
    nodeType(source) === "dfd-store"
      ? source
      : nodeType(target) === "dfd-store"
        ? target
        : undefined;
  const process = store === source ? target : source;
  const below = store && store.y >= process.y + process.height;
  const horizontal = !below && Math.abs(tc.x - sc.x) >= Math.abs(tc.y - sc.y);
  const startSide: Side = horizontal
    ? tc.x > sc.x
      ? "right"
      : "left"
    : tc.y > sc.y
      ? "bottom"
      : "top";
  const endSide = opposite[startSide];
  if (
    !connectionSides(source).includes(startSide) ||
    !connectionSides(target).includes(endSide)
  )
    return;
  const face = (bounds: Bounds) => {
    const margin = nodeType(bounds) === "dfd-process" ? 14 : 6;
    const low = horizontal ? bounds.y : bounds.x;
    const size = horizontal ? bounds.height : bounds.width;
    return { low: low + margin, high: low + size - margin };
  };
  const a = face(source),
    b = face(target);
  const low = Math.max(a.low, b.low),
    high = Math.min(a.high, b.high);
  if (high < low) return;
  const related = flows.filter(
    (e) =>
      (e.from === edge.from && e.to === edge.to) ||
      (e.from === edge.to && e.to === edge.from),
  );
  const first = (horizontal ? sc.x < tc.x : sc.y < tc.y) ? edge.from : edge.to;
  related.sort((a, b) => Number(a.from !== first) - Number(b.from !== first));
  const lane = related.indexOf(edge);
  const spacing = 24;
  if ((related.length - 1) * spacing > high - low + 0.001) return;
  const coordinate =
    (low + high) / 2 + (lane - (related.length - 1) / 2) * spacing;
  const port = (bounds: Bounds, side: Side) => {
    const c = center(bounds);
    const half = (horizontal ? bounds.height : bounds.width) / 2;
    return relationshipPort(
      bounds,
      side,
      (coordinate - (horizontal ? c.y : c.x)) / half,
    );
  };
  const p = port(source, startSide),
    q = port(target, endSide);
  const separation = distance(p, q);
  const minimum =
    metrics && edge.label
      ? horizontal
        ? relationshipRun(edge, metrics, true)
        : labelSize(edge.label, metrics, true).height + 40
      : 24;
  if (
    separation < minimum ||
    (horizontal ? Math.abs(p.y - q.y) : Math.abs(p.x - q.x)) > 0.001
  )
    return;
  if (
    (horizontal ? (q.x - p.x) * (tc.x - sc.x) : (q.y - p.y) * (tc.y - sc.y)) <=
    0
  )
    return;
  if (
    collisionCount([p, q], obstacles) ||
    portCrowding(edge.from, p, routed) ||
    portCrowding(edge.to, q, routed)
  )
    return;
  if (congestion([p, q], routed, undefined, new Map()) > 0) return;
  return { edge, points: [p, q] };
}

export function routeEdge(
  edge: DiagramEdgeData,
  source: Bounds,
  target: Bounds,
  obstacles: readonly Bounds[],
  direction: Direction,
  routed: readonly PositionedEdge[],
  index = 0,
  metrics?: DiagramTextMetrics,
  plain = false,
  dataFlows?: readonly DiagramEdgeData[],
): PositionedEdge {
  if (dataFlows) {
    const direct = straightDataFlow(
      edge,
      source,
      target,
      obstacles,
      routed,
      dataFlows,
      metrics,
    );
    if (direct) return direct;
  }
  const extent =
    metrics && edge.label ? labelSize(edge.label, metrics, plain) : undefined;
  const startRun =
    metrics && edge.startLabel ? endpointLabelRun(edge, false, metrics) : 0;
  const endRun =
    metrics && edge.endLabel ? endpointLabelRun(edge, true, metrics) : 0;
  const labelStartSpace =
    metrics && extent
      ? endpointLabelRun(edge, false, metrics) + relationshipEndClearance
      : 0;
  const labelEndSpace =
    metrics && extent
      ? endpointLabelRun(edge, true, metrics) + relationshipEndClearance
      : 0;
  const labelExtents = new Map<PositionedEdge, LabelExtent>();
  if (metrics)
    for (const prior of routed) {
      if (prior.edge.label)
        labelExtents.set(prior, labelSize(prior.edge.label, metrics));
    }
  const all = [...obstacles, source, target];
  const lane = 30 + (index % 5) * 12;
  const left = Math.min(...all.map((b) => b.x)) - lane;
  const right = Math.max(...all.map((b) => b.x + b.width)) + lane;
  const top = Math.min(...all.map((b) => b.y)) - lane;
  const bottom = Math.max(...all.map((b) => b.y + b.height)) + lane;
  const xs = [
    ...new Set([
      left,
      right,
      ...all.flatMap((b) => [b.x - gap, b.x + b.width + gap]),
      ...routed.flatMap((e) => e.points.flatMap((p) => [p.x - 16, p.x + 16])),
    ]),
  ];
  const ys = [
    ...new Set([
      top,
      bottom,
      ...all.flatMap((b) => [b.y - gap, b.y + b.height + gap]),
      ...routed.flatMap((e) => e.points.flatMap((p) => [p.y - 16, p.y + 16])),
    ]),
  ];
  const preferred = forward[direction];
  const sc = center(source),
    tc = center(target);
  const horizontal = direction === "LR" || direction === "RL";
  const deltaMain = horizontal ? tc.x - sc.x : tc.y - sc.y;
  const deltaCross = horizontal ? tc.y - sc.y : tc.x - sc.x;
  const isForward =
    direction === "TB" || direction === "LR" ? deltaMain > 0 : deltaMain < 0;
  let preferredStart: Side = isForward ? preferred : opposite[preferred];
  let preferredEnd: Side = opposite[preferredStart];
  if (Math.abs(deltaMain) < 1) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "top"
        : "bottom"
      : deltaCross < 0
        ? "left"
        : "right";
    preferredEnd = opposite[preferredStart];
  }
  if (
    nodeType(source) === "decision" &&
    Math.abs(deltaCross) > 12 &&
    isForward
  ) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "top"
        : "bottom"
      : deltaCross < 0
        ? "left"
        : "right";
  }
  // A return edge from an outer branch should run around the graph,
  // rather than crowding the incoming branch and its label.
  if (
    !isForward &&
    Math.abs(deltaMain) > 12 &&
    Math.abs(deltaCross) > 12 &&
    nodeType(source) === "process" &&
    ["process", "decision", "terminal"].includes(nodeType(target) ?? "")
  ) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "bottom"
        : "top"
      : deltaCross < 0
        ? "right"
        : "left";
    preferredEnd = preferredStart;
  }
  if (nodeType(source) === "actor")
    preferredStart = tc.x < sc.x ? "left" : "right";
  if (nodeType(target) === "actor")
    preferredEnd = sc.x < tc.x ? "left" : "right";
  if (dataFlows && horizontal) {
    if (nodeType(target) === "dfd-store" && tc.y > sc.y) {
      preferredStart = "bottom";
      preferredEnd = "top";
    } else if (nodeType(source) === "dfd-store" && tc.y < sc.y) {
      preferredStart = "top";
      preferredEnd = "bottom";
    }
  }
  let best: Point[] = [];
  let bestScore = Infinity;
  const fallbackPorts: {
    a: Point;
    b: Point;
    ap: Point;
    bp: Point;
    score: number;
  }[] = [];
  const same = source === target;
  for (const startSide of connectionSides(source)) {
    for (const endSide of connectionSides(target)) {
      if (same && startSide === endSide) continue;
      const sourceOffsets = availablePortOffsets(
        source,
        edge.from,
        startSide,
        edge.start,
        routed,
      );
      const targetOffsets = availablePortOffsets(
        target,
        edge.to,
        endSide,
        edge.end,
        routed,
      );
      for (const sourceOffset of sourceOffsets) {
        for (const targetOffset of targetOffsets) {
          const a = relationshipPort(
              source,
              startSide,
              sourceOffset,
              edge.start,
            ),
            b = relationshipPort(target, endSide, targetOffset, edge.end);
          const ap = portStub(
              source,
              startSide,
              a,
              Math.max(22, startRun + 10),
            ),
            bp = portStub(target, endSide, b, Math.max(22, endRun + 10));
          const midX = (ap.x + bp.x) / 2,
            midY = (ap.y + bp.y) / 2;
          const near = (rails: number[], mid: number) =>
            [...rails]
              .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
              .slice(0, 48);
          const routes: Point[][] = [
            [ap, { x: ap.x, y: bp.y }, bp],
            [ap, { x: bp.x, y: ap.y }, bp],
            ...[midX, ...near(xs, midX)].map((x) => [
              ap,
              { x, y: ap.y },
              { x, y: bp.y },
              bp,
            ]),
            ...[midY, ...near(ys, midY)].map((y) => [
              ap,
              { x: ap.x, y },
              { x: bp.x, y },
              bp,
            ]),
            [
              ap,
              { x: ap.x, y: top },
              { x: right, y: top },
              { x: right, y: bp.y },
              bp,
            ],
            [
              ap,
              { x: left, y: ap.y },
              { x: left, y: bottom },
              { x: bp.x, y: bottom },
              bp,
            ],
          ];
          const preference =
            (startSide === preferredStart
              ? 0
              : nodeType(source) === "actor"
                ? 1400
                : dataFlows
                  ? 220
                  : 110) +
            (endSide === preferredEnd
              ? 0
              : nodeType(target) === "actor"
                ? 1400
                : dataFlows
                  ? 220
                  : 100) +
            (Math.abs(sourceOffset) + Math.abs(targetOffset)) * 12 +
            (nodeType(source) === "actor"
              ? 0
              : portCrowding(edge.from, a, routed)) +
            (nodeType(target) === "actor"
              ? 0
              : portCrowding(edge.to, b, routed));
          // Source/target interiors are also obstacles after leaving their ports.
          const inner = [...obstacles, source, ...(same ? [] : [target])];
          const stubCollisions =
            collisionCount([a, ap], obstacles) +
            collisionCount([bp, b], obstacles);
          if (!stubCollisions)
            fallbackPorts.push({
              a,
              b,
              ap,
              bp,
              score: preference + distance(ap, bp),
            });
          for (const route of routes) {
            const middle = compact(route);
            const points = compact([a, ...middle, b]);
            if (reverses(points)) continue;
            const shortBends = points
              .slice(2, -1)
              .reduce(
                (sum, p, i) =>
                  sum + Math.max(0, 20 - distance(points[i + 1], p)) * 14,
                0,
              );
            let labelPenalty = 0;
            if (extent) {
              let bestRoom = -Infinity;
              for (let j = 1; j < points.length; j++) {
                const a = points[j - 1],
                  b = points[j];
                const required =
                  plain || a.y === b.y ? extent.width : extent.height;
                const startSpace = j === 1 ? labelStartSpace : 12;
                const endSpace = j === points.length - 1 ? labelEndSpace : 12;
                bestRoom = Math.max(
                  bestRoom,
                  distance(a, b) - required - startSpace - endSpace,
                );
              }
              labelPenalty = Math.max(0, -bestRoom) * 8;
            }
            const baseScore =
              pathLength(points) +
              points.length * (dataFlows ? 60 : 16) +
              preference +
              shortBends +
              labelPenalty;
            if (baseScore >= bestScore) continue;
            const collisions = collisionCount(middle, inner) + stubCollisions;
            const score =
              collisions * 1_000_000 +
              baseScore +
              congestion(points, routed, extent, labelExtents);
            if (score < bestScore) {
              bestScore = score;
              best = points;
            }
          }
        }
      }
    }
  }
  if (bestScore >= 1_000_000) {
    // The shortest candidate's stubs may be blocked. Try alternative clear
    // ports instead of accepting a route through a card.
    fallbackPorts.sort((a, b) => a.score - b.score);
    const inner = [...obstacles, source, ...(same ? [] : [target])];
    for (const { a, b, ap, bp } of fallbackPorts.slice(0, 16)) {
      const route = gridRoute(ap, bp, inner, xs, ys);
      if (!route || collisionCount(route, inner)) continue;
      const candidate = compact([a, ...route, b]);
      if (!reverses(candidate)) {
        best = candidate;
        break;
      }
    }
  }
  if (!best.length) best = [center(source), center(target)];
  return { edge, points: best };
}
