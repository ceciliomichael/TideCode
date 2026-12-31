import type {
  Bounds,
  DiagramData,
  DiagramEdgeData,
  DiagramGroupData,
  DiagramNodeData,
  DiagramTextMetrics,
  Point,
  PositionedEdge,
  PositionedGroup,
  PositionedNode,
} from "../types";
import { segmentHits, straightUseCaseEdge } from "./edgeGeometry";
import { actorGeneralizationRoutes } from "./actorGeneralization";
import {
  adjacentLabelBoxes,
  endpointLabelRun,
  relationshipEndClearance,
  labelSize,
  relationshipRun,
  overlaps,
  placeEdgeLabel,
} from "./edgeLabelLayout";
import {
  connectorCrossings,
  relationshipCost,
  visitPermutations,
  type LayoutLink,
} from "./layoutOptimization";
import { sizeNode } from "./textMetrics";
import {
  actorGap,
  createActorColumns,
  placeActorColumns,
} from "./useCaseActors";

// Arrange a complex leaf boundary as a compact two-dimensional graph.
// Score a bounded set of layouts rather than treating dependencies as a flow.
export function layoutUseCaseBoundary(
  group: DiagramGroupData,
  nodes: PositionedNode[],
  edges: readonly DiagramEdgeData[],
  allNodes: readonly DiagramNodeData[],
  metrics: DiagramTextMetrics,
  actorGeneralization?: DiagramData["actorGeneralization"],
): Block {
  // Canonical seeds and tie breaking make useful layouts independent of
  // declaration order, including actor associations.
  nodes.sort((a, b) => a.node.id.localeCompare(b.node.id));
  const count = nodes.length;
  const indices = new Map(nodes.map((node, index) => [node.node.id, index]));
  const links = edges.flatMap((edge) => {
    const from = indices.get(edge.from);
    const to = indices.get(edge.to);
    return from !== undefined && to !== undefined && from !== to
      ? [
          {
            from,
            to,
            label: edge.label
              ? labelSize(edge.label, metrics, true)
              : undefined,
          },
        ]
      : [];
  });
  const actorNodes = allNodes.filter((node) => node.type === "actor");
  const relatedIds = new Set(
    actorNodes
      .filter((node) =>
        edges.some(
          (edge) =>
            (edge.from === node.id && indices.has(edge.to)) ||
            (edge.to === node.id && indices.has(edge.from)),
        ),
      )
      .map((node) => node.id),
  );
  // Include inherited actors even when they have no direct use-case
  // associations, so candidate scoring sees the final hierarchy geometry.
  const actorIds = new Set(actorNodes.map((node) => node.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges) {
      if (
        (edge.start !== "triangle" && edge.end !== "triangle") ||
        !actorIds.has(edge.from) ||
        !actorIds.has(edge.to)
      )
        continue;
      if (relatedIds.has(edge.from) === relatedIds.has(edge.to)) continue;
      relatedIds.add(edge.from);
      relatedIds.add(edge.to);
      changed = true;
    }
  }
  const actors = actorNodes
    .filter((node) => relatedIds.has(node.id))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((node) => ({ node, ...sizeNode(node, metrics), x: 0, y: 0 }));
  const actorColumns = createActorColumns(actors, edges);
  const actorSide = new Map(
    actors.map(({ node }) => [node.id, node.actorKind === "system" ? 1 : -1]),
  );
  const actorIndices = new Map(
    actors.map((actor, index) => [actor.node.id, count + index]),
  );
  const associations: LayoutLink[] = edges.flatMap((edge) => {
    const from = indices.get(edge.from) ?? actorIndices.get(edge.from);
    const to = indices.get(edge.to) ?? actorIndices.get(edge.to);
    return from !== undefined &&
      to !== undefined &&
      (from >= count || to >= count) &&
      from !== to
      ? [
          {
            from,
            to,
            label: edge.label
              ? labelSize(edge.label, metrics, true)
              : undefined,
          },
        ]
      : [];
  });
  const allLinks = [...links, ...associations].sort(
    (a, b) => a.from - b.from || a.to - b.to,
  );
  const localEdges = edges
    .filter(
      (edge) =>
        (indices.has(edge.from) || actorIndices.has(edge.from)) &&
        (indices.has(edge.to) || actorIndices.has(edge.to)) &&
        edge.from !== edge.to,
    )
    .slice()
    .sort(
      (a, b) =>
        a.from.localeCompare(b.from) ||
        a.to.localeCompare(b.to) ||
        (a.label ?? "").localeCompare(b.label ?? ""),
    );
  const preferences = Array.from({ length: count }, () => 0);
  for (const edge of edges) {
    const from = indices.get(edge.from);
    const to = indices.get(edge.to);
    if (from !== undefined) preferences[from] += actorSide.get(edge.to) ?? 0;
    if (to !== undefined) preferences[to] += actorSide.get(edge.from) ?? 0;
  }
  const width = Math.max(...nodes.map((node) => node.width));
  const height = Math.max(...nodes.map((node) => node.height));
  const gapX = Math.max(
    132,
    ...links.map((link) => (link.label?.width ?? 0) + 24),
  );
  const baseGapY = Math.max(
    80,
    metrics.lineHeight * 3 + 20,
    ...links.map((link) =>
      (link.label?.width ?? 0) > 104 ? link.label!.width + 28 : 0,
    ),
  );
  // Try a roomier grid as well as the compact one. Do not discard a
  // crossing-free arrangement merely because another grid is larger.
  const dependencyRun = Math.max(
    0,
    ...localEdges
      .filter(
        (edge) => edge.label && indices.has(edge.from) && indices.has(edge.to),
      )
      .map((edge) => relationshipRun(edge, metrics, true) + 8),
  );
  const cellWidth = width + gapX;
  const cellHeight = height + baseGapY;
  const padding = 34;
  const header = metrics.lineHeight + 12;

  let bestScore = Infinity;
  let bestPositions: Point[] = [];
  let bestWidth = 0;
  let bestHeight = 0;
  const columns = [
    ...new Set([
      1,
      2,
      3,
      Math.max(2, Math.round(Math.sqrt((count * cellHeight) / cellWidth))),
      Math.ceil(Math.sqrt(count)),
    ]),
  ].filter(
    (value) =>
      value <= count && value <= Math.max(3, Math.ceil(Math.sqrt(count))),
  );
  const degree = nodes.map(
    (_, index) =>
      links.filter((link) => link.from === index || link.to === index).length,
  );
  const byDegree = nodes
    .map((_, index) => index)
    .sort((a, b) => degree[b] - degree[a] || a - b);
  let bestRoutedScore = Infinity;
  const compactOrders = new Map<string, number[][]>();
  for (const { cols, staggerFactor, gapY } of columns
    .flatMap((cols) =>
      (cols > 1 && count <= 8 && count > cols ? [0, 1, -1] : [1]).map(
        (staggerFactor) => ({ cols, staggerFactor }),
      ),
    )
    .flatMap(({ cols, staggerFactor }) => {
      const compactGap =
        cols === 1 || group.group
          ? Math.max(
              baseGapY,
              ...links.map(
                (link) => (link.label?.width ?? 0) + (group.group ? 84 : 28),
              ),
            )
          : baseGapY;
      const gaps = [
        ...new Set([compactGap, Math.max(compactGap, dependencyRun)]),
      ];
      return gaps.map((gapY) => ({ cols, staggerFactor, gapY }));
    })) {
    const cellHeight = height + gapY;
    const rows = Math.ceil(count / cols);
    const stagger =
      cols > 1 && cols < count && rows > 1
        ? Math.min(64, gapX / 2) * staggerFactor
        : 0;
    const contentWidth = cols * cellWidth - gapX + Math.abs(stagger);
    const contentHeight = rows * cellHeight - gapY;
    const boundsWidth = Math.max(
      contentWidth + padding * 2,
      metrics.width(group.label, 600) + padding * 2,
    );
    const boundsHeight = contentHeight + padding * 2 + header;
    const slots = Array.from({ length: count }, (_, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      return {
        x:
          (boundsWidth - contentWidth) / 2 +
          width / 2 +
          col * cellWidth +
          (row % 2) * stagger -
          Math.min(0, stagger),
        y: padding + header + height / 2 + row * cellHeight,
      };
    });
    function score(order: number[]) {
      const positions: Point[] = [];
      order.forEach((node, slot) => {
        positions[node] = slots[slot];
      });
      const boxes = nodes.map((node, index) => ({
        x: positions[index].x - node.width / 2,
        y: positions[index].y - node.height / 2,
        width: node.width,
        height: node.height,
      }));
      let cost =
        (boundsWidth * boundsHeight) / 4000 +
        Math.abs(boundsWidth / boundsHeight - 1.15) * 40 +
        (cols - 1) * 80;
      for (const [index, point] of positions.entries()) {
        cost += preferences[index] * (boundsWidth / 2 - point.x) * 0.12;
      }
      // Evaluate actor paths before choosing positions, using the same
      // column placement as the final diagram (not just side preferences).
      const candidateNodes = nodes.map((node, index) => ({
        ...node,
        ...boxes[index],
      }));
      const candidateActors = actors.map((actor) => ({ ...actor }));
      const targetPositions = new Map(
        candidateNodes.map((node) => [node.node.id, node] as const),
      );
      placeActorColumns(
        actorColumns,
        candidateActors,
        0,
        boundsWidth,
        boundaryGap,
        boundsHeight,
        targetPositions,
        edges,
        actorGeneralization,
      );
      const points = [
        ...positions,
        ...candidateActors.map((actor) => ({
          x: actor.x + actor.width / 2,
          y: actor.y + 32,
        })),
      ];
      const allBoxes = [...boxes, ...candidateActors];
      cost += relationshipCost(points, allBoxes, allLinks);
      // In small boundaries, assess label space as well as the centerlines.
      // Leave the expensive exact ellipse clipping to the final router.
      if (count <= 12 && allLinks.length <= 40) {
        const badges: Bounds[] = [];
        for (const [index, link] of allLinks.entries()) {
          if (!link.label) continue;
          const a = points[link.from],
            b = points[link.to];
          let best: Bounds | undefined;
          let penalty = Infinity;
          for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
            for (const box of adjacentLabelBoxes(a, b, fraction, link.label)) {
              const collisions =
                allBoxes.filter((node) => overlaps(box, node, 8)).length +
                badges.filter((badge) => overlaps(box, badge, 8)).length;
              const crossings = allLinks.filter(
                (other, j) =>
                  j !== index &&
                  segmentHits(points[other.from], points[other.to], box, 4),
              ).length;
              const value =
                collisions * 4000 +
                crossings * 1000 +
                Math.abs(fraction - 0.5) * 20;
              if (value < penalty) {
                penalty = value;
                best = box;
              }
            }
          }
          if (best) {
            badges.push(best);
            cost += penalty;
          }
        }
      }
      return {
        cost,
        positions,
        candidateNodes,
        candidateActors,
        order: [...order],
      };
    }
    // Keep a few geometrically distinct finalists for exact port routing and
    // label placement. A center-line score is only a cheap prefilter.
    const finalists: ReturnType<typeof score>[] = [];
    const retain = (candidate: ReturnType<typeof score>) => {
      if (
        finalists.some((item) =>
          item.positions.every(
            (point, i) =>
              point.x === candidate.positions[i].x &&
              point.y === candidate.positions[i].y,
          ),
        )
      )
        return;
      if (finalists.length >= 6 && candidate.cost >= finalists.at(-1)!.cost)
        return;
      finalists.push(candidate);
      finalists.sort((a, b) => a.cost - b.cost);
      if (finalists.length > 6) finalists.pop();
    };
    const natural = nodes.map((_, index) => index);
    // For large boundaries keep the search bounded; all candidates remain deterministic.
    const budget = Math.max(
      1,
      Math.min(
        count <= 12 ? 240 : count <= 30 ? 80 : 16,
        Math.floor(
          160000 / Math.max(1, allLinks.length * (count + allLinks.length)),
        ),
      ),
    );
    const byActor = [...natural].sort(
      (a, b) =>
        preferences[a] - preferences[b] || degree[b] - degree[a] || a - b,
    );
    const gridKey = cols + ":" + staggerFactor;
    const previousOrders = compactOrders.get(gridKey);
    if (previousOrders) {
      // Expanding the rows preserves the shortlisted topology. Re-score
      // those arrangements instead of repeating the permutation search.
      for (const order of previousOrders) retain(score(order));
    } else if (count <= 6 && allLinks.length <= 18) {
      visitPermutations([...natural], (order) => retain(score(order)));
    } else
      for (const seed of [natural, byDegree, byActor]) {
        const order = [...seed];
        let current = score(order);
        let checked = 0;
        let improved = true;
        while (improved && checked < budget) {
          improved = false;
          for (let i = 0; i < count - 1 && checked < budget; i++) {
            for (let j = i + 1; j < count && checked < budget; j++) {
              [order[i], order[j]] = [order[j], order[i]];
              const next = score(order);
              checked++;
              if (next.cost < current.cost - 0.01) {
                current = next;
                improved = true;
              } else {
                [order[i], order[j]] = [order[j], order[i]];
              }
            }
          }
        }
        retain(current);
      }
    if (!previousOrders) {
      compactOrders.set(
        gridKey,
        finalists.map((candidate) => candidate.order),
      );
    }
    // The full routing/label pass is expensive for dense inputs. Keep the
    // bounded center-line search for those inputs and route only the winner.
    if (count > 16 || localEdges.length > 40) {
      const candidate = finalists[0];
      if (candidate.cost < bestScore) {
        bestScore = candidate.cost;
        bestPositions = candidate.positions;
        bestWidth = boundsWidth;
        bestHeight = boundsHeight;
      }
      continue;
    }
    for (const candidate of finalists) {
      const all = [...candidate.candidateNodes, ...candidate.candidateActors];
      const byId = new Map(all.map((node) => [node.node.id, node]));
      const actorRoutes = actorGeneralizationRoutes(
        localEdges,
        byId,
        actorGeneralization,
      );
      const routed: PositionedEdge[] = [];
      let exact =
        (boundsWidth * boundsHeight) / 4000 +
        (cols - 1) * 80 +
        Math.abs(boundsWidth / boundsHeight - 1.15) * 40;
      for (const edge of localEdges) {
        const source = byId.get(edge.from)!,
          target = byId.get(edge.to)!;
        const obstacles = all.filter(
          (node) => node !== source && node !== target,
        );
        const route =
          actorRoutes.get(edge) ??
          straightUseCaseEdge(edge, source, target, obstacles, routed);
        routed.push(route);
        for (let i = 1; i < route.points.length; i++) {
          const a = route.points[i - 1],
            b = route.points[i];
          exact +=
            obstacles.filter((node) => segmentHits(a, b, node, 2)).length *
            1_000_000;
          exact += Math.hypot(b.x - a.x, b.y - a.y) * 0.18;
        }
      }
      exact += connectorCrossings(routed) * 10_000;
      const labels: Bounds[] = [];
      for (const route of routed) {
        const label = placeEdgeLabel(
          route,
          all,
          routed.filter((other) => other !== route),
          labels,
          metrics,
          true,
          true,
        );
        if (!label) continue;
        const [a, b] = route.points;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length) {
          const projection =
            ((label.x + label.width / 2 - a.x) * (b.x - a.x) +
              (label.y + label.height / 2 - a.y) * (b.y - a.y)) /
            length;
          const startSpace =
            endpointLabelRun(route.edge, false, metrics) +
            relationshipEndClearance;
          const endSpace =
            endpointLabelRun(route.edge, true, metrics) +
            relationshipEndClearance;
          exact +=
            (Math.max(0, startSpace + label.width / 2 - projection) +
              Math.max(0, endSpace + label.width / 2 - (length - projection))) *
            80;
        }
        exact +=
          all.filter((node) => overlaps(node, label, 2)).length * 100_000;
        exact +=
          labels.filter((other) => overlaps(other, label, 4)).length * 100_000;
        exact +=
          routed.filter((other) =>
            other.points
              .slice(1)
              .some((point, index) =>
                segmentHits(other.points[index], point, label, 1),
              ),
          ).length * 100_000;
        labels.push(label);
      }
      if (
        exact < bestRoutedScore ||
        (exact === bestRoutedScore && candidate.cost < bestScore)
      ) {
        bestRoutedScore = exact;
        bestScore = candidate.cost;
        bestPositions = candidate.positions;
        bestWidth = boundsWidth;
        bestHeight = boundsHeight;
      }
    }
  }
  nodes.forEach((node, index) => {
    node.x = bestPositions[index].x - node.width / 2;
    node.y = bestPositions[index].y - node.height / 2;
  });
  return {
    id: group.id,
    width: bestWidth,
    height: bestHeight,
    nodes,
    groups: [{ group, x: 0, y: 0, width: bestWidth, height: bestHeight }],
  };
}

