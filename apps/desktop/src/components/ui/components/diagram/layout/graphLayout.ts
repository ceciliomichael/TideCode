import type {
  Bounds,
  DiagramData,
  DiagramGroupData,
  DiagramLayout,
  DiagramTextMetrics,
  Direction,
  PositionedGroup,
  PositionedNode,
  PositionedEdge,
} from "../types";
import { sizeNode, groupTextLines, groupHeaderHeight } from "./textMetrics";
import { layoutActivityLanes } from "./activityLayout";
import { routeEdge } from "./edgeRouting";
import { layoutDataFlowNodes } from "./dataFlowLayout";
import {
  labelSize,
  relationshipRun,
  placeEdgeLabel,
  placeMultiplicity,
} from "./edgeLabelLayout";
import { smoothForwardEdge, straightUseCaseEdge } from "./edgeGeometry";
import { actorGeneralizationRoutes } from "./actorGeneralization";
import {
  layoutUseCaseBoundary,
  layoutUseCaseColumns,
  placeUseCaseHeadings,
} from "./useCaseLayout";
import { normalizeUseCaseEdge } from "../parser/useCase";
import { optimizeLayers } from "./layoutOptimization";
import {
  usesPlainRelationshipLabels,
  activityDecisionText,
} from "../utilities/umlNotation";

