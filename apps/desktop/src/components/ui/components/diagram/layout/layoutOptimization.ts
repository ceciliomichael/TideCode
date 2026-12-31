import type { Bounds, Point, PositionedEdge } from "../types";
import { edgePolyline, segmentHits, properCrossing } from "./edgeGeometry";

export interface LayoutLink {
  from: number;
  to: number;
  label?: Pick<Bounds, "width" | "height">;
}

export const crossing = properCrossing;

export function connectorCrossings(edges: readonly PositionedEdge[]) {
  const paths = edges.map(edgePolyline);
  let crossings = 0;
  for (let i = 0; i < paths.length; i++)
    for (let j = 0; j < i; j++)
      for (let a = 1; a < paths[i].length; a++)
        for (let b = 1; b < paths[j].length; b++)
          if (
            crossing(paths[i][a - 1], paths[i][a], paths[j][b - 1], paths[j][b])
          )
            crossings++;
  return crossings;
}

/** Exact permutations for small graphs, without allocating a factorial array. */
export function visitPermutations(
  order: number[],
  visit: (order: number[]) => void,
  offset = 0,
) {
  if (offset === order.length) {
    visit(order);
    return;
  }
  for (let i = offset; i < order.length; i++) {
    [order[offset], order[i]] = [order[i], order[offset]];
    visitPermutations(order, visit, offset + 1);
    [order[offset], order[i]] = [order[i], order[offset]];
  }
}

/** Penalize hidden lines first, then overlapping and crossing relationships. */
export function relationshipCost(
  positions: Point[],
  boxes: Bounds[],
  links: LayoutLink[],
) {
  let cost = 0;
  for (const [i, link] of links.entries()) {
    const a = positions[link.from],
      b = positions[link.to];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    cost += length * 0.18;
    for (const [index, box] of boxes.entries()) {
      if (index !== link.from && index !== link.to && segmentHits(a, b, box, 5))
        cost += 100000;
    }
    for (const prior of links.slice(0, i)) {
      const c = positions[prior.from],
        d = positions[prior.to];
      if (crossing(a, b, c, d)) cost += 4500;
      const otherLength = Math.hypot(d.x - c.x, d.y - c.y);
      if (
        !otherLength ||
        Math.abs(dx * (d.y - c.y) - dy * (d.x - c.x)) / (length * otherLength) >
          0.06
      )
        continue;
      if (Math.abs(dx * (c.y - a.y) - dy * (c.x - a.x)) / length > 14) continue;
      const t1 = ((c.x - a.x) * dx + (c.y - a.y) * dy) / length;
      const t2 = ((d.x - a.x) * dx + (d.y - a.y) * dy) / length;
      // Shared actor endpoints are allowed to fan out, but collinear paths
      // that conceal another relationship are expensive.
      const overlap = Math.max(
        0,
        Math.min(length, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)),
      );
      if (overlap > 16) cost += (overlap - 16) * 45;
    }
  }
  return cost;
}

/** Bounded bidirectional rank ordering. Never change rank or edge direction. */
export function optimizeLayers<T extends { id: string }>(
  layers: T[][],
  adjacent: ReadonlyMap<string, readonly string[] | ReadonlySet<string>>,
) {
  const links = [...adjacent].flatMap(([from, targets]) =>
    [...targets].map((to) => ({ from, to })),
  );
  if (links.length > 400 || layers.every((layer) => layer.length <= 1)) return;
  const positions = (candidate: T[][]) =>
    new Map(
      candidate.flatMap((layer, rank) =>
        layer.map(
          (block, index) =>
            [block.id, { x: rank, y: index - (layer.length - 1) / 2 }] as const,
        ),
      ),
    );
  const cost = (candidate: T[][]) => {
    const p = positions(candidate);
    let score = 0;
    const segments = links.flatMap(({ from, to }) =>
      p.has(from) && p.has(to) ? [[p.get(from)!, p.get(to)!]] : [],
    );
    for (const [i, [a, b]] of segments.entries()) {
      score += Math.abs(a.y - b.y) * 0.25;
      for (const [c, d] of segments.slice(0, i))
        if (crossing(a, b, c, d)) score += 100;
    }
    return score;
  };
  let best = layers.map((layer) => [...layer]);
  let bestCost = cost(best);
  let current = best.map((layer) => [...layer]);
  for (let pass = 0; pass < 6; pass++) {
    const indices = current.map((_, i) => i);
    if (pass % 2) indices.reverse();
    for (const index of indices) {
      const p = positions(current);
      const score = (block: T) => {
        const neighbors = links.flatMap(({ from, to }) => {
          const other = from === block.id ? to : to === block.id ? from : null;
          const point = other ? p.get(other) : undefined;
          return point && (pass % 2 ? point.x > index : point.x < index)
            ? [point.y]
            : [];
        });
        return neighbors.length
          ? neighbors.reduce((a, b) => a + b, 0) / neighbors.length
          : p.get(block.id)!.y;
      };
      current[index].sort((a, b) => score(a) - score(b));
    }
    const value = cost(current);
    if (value < bestCost - 0.001) {
      bestCost = value;
      best = current.map((layer) => [...layer]);
    }
  }
  // Retain the original order on ties, including conventional Yes/No branches.
  layers.splice(0, layers.length, ...best);
}
