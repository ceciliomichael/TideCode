import type {
  Bounds,
  Direction,
  Marker,
  Point,
  PositionedEdge,
} from "../types";
import {
  center,
  connectionPort,
  nodeType,
  opposite,
  relationshipPort,
  type Side,
} from "./nodeGeometry";
// Incoming and outgoing edges reserve the same pool of physical ports.
export function portCrowding(
  id: string,
  point: Point,
  routed: readonly PositionedEdge[],
) {
  let cost = 0;
  for (const other of routed) {
    const ports = [
      ...(other.edge.from === id ? [other.points[0]] : []),
      ...(other.edge.to === id ? [other.points.at(-1)!] : []),
    ];
    for (const port of ports) {
      const separation = Math.hypot(point.x - port.x, point.y - port.y);
      if (separation < 14) cost += (14 - separation) * 160;
    }
  }
  return cost;
}

// A free face midpoint is the default attachment, not a route-length option.
export function availablePortOffsets(
  bounds: Bounds,
  id: string,
  side: Side,
  marker: Marker | undefined,
  routed: readonly PositionedEdge[],
) {
  const midpoint = relationshipPort(bounds, side, 0, marker);
  if (!portCrowding(id, midpoint, routed)) return [0];
  return [0, -0.42, 0.42, -0.72, 0.72];
}

// A line intersects a rectangle when its clipped parameter interval is nonempty.
export function segmentHits(a: Point, b: Point, bounds: Bounds, padding = 5) {
  if (bounds.angle) {
    const radians = (-bounds.angle * Math.PI) / 180;
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const local = (p: Point) => ({
      x: cx + (p.x - cx) * Math.cos(radians) - (p.y - cy) * Math.sin(radians),
      y: cy + (p.x - cx) * Math.sin(radians) + (p.y - cy) * Math.cos(radians),
    });
    a = local(a);
    b = local(b);
  }
  let first = 0;
  let last = 1;
  for (const [origin, delta, min, max] of [
    [a.x, b.x - a.x, bounds.x - padding, bounds.x + bounds.width + padding],
    [a.y, b.y - a.y, bounds.y - padding, bounds.y + bounds.height + padding],
  ]) {
    if (delta === 0) {
      if (origin <= min || origin >= max) return false;
      continue;
    }
    const near = Math.min((min - origin) / delta, (max - origin) / delta);
    const far = Math.max((min - origin) / delta, (max - origin) / delta);
    first = Math.max(first, near);
    last = Math.min(last, far);
    if (first >= last) return false;
  }
  return first < last;
}

export function properCrossing(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return (
    side(a, b, c) * side(a, b, d) < -1e-6 &&
    side(c, d, a) * side(c, d, b) < -1e-6
  );
}

// Ordinary UML relationships follow the line between their endpoints, not
// the orthogonal graph router. Clip that line against the actual ellipse.
export function straightUseCaseEdge(
  edge: PositionedEdge["edge"],
  source: Bounds,
  target: Bounds,
  obstacles: readonly Bounds[] = [],
  routed: readonly PositionedEdge[] = [],
): PositionedEdge {
  const anchor = (bounds: Bounds) =>
    nodeType(bounds) === "actor"
      ? { x: bounds.x + bounds.width / 2, y: bounds.y + 32 }
      : center(bounds);
  const a = anchor(source);
  const b = anchor(target);
  const rim = (bounds: Bounds, origin: Point, toward: Point): Point => {
    const dx = toward.x - origin.x;
    const dy = toward.y - origin.y;
    const length = Math.hypot(dx, dy);
    if (!length) return origin;
    const type = nodeType(bounds);
    let radius = 0;
    if (type === "usecase") {
      radius =
        length / Math.hypot(dx / (bounds.width / 2), dy / (bounds.height / 2));
    } else if (type !== "actor") {
      radius =
        length /
        Math.max(
          Math.abs(dx) / (bounds.width / 2),
          Math.abs(dy) / (bounds.height / 2),
        );
    }
    const distance = Math.min(length / 2, radius);
    return {
      x: origin.x + (dx / length) * distance,
      y: origin.y + (dy / length) * distance,
    };
  };
  const direct: PositionedEdge = {
    edge,
    points: [rim(source, a, b), rim(target, b, a)],
  };
  if (source === target) return direct;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const oppositeAngle = angle + Math.PI;
  const choices = [
    0,
    -Math.PI / 12,
    Math.PI / 12,
    -Math.PI / 6,
    Math.PI / 6,
    -Math.PI / 3,
    Math.PI / 3,
    -Math.PI / 2,
    Math.PI / 2,
  ];
  const endpoint = (bounds: Bounds, origin: Point, theta: number) =>
    rim(bounds, origin, {
      x: origin.x + Math.cos(theta) * 10000,
      y: origin.y + Math.sin(theta) * 10000,
    });
  const scorePath = (points: Point[]) => {
    const [p, q] = points;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const collisions = obstacles.filter((box) =>
      segmentHits(p, q, box, 4),
    ).length;
    const crowding =
      (nodeType(source) === "actor" ? 0 : portCrowding(edge.from, p, routed)) +
      (nodeType(target) === "actor" ? 0 : portCrowding(edge.to, q, routed));
    let overlap = 0;
    let crossings = 0;
    for (const prior of routed) {
      for (let i = 1; i < prior.points.length; i++) {
        const c = prior.points[i - 1],
          d = prior.points[i];
        if (properCrossing(p, q, c, d)) crossings++;
        const dx = q.x - p.x,
          dy = q.y - p.y;
        const otherLength = Math.hypot(d.x - c.x, d.y - c.y);
        if (!length || !otherLength) continue;
        if (
          Math.abs(dx * (d.y - c.y) - dy * (d.x - c.x)) /
            (length * otherLength) >
          0.06
        )
          continue;
        if (Math.abs(dx * (c.y - p.y) - dy * (c.x - p.x)) / length > 12)
          continue;
        const t1 = ((c.x - p.x) * dx + (c.y - p.y) * dy) / length;
        const t2 = ((d.x - p.x) * dx + (d.y - p.y) * dy) / length;
        overlap += Math.max(
          0,
          Math.min(length, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)),
        );
      }
    }
    return (
      collisions * 100000 +
      crossings * 5000 +
      overlap * 60 +
      crowding +
      length * 0.05
    );
  };
  let best = direct;
  let bestScore = scorePath(direct.points);
  if (bestScore < 100) return direct;
  const offsetsFrom = nodeType(source) === "usecase" ? choices : [0];
  const offsetsTo = nodeType(target) === "usecase" ? choices : [0];
  for (const from of offsetsFrom)
    for (const to of offsetsTo) {
      const p = endpoint(source, a, angle + from);
      const q = endpoint(target, b, oppositeAngle + to);
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 12) continue;
      // The connector must leave the ellipse outward from its actual rim.
      const dx = (q.x - p.x) / length,
        dy = (q.y - p.y) / length;
      const outward = (
        bounds: Bounds,
        origin: Point,
        port: Point,
        vx: number,
        vy: number,
      ) =>
        nodeType(bounds) !== "usecase" ||
        ((port.x - origin.x) * vx) / (bounds.width / 2) ** 2 +
          ((port.y - origin.y) * vy) / (bounds.height / 2) ** 2 >
          0;
      if (!outward(source, a, p, dx, dy) || !outward(target, b, q, -dx, -dy))
        continue;
      const points = [p, q];
      const cost = scorePath(points) + (Math.abs(from) + Math.abs(to)) * 45;
      if (cost < bestScore) {
        best = { edge, points };
        bestScore = cost;
      }
    }
  return best;
}