interface Block {
  id: string;
  width: number;
  height: number;
  nodes: PositionedNode[];
  groups: PositionedGroup[];
}

const boundaryGap = 112;

// Keep actors independent of edge direction. Place each column near the
// use cases it serves, then separate overlapping actor bounds.
export function layoutUseCaseColumns(
  blocks: Block[],
  actors: PositionedNode[],
  edges: readonly DiagramEdgeData[],
  metrics: DiagramTextMetrics,
  actorGeneralization?: DiagramData["actorGeneralization"],
): Block {
  const columns = createActorColumns(actors, edges);
  const centerWidth = Math.max(1, ...blocks.map((block) => block.width));
  const actorIds = new Set(actors.map((actor) => actor.node.id));
  const columnGap = Math.max(
    boundaryGap,
    ...edges
      .filter((edge) => actorIds.has(edge.from) || actorIds.has(edge.to))
      .map((edge) => relationshipRun(edge, metrics, true)),
  );
  const centerX = columns.leftWidth + (columns.left.length ? columnGap : 0);
  let y = 0;
  for (const block of blocks) {
    const x = centerX + (centerWidth - block.width) / 2;
    for (const item of [...block.nodes, ...block.groups]) {
      item.x += x;
      item.y += y;
    }

    y += block.height + actorGap;
  }
  const contentHeight = Math.max(1, y - actorGap);
  const nodes = blocks.flatMap((block) => block.nodes);
  const groups = blocks.flatMap((block) => block.groups);
  const positions = new Map<string, PositionedNode | PositionedGroup>([
    ...nodes.map((node) => [node.node.id, node] as const),
    ...groups.map((group) => [group.group.id, group] as const),
  ]);
  const rightX = centerX + centerWidth + (columns.right.length ? columnGap : 0);
  placeActorColumns(
    columns,
    actors,
    centerX,
    centerX + centerWidth,
    columnGap,
    contentHeight,
    positions,
    edges,
    actorGeneralization,
  );
  nodes.push(...actors);
  const minY = Math.min(0, ...nodes.map((node) => node.y));
  const height =
    Math.max(contentHeight, ...nodes.map((node) => node.y + node.height)) -
    minY;
  if (minY < 0) for (const item of [...nodes, ...groups]) item.y -= minY;
  return {
    id: "$root",
    nodes,
    groups,
    width: rightX + columns.rightWidth,
    height,
  };
}

