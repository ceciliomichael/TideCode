import type { Bounds, Marker, Point, PositionedNode } from "../types";

export type Side = "top" | "bottom" | "left" | "right";
export const sides: Side[] = ["top", "bottom", "left", "right"];
export const opposite: Record<Side, Side> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};
export const center = (bounds: Bounds): Point => ({
  x: bounds.x + bounds.width / 2,
  y: bounds.y + bounds.height / 2,
});
export function nodeType(bounds: Bounds) {
  return "node" in bounds ? (bounds as PositionedNode).node.type : undefined;
}
export function extend(point: Point, side: Side, distance: number): Point {
  return {
    x:
      point.x + (side === "left" ? -distance : side === "right" ? distance : 0),
    y:
      point.y + (side === "top" ? -distance : side === "bottom" ? distance : 0),
  };
}
export function connectionSides(bounds: Bounds): Side[] {
  const type = nodeType(bounds);
  return type === "actor"
    ? ["left", "right"]
    : type === "dfd-store"
      ? ["top", "bottom", "left"]
      : sides;
}

// Offset is a fraction of the half-width/height along the face. All ports
// lie on the actual outline; the outer stub remains outside the full bounds.
export function connectionPort(
  bounds: Bounds,
  side: Side,
  offset = 0,
  clearance = 0,
) {
  const c = center(bounds);
  const horizontal = side === "left" || side === "right";
  const halfMain = (horizontal ? bounds.width : bounds.height) / 2;
  const halfCross = (horizontal ? bounds.height : bounds.width) / 2;
  const type = nodeType(bounds);
  let cross = halfCross * offset;
  let main = halfMain;
  if (type === "actor" && horizontal) {
    cross = 32 - bounds.height / 2;
    main = 0;
  } else if (
    type === "circle" ||
    type === "usecase" ||
    type === "start" ||
    type === "end"
  ) {
    const radiusMain = halfMain - (type === "end" ? 1 : 0);
    const radiusCross = halfCross - (type === "end" ? 1 : 0);
    cross = radiusCross * offset;
    main = radiusMain * Math.sqrt(1 - offset * offset);
  } else if (type === "decision" || type === "merge") {
    main = halfMain * (1 - Math.abs(offset));
  } else if (type === "input") {
    if (horizontal)
      main =
        halfMain - 8 + ((side === "left" ? cross : -cross) * 8) / halfCross;
    else
      cross =
        side === "top"
          ? Math.max(-halfCross + 16, cross)
          : Math.min(halfCross - 16, cross);
  } else if (type === "asymmetric" && side === "left") {
    main = halfMain - 16 * (1 - Math.abs(offset));
  } else if (type === "database") {
    if (!horizontal) main = halfMain - 12 + 12 * Math.sqrt(1 - offset * offset);
    else cross = Math.max(-halfCross + 12, Math.min(halfCross - 12, cross));
  } else if (type === "terminal") {
    const radius = Math.min(bounds.height / 2, bounds.width / 2);
    if (horizontal)
      main =
        halfMain -
        radius +
        Math.sqrt(Math.max(0, radius * radius - cross * cross));
    else
      cross = Math.max(
        -halfCross + radius,
        Math.min(halfCross - radius, cross),
      );
  } else {
    // Keep rectangular ports on the straight portion, outside rounded corners.
    const radius = [
      "class",
      "object",
      "artifact",
      "note",
      "dfd-store",
      "dfd-external",
    ].includes(type ?? "")
      ? 0
      : Math.min(14, halfMain, halfCross);
    cross = Math.max(-halfCross + radius, Math.min(halfCross - radius, cross));
  }
  const sign = side === "left" || side === "top" ? -1 : 1;
  const point = horizontal
    ? { x: c.x + sign * main, y: c.y + cross }
    : { x: c.x + cross, y: c.y + sign * main };
  return extend(point, side, clearance);
}

export function portStub(
  bounds: Bounds,
  side: Side,
  point: Point,
  distance: number,
): Point {
  if (side === "left") return { x: bounds.x - distance, y: point.y };
  if (side === "right")
    return { x: bounds.x + bounds.width + distance, y: point.y };
  if (side === "top") return { x: point.x, y: bounds.y - distance };
  return { x: point.x, y: bounds.y + bounds.height + distance };
}

// Cardinality symbols terminate on the entity face, not in the arrowhead gap.
// Keep the entire fork on the straight section of a rounded entity outline.
export function relationshipPort(
  bounds: Bounds,
  side: Side,
  offset: number,
  marker?: Marker,
) {
  const cardinality =
    marker !== undefined &&
    [
      "crow",
      "many",
      "one",
      "optional",
      "zero-many",
      "zero-one",
      "one-many",
    ].includes(marker);
  if (!cardinality) return connectionPort(bounds, side, offset);
  const halfCross =
    (side === "left" || side === "right" ? bounds.height : bounds.width) / 2;
  const halfMain =
    (side === "left" || side === "right" ? bounds.width : bounds.height) / 2;
  if (nodeType(bounds) === "entity") {
    // Keep enough clearance for the entire cardinality symbol, even on
    // the square-cornered entity outline.
    const radius = Math.min(14, halfCross, halfMain);
    const limit = Math.max(0, halfCross - radius - 7.5) / (halfCross || 1);
    offset = Math.max(-limit, Math.min(limit, offset));
  }
  return connectionPort(bounds, side, offset, 0);
}

/** Contact is measured at the painted border, not the shape's centerline.
 * The marker's round outline also extends half its stroke past its vertex.
 * Project that clearance along the connector when it meets a sloped face.
 */
export function markerContactInset(
  bounds: Bounds,
  point: Point,
  toward: Point,
  marker: Marker | undefined,
  strokeWidth: number,
) {
  if (!marker) return 0;
  const type = nodeType(bounds);
  const border =
    type === "start" || type === "fork" || type === "join"
      ? 0
      : type === "end" || type === "actor"
        ? strokeWidth
        : (("node" in bounds
            ? (bounds as PositionedNode).node.style?.strokeWidth
            : undefined) ?? 1);
  const clearance = (border + (marker === "arrow" ? 0 : strokeWidth)) / 2;
  if (!clearance) return 0;
  const dx = toward.x - point.x;
  const dy = toward.y - point.y;
  const length = Math.hypot(dx, dy);
  if (!length) return 0;
  const c = center(bounds);
  let nx = dx;
  let ny = dy;
  if (
    type === "circle" ||
    type === "usecase" ||
    type === "start" ||
    type === "end"
  ) {
    const rx = bounds.width / 2 - (type === "end" ? 1 : 0);
    const ry = bounds.height / 2 - (type === "end" ? 1 : 0);
    nx = (point.x - c.x) / (rx * rx);
    ny = (point.y - c.y) / (ry * ry);
  } else if (type === "decision" || type === "merge") {
    nx = Math.sign(point.x - c.x) / (bounds.width / 2);
    ny = Math.sign(point.y - c.y) / (bounds.height / 2);
  }
  const normalLength = Math.hypot(nx, ny);
  const projection = normalLength
    ? (dx * nx + dy * ny) / (length * normalLength)
    : 1;
  return clearance / Math.max(0.35, projection);
}
