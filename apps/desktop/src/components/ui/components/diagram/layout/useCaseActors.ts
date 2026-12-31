import type {
  Bounds,
  DiagramData,
  DiagramEdgeData,
  PositionedNode,
} from "../types";

export const actorGap = 48;
const hierarchyGap = 80;

interface ActorLane {
  ids: string[];
  width: number;
}

interface ActorColumns {
  left: ActorLane[];
  right: ActorLane[];
  leftWidth: number;
  rightWidth: number;
}

// Generalization points from a specialized actor toward its parent, whether
// authored with --|> or the equivalent reversed <|-- spelling.
function parentLinks(
  actors: PositionedNode[],
  edges: readonly DiagramEdgeData[],
) {
  const byId = new Map(actors.map((actor) => [actor.node.id, actor]));
  const parents = new Map(
    actors.map((actor) => [actor.node.id, new Set<string>()]),
  );
  for (const edge of edges) {
    const child =
      edge.end === "triangle"
        ? edge.from
        : edge.start === "triangle"
          ? edge.to
          : undefined;
    const parent =
      edge.end === "triangle"
        ? edge.to
        : edge.start === "triangle"
          ? edge.from
          : undefined;
    if (!child || !parent || child === parent) continue;
    const a = byId.get(child);
    const b = byId.get(parent);
    if (
      !a ||
      !b ||
      (a.node.actorKind === "system") !== (b.node.actorKind === "system")
    )
      continue;
    parents.get(child)!.add(parent);
  }
  return parents;
}

export function createActorColumns(
  actors: PositionedNode[],
  edges: readonly DiagramEdgeData[],
): ActorColumns {
  const parents = parentLinks(actors, edges);
  const ranks = new Map(actors.map((actor) => [actor.node.id, 0]));
  const incoming = new Map(actors.map((actor) => [actor.node.id, 0]));
  for (const targets of parents.values()) {
    for (const parent of targets)
      incoming.set(parent, incoming.get(parent)! + 1);
  }
  // Process children first. The longest inheritance chain determines the
  // parent's lane. Cyclic invalid hierarchies remain finite and renderable.
  const queue = [...incoming]
    .filter(([, count]) => count === 0)
    .map(([id]) => id);
  for (let index = 0; index < queue.length; index++) {
    const child = queue[index];
    for (const parent of parents.get(child)!) {
      ranks.set(parent, Math.max(ranks.get(parent)!, ranks.get(child)! + 1));
      const count = incoming.get(parent)! - 1;
      incoming.set(parent, count);
      if (count === 0) queue.push(parent);
    }
  }
  for (const [id, count] of incoming) {
    if (count > 0) ranks.set(id, 0);
  }
  function lanes(system: boolean) {
    const groups = new Map<number, ActorLane>();
    for (const actor of actors) {
      if ((actor.node.actorKind === "system") !== system) continue;
      const rank = ranks.get(actor.node.id)!;
      let lane = groups.get(rank);
      if (!lane) {
        lane = { ids: [], width: 0 };
        groups.set(rank, lane);
      }
      lane.ids.push(actor.node.id);
      lane.width = Math.max(lane.width, actor.width);
    }
    return [...groups].sort(([a], [b]) => a - b).map(([, lane]) => lane);
  }
  const left = lanes(false);
  const right = lanes(true);
  const extent = (columns: ActorLane[]) =>
    columns.reduce((sum, lane) => sum + lane.width, 0) +
    Math.max(0, columns.length - 1) * hierarchyGap;
  return { left, right, leftWidth: extent(left), rightWidth: extent(right) };
}

// Use the same coordinates for candidate scoring and final placement. Each
// side starts at the system boundary and grows outward by inheritance rank.
export function placeActorColumns(
  columns: ActorColumns,
  actors: PositionedNode[],
  boundaryLeft: number,
  boundaryRight: number,
  boundaryGap: number,
  contentHeight: number,
  targets: ReadonlyMap<string, Bounds>,
  edges: readonly DiagramEdgeData[],
  actorGeneralization: DiagramData["actorGeneralization"] = "shared",
) {
  const byId = new Map(actors.map((actor) => [actor.node.id, actor]));
  const positions = new Map(targets);
  const parents = parentLinks(actors, edges);
  for (const [side, lanes] of [
    [-1, columns.left],
    [1, columns.right],
  ] as const) {
    let x = side < 0 ? boundaryLeft - boundaryGap : boundaryRight + boundaryGap;
    for (const lane of lanes) {
      const column = lane.ids.map((id) => byId.get(id)!);
      const desired = column.map((actor) => {
        const connected = edges.flatMap((edge) => {
          const id =
            edge.from === actor.node.id
              ? edge.to
              : edge.to === actor.node.id
                ? edge.from
                : undefined;
          const target = id ? positions.get(id) : undefined;
          if (!target) return [];
          // Actor relationships use the torso, not the text-inclusive center.
          return [target.y + (byId.has(id!) ? 32 : target.height / 2)];
        });
        const center = connected.length
          ? connected.reduce((sum, value) => sum + value, 0) / connected.length
          : contentHeight / 2;
        return { actor, y: center - 32 };
      });
      desired.sort(
        (a, b) => a.y - b.y || a.actor.node.id.localeCompare(b.actor.node.id),
      );
      let bottom = -actorGap;
      const left = side < 0 ? x - lane.width : x;
      for (const { actor, y } of desired) {
        actor.x = left + (lane.width - actor.width) / 2;
        actor.y = Math.max(y, bottom + actorGap);
        bottom = actor.y + actor.height;
      }
      // For separate targets, a downward diagonal must leave the child's
      // label before reaching its top. Expand only the hierarchy corridor
      // when the existing distance is insufficient.
      let clearance = 0;
      if (actorGeneralization === "separate" && lane !== lanes[0]) {
        for (const parent of column) {
          for (const child of actors) {
            if (
              !positions.has(child.node.id) ||
              !parents.get(child.node.id)?.has(parent.node.id)
            )
              continue;
            const rise = parent.y + parent.height / 2 - (child.y + 32);
            if (rise <= 0) continue;
            const distance = Math.abs(
              parent.x + parent.width / 2 - child.x - child.width / 2,
            );
            const labelHalfWidth = Math.max(17, (child.width - 20) / 2) + 4;
            clearance = Math.max(
              clearance,
              (labelHalfWidth * rise) / 26 - distance,
            );
          }
        }
      }
      for (const actor of column) {
        actor.x += side * clearance;
        positions.set(actor.node.id, actor);
      }
      x += side * (lane.width + hierarchyGap + clearance);
    }
  }
}