// Titles occupy real space in the boundary header, not a connector mask.
// Prefer the centered position, then search the available header width.
export function placeUseCaseHeadings(
  groups: PositionedGroup[],
  edges: readonly PositionedEdge[],
  metrics: DiagramTextMetrics,
): Bounds[] {
  return groups.map((group) => {
    const width = metrics.width(group.group.label, 600) + 16;
    const height = metrics.lineHeight + 10;
    const center = group.width / 2;
    const limit = Math.max(0, (group.width - width) / 2 - 8);
    let best = center;
    let bestScore = Infinity;
    const candidates = [center];
    for (let offset = 8; offset < limit; offset += 8) {
      candidates.push(center - offset, center + offset);
    }
    candidates.push(center - limit, center + limit);
    for (const x of candidates) {
      const box = { x: group.x + x - width / 2, y: group.y + 5, width, height };
      const crossings = edges.filter((edge) =>
        segmentHits(edge.points[0], edge.points.at(-1)!, box, 4),
      ).length;
      const score = crossings * 10000 + Math.abs(x - center);
      if (score < bestScore) {
        best = x;
        bestScore = score;
      }
      if (!crossings && x === center) break;
    }
    group.labelX = best;
    return { x: group.x + best - width / 2, y: group.y + 5, width, height };
  });
}
