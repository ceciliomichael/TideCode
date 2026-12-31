import type {
  Bounds,
  DiagramTextMetrics,
  Point,
  PositionedEdge,
} from "../types";
import { wrapText } from "./textMetrics";
import { edgePolyline, segmentHits } from "./edgeGeometry";
import { relationshipText } from "../utilities/umlNotation";
export { segmentHits } from "./edgeGeometry";

export const relationshipLabelGap = 2;
export const relationshipEndClearance = 20;
const cornerClearance = 12;

function markerLength(marker: PositionedEdge["edge"]["start"]) {
  if (!marker) return 0;
  if (marker === "diamond" || marker === "filled-diamond") return 12;
  if (["arrow", "open", "triangle"].includes(marker)) return 10;
  return 19;
}

export function multiplicitySize(value: string, metrics: DiagramTextMetrics) {
  return { width: metrics.width(value, 500) + 4, height: metrics.fontSize + 2 };
}

export function endpointLabelRun(
  edge: PositionedEdge["edge"],
  end: boolean,
  metrics: DiagramTextMetrics,
) {
  const value = end ? edge.endLabel : edge.startLabel;
  const marker = markerLength(end ? edge.end : edge.start);
  if (!value) return marker + 4;
  const { width, height } = multiplicitySize(value, metrics);
  return marker + Math.max(width, height) + 8;
}

export function relationshipRun(
  edge: PositionedEdge["edge"],
  metrics: DiagramTextMetrics,
  plain: boolean,
  horizontal = true,
) {
  const size = edge.label ? labelSize(edge.label, metrics, plain) : undefined;
  const body = size
    ? (plain || horizontal ? size.width : size.height) +
      relationshipEndClearance * 2
    : 0;
  return (
    body +
    endpointLabelRun(edge, false, metrics) +
    endpointLabelRun(edge, true, metrics)
  );
}

export function overlaps(a: Bounds, b: Bounds, padding = 0) {
  if (a.angle || b.angle) {
    // Separating-axis projections for two oriented rectangles. Use their
    // centers and half-extents directly, without allocating corner arrays.
    const ar = ((a.angle ?? 0) * Math.PI) / 180;
    const br = ((b.angle ?? 0) * Math.PI) / 180;
    const dx = b.x + b.width / 2 - a.x - a.width / 2;
    const dy = b.y + b.height / 2 - a.y - a.height / 2;
    const aw = (a.width + padding) / 2,
      ah = (a.height + padding) / 2;
    const bw = (b.width + padding) / 2,
      bh = (b.height + padding) / 2;
    if (Math.hypot(dx, dy) >= Math.hypot(aw, ah) + Math.hypot(bw, bh))
      return false;
    const c = Math.abs(Math.cos(ar - br)),
      s = Math.abs(Math.sin(ar - br));
    return (
      Math.abs(dx * Math.cos(ar) + dy * Math.sin(ar)) < aw + bw * c + bh * s &&
      Math.abs(-dx * Math.sin(ar) + dy * Math.cos(ar)) < ah + bw * s + bh * c &&
      Math.abs(dx * Math.cos(br) + dy * Math.sin(br)) < bw + aw * c + ah * s &&
      Math.abs(-dx * Math.sin(br) + dy * Math.cos(br)) < bh + aw * s + ah * c
    );
  }
  return (
    a.x < b.x + b.width + padding &&
    a.x + a.width + padding > b.x &&
    a.y < b.y + b.height + padding &&
    a.y + a.height + padding > b.y
  );
}
export function labelSize(
  text: string,
  metrics: DiagramTextMetrics,
  plain = false,
) {
  const lines = wrapText(relationshipText(text, plain), metrics, 180, 500);
  return {
    width: Math.max(
      plain ? 8 : 28,
      ...lines.map((line) => metrics.width(line, 500) + (plain ? 4 : 16)),
    ),
    height: plain
      ? (lines.length - 1) * metrics.lineHeight + metrics.fontSize + 2
      : lines.length * metrics.lineHeight + 8,
  };
}