interface Block {
  id: string;
  width: number;
  height: number;
  nodes: PositionedNode[];
  groups: PositionedGroup[];
}
const spacing = 112;
const crossGap = 76;
function shift(block: Block, x: number, y: number) {
  for (const item of [...block.nodes, ...block.groups]) {
    item.x += x;
    item.y += y;
  }
}
export function layoutGraph(
  data: DiagramData,
  metrics: DiagramTextMetrics,
): DiagramLayout {
  const nodeMap = new Map(data.nodes.map((node) => [node.id, node]));
  const groupMap = new Map(
    (data.groups ?? []).map((group) => [group.id, group]),
  );
  const direction = data.direction ?? (data.kind === "dfd" ? "LR" : "TB");
  function immediate(id: string, parent?: string): string | undefined {
    if (data.kind === "activity") return id;
    if (id === parent) return undefined;
    let current = id;
    let group = nodeMap.get(id)?.group ?? groupMap.get(id)?.group;
    while (group !== parent) {
      if (!group) return undefined;
      current = group;
      group = groupMap.get(current)?.group;
    }
    return current;
  }
  function build(
    group?: DiagramGroupData,
    inherited: Direction = direction,
  ): Block {
    const useCase = data.kind === "usecase";
    const nestedColumns =
      useCase &&
      group &&
      !data.nodes.some(
        (node) => node.group === group.id && node.type !== "actor",
      ) &&
      [...groupMap.values()].filter((child) => child.group === group.id)
        .length > 1;
    const dir =
      group?.direction ??
      (nestedColumns ? "LR" : useCase && group ? "TB" : inherited);
    const blocks: Block[] = data.nodes
      .filter(
        (node) =>
          (data.kind === "activity" || node.group === group?.id) &&
          !(data.kind === "usecase" && node.type === "actor"),
      )
      .map((node) => {
        const size = sizeNode(node, metrics);
        if (
          data.kind === "activity" &&
          (node.type === "fork" || node.type === "join")
        ) {
          size.width = 144;
        }
        if (
          (node.type === "fork" || node.type === "join") &&
          (dir === "LR" || dir === "RL")
        )
          [size.width, size.height] = [size.height, size.width];
        return {
          id: node.id,
          ...size,
          nodes: [{ node, ...size, x: 0, y: 0 }],
          groups: [],
        };
      });
    for (const child of groupMap.values())
      if (data.kind !== "activity" && child.group === group?.id)
        blocks.push(build(child, dir));
    if (data.kind === "usecase" && !group) {
      const actors = data.nodes
        .filter((node) => node.type === "actor")
        .map((node) => ({
          node,
          ...sizeNode(node, metrics),
          x: 0,
          y: 0,
        }));
      return layoutUseCaseColumns(
        blocks,
        actors,
        data.edges,
        metrics,
        data.actorGeneralization,
      );
    }
    const ids = new Set(blocks.map((block) => block.id));
    const adjacent = new Map(
      blocks.map((block) => [block.id, new Set<string>()]),
    );
    for (const edge of data.edges) {
      const from = immediate(edge.from, group?.id),
        to = immediate(edge.to, group?.id);
      if (from && to && from !== to && ids.has(from) && ids.has(to))
        adjacent.get(from)!.add(to);
    }
    if (
      useCase &&
      group &&
      blocks.every((block) => block.nodes.length === 1 && !block.groups.length)
    ) {
      if (blocks.length > 1) {
        return layoutUseCaseBoundary(
          group,
          blocks.flatMap((block) => block.nodes),
          data.edges,
          data.nodes,
          metrics,
          data.actorGeneralization,
        );
      }
    }
    // Remove DFS back-edges from ranking only; every original edge is rendered.
    const active = new Set<string>(),
      visited = new Set<string>(),
      order: string[] = [];
    const forward = new Map(blocks.map((block) => [block.id, [] as string[]]));
    function visit(id: string) {
      if (visited.has(id)) return;
      active.add(id);
      for (const to of adjacent.get(id) ?? []) {
        if (active.has(to)) continue;
        forward.get(id)!.push(to);
        visit(to);
      }
      active.delete(id);
      visited.add(id);
      order.push(id);
    }
    for (const block of blocks) visit(block.id);
    const rank = new Map(blocks.map((block) => [block.id, 0]));
    for (const id of order.reverse()) {
      for (const to of forward.get(id) ?? [])
        rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1));
    }
    // Small boundaries can stay compact and vertical. Complex leaf boundaries
    // use the dedicated two-dimensional layout above.
    if (useCase && group) {
      const branches = [...adjacent.values()].some(
        (targets) => targets.size > 1,
      );
      if (nestedColumns || !group.group || !branches) {
        blocks.forEach((block, index) => rank.set(block.id, index));
      }
    }
    const layers: Block[][] = [];
    for (const block of blocks)
      (layers[rank.get(block.id)!] ??= []).push(block);
    // Barycentric ordering keeps sibling branches close to their predecessors.
    for (let i = 1; i < layers.length; i++) {
      const previous = layers[i - 1];
      const score = (block: Block) => {
        const parents = previous
          .map((candidate, index) =>
            forward.get(candidate.id)?.includes(block.id) ? index : -1,
          )
          .filter((index) => index >= 0);
        return parents.length
          ? parents.reduce((a, b) => a + b, 0) / parents.length
          : blocks.indexOf(block);
      };
      layers[i].sort((a, b) => score(a) - score(b));
    }
    if (!useCase) optimizeLayers(layers, adjacent);
    const horizontal = dir === "LR" || dir === "RL";
    const localEdges = data.edges.filter((edge) => {
      const from = immediate(edge.from, group?.id),
        to = immediate(edge.to, group?.id);
      return (
        (edge.label || edge.startLabel || edge.endLabel) &&
        from &&
        to &&
        from !== to &&
        ids.has(from) &&
        ids.has(to)
      );
    });
    const plainLabel = (edge: (typeof localEdges)[number]) =>
      usesPlainRelationshipLabels(data.kind) &&
      !(data.kind === "activity" && activityDecisionText(edge.label));
    const baseLayerGap =
      data.kind === "dfd"
        ? 128
        : data.kind === "activity"
          ? 76
          : data.kind === "usecase" && group
            ? 64
            : spacing;
    const rankGaps = layers.slice(1).map((_, index) =>
      Math.max(
        baseLayerGap,
        ...localEdges
          .filter((edge) => {
            const from = rank.get(immediate(edge.from, group?.id)!)!;
            const to = rank.get(immediate(edge.to, group?.id)!)!;
            return Math.min(from, to) <= index && Math.max(from, to) > index;
          })
          .map((edge) =>
            relationshipRun(edge, metrics, plainLabel(edge), horizontal),
          ),
      ),
    );
    const main = (block: Block) => (horizontal ? block.width : block.height);
    const cross = (block: Block) => (horizontal ? block.height : block.width);
    // Reserve enough room for decision branches to enter the next row at
    // the target centers without a corrective bend near the arrowhead.
    const layerGaps = layers.map((layer) => {
      let gap = crossGap;
      const layerIds = new Set(layer.map((block) => block.id));
      for (const edge of localEdges) {
        if (
          layerIds.has(immediate(edge.from, group?.id)!) &&
          layerIds.has(immediate(edge.to, group?.id)!)
        ) {
          gap = Math.max(
            gap,
            relationshipRun(edge, metrics, plainLabel(edge), !horizontal),
          );
        } else if (
          edge.label &&
          (layerIds.has(immediate(edge.from, group?.id)!) ||
            layerIds.has(immediate(edge.to, group?.id)!))
        ) {
          const size = labelSize(edge.label, metrics, plainLabel(edge));
          gap = Math.max(
            gap,
            (plainLabel(edge) || horizontal ? size.height : size.width) + 28,
          );
        }
      }
      if (data.kind !== "activity" || horizontal) return gap;
      for (const decision of blocks) {
        if (decision.nodes[0].node.type !== "decision") continue;
        const targets = layer.filter((target) =>
          forward.get(decision.id)?.includes(target.id),
        );
        if (targets.length !== 2) continue;
        gap = Math.max(
          gap,
          decision.width + 64 - Math.min(...targets.map(cross)),
        );
      }
      return gap;
    });
    const extents = layers.map(
      (layer, index) =>
        layer.reduce((sum, block) => sum + cross(block), 0) +
        Math.max(0, layer.length - 1) * layerGaps[index],
    );
    const maxCross = Math.max(0, ...extents);
    const maxMain =
      layers.reduce((sum, layer) => sum + Math.max(0, ...layer.map(main)), 0) +
      rankGaps.reduce((sum, gap) => sum + gap, 0);
    const contentWidth = horizontal ? maxMain : maxCross,
      contentHeight = horizontal ? maxCross : maxMain;
    const padding = group ? 34 : 0;
    const header = group ? groupHeaderHeight(group, metrics) : 0;
    const width = Math.max(
      contentWidth + padding * 2,
      group
        ? Math.max(
            ...groupTextLines(group, metrics).map((line) =>
              metrics.width(line, 600),
            ),
          ) +
            padding * 2
        : 0,
      group ? 110 : 1,
    );
    const height = Math.max(
      contentHeight + padding * 2 + header,
      group ? 72 : 1,
    );
    let mainOffset = 0;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const mainSize = Math.max(0, ...layer.map(main));
      let crossOffset = (maxCross - extents[i]) / 2;
      for (const block of layer) {
        let m = mainOffset + (mainSize - main(block)) / 2;
        if (dir === "BT" || dir === "RL") m = maxMain - m - main(block);
        const x = (horizontal ? m : crossOffset) + (width - contentWidth) / 2;
        const y =
          (horizontal ? (nestedColumns ? 0 : crossOffset) : m) +
          padding +
          header;
        shift(block, x, y);
        crossOffset += cross(block) + layerGaps[i];
      }
      mainOffset += mainSize + (rankGaps[i] ?? 0);
    }
    const nodes = blocks.flatMap((block) => block.nodes);
    const groups = blocks.flatMap((block) => block.groups);
    if (group) groups.unshift({ group, x: 0, y: 0, width, height });
    return { id: group?.id ?? "$root", width, height, nodes, groups };
  }
  const dataFlowBlock =
    data.kind === "dfd" && (direction === "LR" || direction === "RL")
      ? layoutDataFlowNodes(data, metrics, direction)
      : undefined;
  const initial = dataFlowBlock ?? build();
  const block =
    data.kind === "activity" && data.groups?.length
      ? layoutActivityLanes(
          initial.nodes,
          data.groups,
          initial.height,
          metrics,
          data.edges,
        )
      : initial;
  const positions = new Map<string, Bounds>();
  for (const node of block.nodes) positions.set(node.node.id, node);
  for (const group of block.groups) positions.set(group.group.id, group);
  const actorRoutes =
    data.kind === "usecase"
      ? actorGeneralizationRoutes(
          data.edges,
          positions,
          data.actorGeneralization,
        )
      : undefined;
  const labels: Bounds[] = [];
  const edges: PositionedEdge[] = [];
  let headers = block.groups.map((group) => ({
    x:
      data.kind === "usecase"
        ? group.x +
          (group.width - metrics.width(group.group.label, 600)) / 2 -
          8
        : group.x,
    y: group.y + (data.kind === "usecase" ? 5 : 0),
    width:
      data.kind === "usecase"
        ? metrics.width(group.group.label, 600) + 16
        : group.width,
    height: group.headerHeight ?? groupHeaderHeight(group.group, metrics),
  }));
  const edgeOrder = data.edges.map((edge, index) => ({ edge, index }));
  // Secure the direct connection and both endpoint label corridors before
  // other relationships claim the same attachment points.
  if (data.kind === "class") {
    const priority = (edge: (typeof edgeOrder)[number]["edge"]) =>
      Number(!!edge.startLabel) + Number(!!edge.endLabel);
    edgeOrder.sort(
      (a, b) => priority(b.edge) - priority(a.edge) || a.index - b.index,
    );
  }
  if (data.kind === "usecase")
    edgeOrder.sort(
      (a, b) =>
        a.edge.from.localeCompare(b.edge.from) ||
        a.edge.to.localeCompare(b.edge.to) ||
        (a.edge.label ?? "").localeCompare(b.edge.label ?? "") ||
        a.index - b.index,
    );
  if (data.kind === "dfd") {
    const isStoreFlow = (edge: (typeof edgeOrder)[number]["edge"]) =>
      nodeMap.get(edge.from)?.type === "dfd-store" ||
      nodeMap.get(edge.to)?.type === "dfd-store";
    // Reserve paired store ports before routing longer, unpaired flows.
    const paired = (edge: (typeof edgeOrder)[number]["edge"]) =>
      isStoreFlow(edge) &&
      data.edges.some(
        (other) => other.from === edge.to && other.to === edge.from,
      );
    edgeOrder.sort(
      (a, b) =>
        Number(isStoreFlow(a.edge)) - Number(isStoreFlow(b.edge)) ||
        Number(paired(b.edge)) - Number(paired(a.edge)) ||
        a.index - b.index,
    );
  }
  const originalOrder = new Map<PositionedEdge, number>();
  for (const { index, edge: originalEdge } of edgeOrder) {
    const edge =
      data.kind === "usecase"
        ? normalizeUseCaseEdge(
            originalEdge,
            nodeMap.get(originalEdge.from),
            nodeMap.get(originalEdge.to),
          )
        : data.kind === "activity" && activityDecisionText(originalEdge.label)
          ? { ...originalEdge, label: activityDecisionText(originalEdge.label) }
          : originalEdge;
    const source = positions.get(edge.from)!,
      target = positions.get(edge.to)!;
    const contained = (node: Bounds, b: Bounds) =>
      node.x >= b.x &&
      node.y >= b.y &&
      node.x + node.width <= b.x + b.width &&
      node.y + node.height <= b.y + b.height;
    const obstacles: Bounds[] = block.nodes.filter(
      (node) =>
        node !== source &&
        node !== target &&
        !contained(node, source) &&
        !contained(node, target),
    );
    for (const [i, header] of headers.entries()) {
      const group = block.groups[i];
      if (group === source || group === target) continue;
      if (
        data.kind === "deployment" &&
        !contained(source, group) &&
        !contained(target, group) &&
        !contained(group, source) &&
        !contained(group, target)
      ) {
        obstacles.push(group);
      } else if (!contained(group, source) && !contained(group, target))
        obstacles.push(header);
    }
    const parent =
      nodeMap.get(edge.from)?.group ?? groupMap.get(edge.from)?.group;
    const targetParent =
      nodeMap.get(edge.to)?.group ?? groupMap.get(edge.to)?.group;
    const localDirection =
      parent && parent === targetParent
        ? (groupMap.get(parent)?.direction ??
          (data.kind === "usecase" ? "TB" : direction))
        : direction;
    let result: PositionedEdge;
    if (data.kind === "usecase") {
      result =
        actorRoutes?.get(originalEdge) ??
        straightUseCaseEdge(edge, source, target, obstacles, edges);
    } else {
      result =
        dataFlowBlock?.routes.get(originalEdge) ??
        routeEdge(
          edge,
          source,
          target,
          obstacles,
          localDirection,
          dataFlowBlock
            ? [
                ...dataFlowBlock.routes.values(),
                ...edges.filter((r) => !dataFlowBlock.routes.has(r.edge)),
              ]
            : edges,
          index,
          metrics,
          usesPlainRelationshipLabels(data.kind) &&
            !(data.kind === "activity" && activityDecisionText(edge.label)),
          data.kind === "dfd" ? data.edges : undefined,
        );
      if (data.kind === "flowchart" || !data.kind) {
        result = smoothForwardEdge(
          result,
          source,
          target,
          obstacles,
          localDirection,
          edges,
        );
      }
    }
    edges.push(result);
    originalOrder.set(result, index);
  }
  if (data.kind === "usecase") {
    headers = placeUseCaseHeadings(block.groups, edges, metrics);
  }
  const labelOrder =
    data.kind === "usecase"
      ? [...edges].sort((a, b) => {
          const length = (edge: PositionedEdge) =>
            Math.hypot(
              edge.points.at(-1)!.x - edge.points[0].x,
              edge.points.at(-1)!.y - edge.points[0].y,
            );
          return length(a) - length(b);
        })
      : edges;
  for (const edge of edges) {
    edge.startLabel = placeMultiplicity(
      edge,
      false,
      [...block.nodes, ...headers],
      edges,
      labels,
      metrics,
      usesPlainRelationshipLabels(data.kind),
    );
    if (edge.startLabel) labels.push(edge.startLabel);
    edge.endLabel = placeMultiplicity(
      edge,
      true,
      [...block.nodes, ...headers],
      edges,
      labels,
      metrics,
      usesPlainRelationshipLabels(data.kind),
    );
    if (edge.endLabel) labels.push(edge.endLabel);
  }
  for (const edge of labelOrder) {
    edge.label = placeEdgeLabel(
      edge,
      [...block.nodes, ...headers],
      edges.filter((other) => other !== edge),
      labels,
      metrics,
      data.kind === "usecase",
      usesPlainRelationshipLabels(data.kind) &&
        !(data.kind === "activity" && activityDecisionText(edge.edge.label)),
      data.kind === "dfd",
    );
    if (edge.label) labels.push(edge.label);
  }
  if (data.kind === "usecase" || data.kind === "class" || data.kind === "dfd")
    edges.sort((a, b) => originalOrder.get(a)! - originalOrder.get(b)!);
  const bounds = [
    ...block.nodes,
    ...block.groups,
    ...labels.map((label) => {
      const radians = ((label.angle ?? 0) * Math.PI) / 180;
      const width =
        Math.abs(Math.cos(radians)) * label.width +
        Math.abs(Math.sin(radians)) * label.height;
      const height =
        Math.abs(Math.sin(radians)) * label.width +
        Math.abs(Math.cos(radians)) * label.height;
      return {
        x: label.x + (label.width - width) / 2,
        y: label.y + (label.height - height) / 2,
        width,
        height,
      };
    }),
    ...edges.flatMap((edge) =>
      [...edge.points, ...(edge.curve ?? [])].map((p) => ({
        ...p,
        width: 0,
        height: 0,
      })),
    ),
  ];
  const minX = Math.min(0, ...bounds.map((b) => b.x)) - 24,
    minY = Math.min(0, ...bounds.map((b) => b.y)) - 24;
  const maxX = Math.max(block.width, ...bounds.map((b) => b.x + b.width)) + 24,
    maxY = Math.max(block.height, ...bounds.map((b) => b.y + b.height)) + 24;
  shift(block, -minX, -minY);
  for (const edge of edges) {
    for (const point of [...edge.points, ...(edge.curve ?? [])]) {
      point.x -= minX;
      point.y -= minY;
    }
    for (const label of [edge.label, edge.startLabel, edge.endLabel])
      if (label) {
        label.x -= minX;
        label.y -= minY;
      }
  }
  return {
    nodes: block.nodes,
    groups: block.groups,
    edges,
    width: maxX - minX,
    height: maxY - minY,
  };
}