export function edgePolyline(edge: PositionedEdge): Point[] {
  if (!edge.curve) return edge.points;
  const a = edge.points[0];
  const b = edge.points.at(-1)!;
  const [p, q] = edge.curve;
  return Array.from({ length: 33 }, (_, index) => {
    const t = index / 32;
    const u = 1 - t;
    return {
      x:
        u ** 3 * a.x + 3 * u * u * t * p.x + 3 * u * t * t * q.x + t ** 3 * b.x,
      y:
        u ** 3 * a.y + 3 * u * u * t * p.y + 3 * u * t * t * q.y + t ** 3 * b.y,
    };
  });
}

const forward: Record<Direction, Side> = {
  TB: "bottom",
  BT: "top",
  LR: "right",
  RL: "left",
};

// A forward edge can use a smooth cubic when the direct corridor is clear.
// Return edges and obstructed connections keep the existing obstacle router.
export function smoothForwardEdge(
  edge: PositionedEdge,
  source: Bounds,
  target: Bounds,
  obstacles: readonly Bounds[],
  direction: Direction,
  routed: readonly PositionedEdge[] = [],
): PositionedEdge {
  if (source === target || edge.edge.start) return edge;
  const sc = center(source);
  const tc = center(target);
  const horizontal = direction === "LR" || direction === "RL";
  const sign = direction === "LR" || direction === "TB" ? 1 : -1;
  const main = (point: Point) => (horizontal ? point.x : point.y);
  const cross = (point: Point) => (horizontal ? point.y : point.x);
  const delta = (main(tc) - main(sc)) * sign;
  const offset = cross(tc) - cross(sc);
  if (delta < 40 || Math.abs(offset) < 12) return edge;
  const side = forward[direction];
  const decision = nodeType(source) === "decision";
  const sourceOffset = decision ? Math.sign(offset) * 0.48 : 0;
  const availablePort = (
    bounds: Bounds,
    id: string,
    face: Side,
    preferred: number,
  ) => {
    const midpoint = connectionPort(bounds, face, preferred);
    if (!portCrowding(id, midpoint, routed)) return midpoint;
    const candidates = [preferred, 0, -0.42, 0.42, -0.72, 0.72].map(
      (offset) => ({
        offset,
        point: connectionPort(bounds, face, offset),
      }),
    );
    candidates.sort(
      (a, b) =>
        portCrowding(id, a.point, routed) -
        portCrowding(id, b.point, routed) +
        Math.abs(a.offset - preferred) * 30 -
        Math.abs(b.offset - preferred) * 30,
    );
    return candidates[0].point;
  };
  const a = availablePort(source, edge.edge.from, side, sourceOffset);
  const b = availablePort(target, edge.edge.to, opposite[side], 0);
  if (
    portCrowding(edge.edge.from, a, routed) > 0 ||
    portCrowding(edge.edge.to, b, routed) > 0
  )
    return edge;
  const span = (main(b) - main(a)) * sign;
  if (span < 36) return edge;
  const point = (m: number, c: number): Point =>
    horizontal ? { x: m, y: c } : { x: c, y: m };
  const handle = span * 0.44;
  const p = point(
    main(a) + sign * handle,
    cross(a) + (decision ? (cross(b) - cross(a)) * 0.32 : 0),
  );
  const q = point(main(b) - sign * handle, cross(b));
  const candidate: PositionedEdge = { ...edge, points: [a, b], curve: [p, q] };
  const samples = edgePolyline(candidate);
  for (let i = 1; i < samples.length; i++) {
    if (
      obstacles.some((bounds) =>
        segmentHits(samples[i - 1], samples[i], bounds, 10),
      )
    )
      return edge;
  }
  return candidate;
}