/** Rotated label bounds follow the local connector tangent. */
export function adjacentLabelBoxes(
  a: Point,
  b: Point,
  fraction: number,
  size: Pick<Bounds, "width" | "height">,
  clearance = relationshipLabelGap,
): Bounds[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!length) return [];
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle <= -90) angle += 180;
  const radians = (angle * Math.PI) / 180;
  const nx = Math.sin(radians),
    ny = -Math.cos(radians);
  const { width, height } = size;
  const distance = height / 2 + clearance;
  return [1, -1].map((side) => ({
    x: a.x + (b.x - a.x) * fraction + nx * distance * side - width / 2,
    y: a.y + (b.y - a.y) * fraction + ny * distance * side - height / 2,
    width,
    height,
    angle,
  }));
}

export function placeMultiplicity(
  edge: PositionedEdge,
  end: boolean,
  obstacles: readonly Bounds[],
  edges: readonly PositionedEdge[],
  labels: readonly Bounds[],
  metrics: DiagramTextMetrics,
  plain = false,
): Bounds | undefined {
  const value = end ? edge.edge.endLabel : edge.edge.startLabel;
  if (!value) return undefined;
  const { width, height } = plain
    ? multiplicitySize(value, metrics)
    : {
        width: Math.max(24, metrics.width(value, 500) + 12),
        height: metrics.lineHeight + 4,
      };
  const marker = markerLength(end ? edge.edge.end : edge.edge.start);
  const points = end ? [...edgePolyline(edge)].reverse() : edgePolyline(edge);
  const paths = edges.map(edgePolyline);
  let best: Bounds | undefined,
    score = Infinity,
    traversed = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    const halfAlong = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
    const near = Math.max(halfAlong + 4, marker + halfAlong + 4 - traversed);
    const far =
      length - halfAlong - (i < points.length - 1 ? cornerClearance : 4);
    const distances = [
      ...new Set([near, near + 4, near + 8, (near + far) / 2, far]),
    ];
    const preferredSide =
      Math.abs(dy) > Math.abs(dx) ? Math.sign(dy) : -Math.sign(dx);
    for (const along of distances) {
      if (along < near || along > far) continue;
      const fraction = along / length;
      const distance = traversed + along;
      for (const side of [-1, 1]) {
        const offset =
          (Math.abs(dy) * width) / 2 +
          (Math.abs(dx) * height) / 2 +
          (plain ? 3 : 8);
        const x = a.x + dx * fraction * length - dy * offset * side - width / 2;
        const y =
          a.y + dy * fraction * length + dx * offset * side - height / 2;
        const box = { x, y, width, height };
        const collisions =
          obstacles.filter((item) => overlaps(box, item, 5)).length +
          labels.filter((item) => overlaps(box, item, 4)).length;
        let crossings = 0;
        for (const path of paths)
          for (let j = 1; j < path.length; j++)
            if (segmentHits(path[j - 1], path[j], box, 2)) crossings++;
        const cost =
          collisions * 100000 +
          crossings * 10000 +
          traversed * 3 +
          distance +
          (side === preferredSide ? 0 : 0.5);
        if (cost < score) {
          score = cost;
          best = box;
        }
      }
    }
    traversed += length;
  }
  // Keep a label visible even on an unusually short externally positioned edge.
  if (!best && points.length > 1) {
    const a = points[0],
      b = points[1];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    const along = Math.min(length / 2, marker + height / 2 + 4);
    const offset = (Math.abs(dy) * width + Math.abs(dx) * height) / 2 + 3;
    return {
      x: a.x + dx * along - dy * offset - width / 2,
      y: a.y + dy * along + dx * offset - height / 2,
      width,
      height,
    };
  }
  return best;
}

