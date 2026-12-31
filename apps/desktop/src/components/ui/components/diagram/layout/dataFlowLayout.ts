import type {
  DiagramData,
  DiagramTextMetrics,
  Direction,
  PositionedNode,
} from "../types";
import { relationshipRun } from "./edgeLabelLayout";
import { sizeNode } from "./textMetrics";
import { channelPortWidth, planDataFlowChannel } from "./dataFlowChannels";

/** Numbered processes form a single horizontal row; flows do not imply ranks. */
export function layoutDataFlowNodes(
  data: DiagramData,
  metrics: DiagramTextMetrics,
  direction: Direction,
) {
  const nodes = data.nodes.map((node) => ({
    node,
    ...sizeNode(node, metrics),
    x: 0,
    y: 0,
  }));
  const processes = nodes.filter((n) => n.node.type === "dfd-process");
  const externals = nodes.filter((n) => n.node.type === "dfd-external");
  const stores = nodes.filter((n) => n.node.type === "dfd-store");
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  processes.sort(
    (a, b) =>
      (a.node.number ?? "").localeCompare(b.node.number ?? "", undefined, {
        numeric: true,
      }) || a.node.id.localeCompare(b.node.id),
  );
  const left: PositionedNode[] = [];
  const right: PositionedNode[] = [];
  const above: { node: PositionedNode; peers: PositionedNode[] }[] = [];
  for (const external of externals) {
    const flows = data.edges.filter(
      (e) => e.from === external.node.id || e.to === external.node.id,
    );
    const peers = [
      ...new Set(
        flows.map(
          (e) => byId.get(e.from === external.node.id ? e.to : e.from)!,
        ),
      ),
    ];
    const inputs = flows.filter((e) => e.from === external.node.id).length;
    const outputs = flows.length - inputs;
    const inputSide =
      inputs > outputs ||
      (inputs === outputs && flows[0]?.to !== external.node.id);
    // Preserve the simple context/linear layout. Multi-process entities
    // belong above the row, rather than routing across every process.
    if (peers.length === 1 && peers[0] === processes[0] && inputSide) {
      left.push(external);
    } else if (
      peers.length === 1 &&
      peers[0] === processes.at(-1) &&
      !inputSide
    ) {
      right.push(external);
    } else {
      above.push({ node: external, peers });
    }
  }
  // When entities need an upper row, keep every external entity there so
  // the upper and lower channels have unobstructed vertical approaches.
  const channelLayout = above.length > 0 && processes.length > 1;
  if (channelLayout) {
    for (const node of [...left, ...right]) {
      const peers = processes.filter((p) =>
        data.edges.some(
          (e) =>
            (e.from === node.node.id && e.to === p.node.id) ||
            (e.to === node.node.id && e.from === p.node.id),
        ),
      );
      above.push({ node, peers });
    }
    left.length = 0;
    right.length = 0;
    for (const n of [...processes, ...externals]) {
      const counts = { external: 0, store: 0 };
      for (const e of data.edges) {
        const peer = byId.get(
          e.from === n.node.id ? e.to : e.to === n.node.id ? e.from : "",
        );
        if (peer?.node.type === "dfd-store") counts.store++;
        else if (
          peer?.node.type === "dfd-external" ||
          (n.node.type === "dfd-external" && peer?.node.type === "dfd-process")
        )
          counts.external++;
      }
      n.width = Math.max(
        n.width,
        channelPortWidth(Math.max(counts.external, counts.store)),
      );
    }
  }
  const occupied = [left, ...processes.map((p) => [p]), right].filter(
    (column) => column.length,
  );
  const columnOf = new Map(
    occupied.flatMap((column, index) =>
      column.map((n) => [n.node.id, index] as const),
    ),
  );
  // Give parallel flows sufficient usable face height and label clearance.
  for (const n of [...processes, ...externals]) {
    const peers = new Map<string, number>();
    for (const edge of data.edges) {
      const peer =
        edge.from === n.node.id
          ? edge.to
          : edge.to === n.node.id
            ? edge.from
            : undefined;
      if (!peer || byId.get(peer)?.node.type === "dfd-store") continue;
      peers.set(peer, (peers.get(peer) ?? 0) + 1);
    }
    const lanes = Math.max(1, ...peers.values());
    if (lanes > 1) n.height = Math.max(n.height, 28 + (lanes - 1) * 24);
  }
  const columnHeight = (column: PositionedNode[]) =>
    column.reduce((sum, n) => sum + n.height, 0) +
    Math.max(0, column.length - 1) * 84;
  const mainHeight = Math.max(1, ...occupied.map(columnHeight));
  const upperIds = new Set(above.map(({ node }) => node.node.id));
  const upperFlows = data.edges.filter(
    (e) => upperIds.has(e.from) || upperIds.has(e.to),
  );
  const upperHeight = Math.max(0, ...above.map(({ node }) => node.height));
  const upperGap = above.length
    ? Math.max(
        148,
        ...upperFlows.map((e) => relationshipRun(e, metrics, true)),
      ) +
      24 *
        Math.max(
          0,
          ...above.map(
            ({ node }) =>
              upperFlows.filter(
                (e) => e.from === node.node.id || e.to === node.node.id,
              ).length - 1,
          ),
        )
    : 0;
  const mainY = upperHeight + upperGap;
  let x = 0;
  for (const [index, column] of occupied.entries()) {
    const width = Math.max(...column.map((n) => n.width));
    let y = mainY + (mainHeight - columnHeight(column)) / 2;
    for (const n of column) {
      n.x = x + (width - n.width) / 2;
      n.y = y;
      y += n.height + 84;
    }
    const gap = Math.max(
      128,
      ...data.edges
        .filter((e) => {
          const from = columnOf.get(e.from),
            to = columnOf.get(e.to);
          return (
            from !== undefined &&
            to !== undefined &&
            Math.min(from, to) <= index &&
            Math.max(from, to) > index
          );
        })
        .map((e) => relationshipRun(e, metrics, true)),
      ...upperFlows
        .filter(
          (e) => columnOf.get(e.from) === index || columnOf.get(e.to) === index,
        )
        .map((e) => relationshipRun(e, metrics, true)),
    );
    x += width + (index < occupied.length - 1 ? gap : 0);
  }
  // Order upper entities by the center of their connected processes.
  // Separate overlapping labels/nodes without changing the process order.
  const upper = above
    .map(({ node, peers }) => ({
      node,
      center: peers.length
        ? peers.reduce((sum, p) => sum + p.x + p.width / 2, 0) / peers.length
        : x / 2,
    }))
    .sort(
      (a, b) =>
        a.center - b.center || a.node.node.id.localeCompare(b.node.node.id),
    );
  let upperRight = -Infinity;
  for (const { node, center } of upper) {
    node.x = Math.max(center - node.width / 2, upperRight + 96);
    node.y = (upperHeight - node.height) / 2;
    upperRight = node.x + node.width;
  }
  const upperChannel = channelLayout
    ? planDataFlowChannel(
        data.edges,
        above.map(({ node }) => node),
        processes,
        metrics,
      )
    : undefined;
  const extraUpper = Math.max(0, (upperChannel?.height ?? 0) - upperGap);
  for (const process of processes) process.y += extraUpper;
  const storeGap = Math.max(
    148,
    ...data.edges
      .filter(
        (e) =>
          byId.get(e.from)?.node.type === "dfd-store" ||
          byId.get(e.to)?.node.type === "dfd-store",
      )
      .map((e) => relationshipRun(e, metrics, true)),
  );
  const preferred = stores
    .map((n) => {
      const related = data.edges.flatMap((e) =>
        e.from === n.node.id
          ? [byId.get(e.to)!]
          : e.to === n.node.id
            ? [byId.get(e.from)!]
            : [],
      );
      const counts = new Map<PositionedNode, number>();
      for (const process of related)
        counts.set(process, (counts.get(process) ?? 0) + 1);
      const anchor = [...counts].sort(
        (a, b) => b[1] - a[1] || a[0].x - b[0].x,
      )[0]?.[0];
      // Preserve natural store width and align with its most-connected process.
      const center = anchor ? anchor.x + anchor.width / 2 : x / 2;
      return { n, center };
    })
    .sort(
      (a, b) => a.center - b.center || a.n.node.id.localeCompare(b.n.node.id),
    );
  const rows: { right: number; height: number; nodes: PositionedNode[] }[] = [];
  for (const { n, center } of preferred) {
    n.x = center - n.width / 2;
    if (channelLayout && rows.length) n.x = Math.max(n.x, rows[0].right + 96);
    let row = rows.findIndex((r) => n.x >= r.right + 96);
    if (row < 0) {
      row = rows.length;
      rows.push({ right: -Infinity, height: 0, nodes: [] });
    }
    rows[row].right = n.x + n.width;
    rows[row].height = Math.max(rows[row].height, n.height);
    rows[row].nodes.push(n);
  }
  const lowerChannel = channelLayout
    ? planDataFlowChannel(data.edges, processes, stores, metrics)
    : undefined;
  let storeY =
    mainY +
    mainHeight +
    extraUpper +
    Math.max(storeGap, lowerChannel?.height ?? 0);
  for (const row of rows) {
    for (const node of row.nodes) node.y = storeY;
    storeY += row.height + storeGap;
  }
  const routes = [
    ...(upperChannel?.routes() ?? []),
    ...(lowerChannel?.routes() ?? []),
  ];
  const minX = Math.min(0, ...nodes.map((n) => n.x));
  const width = Math.max(1, ...nodes.map((n) => n.x + n.width)) - minX;
  for (const n of nodes) {
    n.x -= minX;
    if (direction === "RL") n.x = width - n.x - n.width;
  }
  for (const route of routes) {
    for (const point of route.points) {
      point.x -= minX;
      if (direction === "RL") point.x = width - point.x;
    }
  }
  return {
    routes: new Map(routes.map((route) => [route.edge, route])),
    id: "$root",
    width,
    height: Math.max(1, ...nodes.map((n) => n.y + n.height)),
    nodes,
    groups: [],
  };
}
