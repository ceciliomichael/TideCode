import type {
  Bounds,
  DiagramData,
  DiagramEdgeData,
  Point,
  PositionedEdge,
} from "../types";
import { segmentHits } from "./edgeGeometry";
import { center, nodeType } from "./nodeGeometry";

type Inheritance = {
  edge: DiagramEdgeData;
  child: Bounds;
  parent: Bounds;
  side: number;
};
const gap = 8;

// Solid ends use the same torso anchor as ordinary use-case associations.
function actorPort(actor: Bounds): Point {
  return { x: center(actor).x, y: actor.y + 32 };
}

// Clip to the complete actor bounds (including the name), not the stick
// figure alone. Approach from above, beside, or below as the line dictates.
function targetPort(parent: Bounds, start: Point): Point {
  const origin = center(parent);
  const dx = start.x - origin.x;
  const dy = start.y - origin.y;
  const scale =
    1 /
    Math.max(
      Math.abs(dx) / (parent.width / 2 + gap),
      Math.abs(dy) / (parent.height / 2 + gap),
    );
  return { x: origin.x + dx * scale, y: origin.y + dy * scale };
}

function orient(
  edge: DiagramEdgeData,
  points: Point[],
  sharedBranch = false,
): PositionedEdge {
  const path = points.filter(
    (point, index) =>
      !index ||
      point.x !== points[index - 1].x ||
      point.y !== points[index - 1].y,
  );
  return {
    edge,
    points: edge.end === "triangle" ? path : path.reverse(),
    sharedBranch,
  };
}

function separate(group: Inheritance[]): PositionedEdge[] {
  return group.map(({ edge, child, parent }) => {
    const start = actorPort(child);
    return orient(edge, [start, targetPort(parent, start)]);
  });
}

function shared(
  group: Inheritance[],
  nodes: readonly Bounds[],
): PositionedEdge[] | undefined {
  if (group.length < 2) return;
  const { parent, side } = group[0];
  const paint = (edge: DiagramEdgeData) =>
    JSON.stringify({
      thick: !!edge.thick,
      style: Object.entries(edge.style ?? {}).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    });
  // Labeled, dashed or differently styled edges must remain independent.
  if (
    group.some(
      ({ edge }) =>
        edge.label ||
        edge.startLabel ||
        edge.endLabel ||
        edge.dashed ||
        edge.style?.dash ||
        paint(edge) !== paint(group[0].edge),
    )
  )
    return;
  const parentFace = center(parent).x + (side * parent.width) / 2;
  const childFace =
    side *
    Math.min(
      ...group.map(({ child }) => side * center(child).x - child.width / 2),
    );
  if ((childFace - parentFace) * side < 40) return;
  const laneX = (parentFace + childFace) / 2;
  const tip = { x: parentFace + side * gap, y: parent.y + 32 };
  const starts = group.map(({ child }) => actorPort(child));
  // One route owns the arrow and the trunk on its side of the junction.
  // The opposite extreme extends the trunk in the other direction; all
  // remaining branches end at their own junction with no extra marker.
  let owner = 0;
  for (let i = 1; i < starts.length; i++) {
    if (Math.abs(starts[i].y - tip.y) > Math.abs(starts[owner].y - tip.y))
      owner = i;
  }
  const opposite = starts[owner].y <= tip.y ? starts.length - 1 : 0;
  const routes = group.map(({ edge }, index) => {
    const start = starts[index];
    const points = [start, { x: laneX, y: start.y }];
    if (
      index === owner ||
      (index === opposite && (start.y - tip.y) * (starts[owner].y - tip.y) < 0)
    ) {
      points.push({ x: laneX, y: tip.y });
    }
    if (index === owner) points.push(tip);
    return orient(edge, points, index !== owner);
  });
  if (
    routes.some((route, index) =>
      nodes.some(
        (box) =>
          box !== parent &&
          box !== group[index].child &&
          route.points
            .slice(1)
            .some((point, i) => segmentHits(route.points[i], point, box, 4)),
      ),
    )
  )
    return;
  return routes;
}

export function actorGeneralizationRoutes(
  edges: readonly DiagramEdgeData[],
  positions: ReadonlyMap<string, Bounds>,
  mode: DiagramData["actorGeneralization"] = "shared",
): Map<DiagramEdgeData, PositionedEdge> {
  const groups = new Map<string, Inheritance[]>();
  for (const edge of edges) {
    const forward = edge.end === "triangle" && !edge.start;
    const reverse = edge.start === "triangle" && !edge.end;
    if (!forward && !reverse) continue;
    const parentId = forward ? edge.to : edge.from;
    const parent = positions.get(parentId);
    const child = positions.get(forward ? edge.from : edge.to);
    if (
      !parent ||
      !child ||
      parent === child ||
      nodeType(parent) !== "actor" ||
      nodeType(child) !== "actor"
    )
      continue;
    const side = Math.sign(center(child).x - center(parent).x);
    if (!side) continue;
    const key = parentId + ":" + side;
    const group = groups.get(key) ?? [];
    group.push({ edge, child, parent, side });
    groups.set(key, group);
  }
  const nodes = [...positions.values()].filter((box) => nodeType(box));
  const result = new Map<DiagramEdgeData, PositionedEdge>();
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        a.child.y - b.child.y ||
        a.edge.from.localeCompare(b.edge.from) ||
        a.edge.to.localeCompare(b.edge.to),
    );
    const routes =
      (mode === "shared" ? shared(group, nodes) : undefined) ?? separate(group);
    for (const route of routes) result.set(route.edge, route);
  }
  return result;
}