// Position after every connector has been routed, so labels can avoid future
// as well as preceding edges. Prefer the middle of a straight, clear segment.
export function placeEdgeLabel(
  edge: PositionedEdge,
  obstacles: readonly Bounds[],
  others: readonly PositionedEdge[],
  labels: readonly Bounds[],
  metrics: DiagramTextMetrics,
  straightRelationship = false,
  plain = false,
  dataFlow = false,
): Bounds | undefined {
  if (!edge.edge.label) return undefined;
  const { width, height } = labelSize(edge.edge.label, metrics, plain);
  const points = edgePolyline(edge);
  const otherPaths = (plain ? [...others, edge] : others).map(edgePolyline);
  const lengths = points
    .slice(1)
    .map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = lengths.reduce((a, b) => a + b, 0);
  const startSpace =
    endpointLabelRun(edge.edge, false, metrics) + relationshipEndClearance;
  const endSpace =
    endpointLabelRun(edge.edge, true, metrics) + relationshipEndClearance;
  let best: Bounds | undefined;
  let score = Infinity;
  let bestCollisions = Infinity;
  // Keep the text close unless every candidate at that clearance collides.
  for (const clearance of plain
    ? [relationshipLabelGap, 4, 8, 14, 22, 32, 48, 64]
    : [relationshipLabelGap]) {
    let traversed = 0;
    for (let i = 0; i < lengths.length; i++) {
      const a = points[i],
        b = points[i + 1],
        length = lengths[i];
      if (!length) continue;
      const halfExtent =
        plain && !dataFlow
          ? width / 2
          : (Math.abs(b.x - a.x) * width + Math.abs(b.y - a.y) * height) /
            (2 * length);
      // Sample both directions from the midpoint; narrower lanes may have
      // usable space between the previous five fixed candidate positions.
      const fractions = Array.from(
        { length: straightRelationship ? 39 : 19 },
        (_, index) => (index + 1) / (straightRelationship ? 40 : 20),
      );
      for (const fraction of fractions) {
        const p = {
          x: a.x + (b.x - a.x) * fraction,
          y: a.y + (b.y - a.y) * fraction,
        };
        const centered = {
          x: p.x - width / 2,
          y: p.y - height / 2,
          width,
          height,
        };
        const candidates = dataFlow
          ? a.x === b.x
            ? [
                { ...centered, x: p.x - width - clearance },
                { ...centered, x: p.x + clearance },
              ]
            : [
                { ...centered, y: p.y - height - clearance },
                { ...centered, y: p.y + clearance },
              ]
          : plain
            ? adjacentLabelBoxes(a, b, fraction, { width, height }, clearance)
            : [centered];
        for (const [side, candidate] of candidates.entries()) {
          const position = traversed + length * fraction;
          const clear = edge.curve
            ? Math.min(position, total - position) -
              Math.hypot(width, height) / 2
            : Math.min(length * fraction, length * (1 - fraction)) - halfExtent;
          const collisions =
            obstacles.filter((r) => overlaps(candidate, r, 10)).length +
            labels.filter((r) => overlaps(candidate, r, 8)).length;
          let crossings = 0;
          let actualCrossings = 0;
          for (const [otherIndex, other] of otherPaths.entries()) {
            for (let j = 1; j < other.length; j++) {
              if (
                (!plain || otherIndex < others.length) &&
                segmentHits(other[j - 1], other[j], candidate, 7)
              )
                crossings++;
              if (segmentHits(other[j - 1], other[j], candidate, 1))
                actualCrossings++;
            }
          }
          const endpointPenalty =
            Math.max(0, startSpace + halfExtent - position) +
            Math.max(0, endSpace + halfExtent - (total - position));
          const cornerPenalty =
            (endpointPenalty + Math.max(0, cornerClearance - clear)) *
            (plain ? 200 : 60);
          const hardCollisions =
            obstacles.filter((r) => overlaps(candidate, r, 1)).length +
            labels.filter((r) => overlaps(candidate, r, 4)).length +
            actualCrossings;
          const value =
            collisions * 100000 +
            crossings * 10000 +
            cornerPenalty +
            Math.abs(traversed + length * fraction - total / 2) +
            (dataFlow &&
            ((a.y === b.y && a.x > b.x) || (a.x === b.x && a.y > b.y))
              ? 1 - side
              : side) *
              24 +
            (clearance - relationshipLabelGap) * 80;
          if (
            hardCollisions < bestCollisions ||
            (hardCollisions === bestCollisions && value < score)
          ) {
            bestCollisions = hardCollisions;
            score = value;
            best = candidate;
          }
        }
      }
      traversed += length;
    }
    if (bestCollisions === 0) break;
  }
  return best;
}
