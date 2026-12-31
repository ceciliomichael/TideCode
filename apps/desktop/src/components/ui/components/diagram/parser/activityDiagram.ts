import type {
  DiagramData,
  DiagramEdgeData,
  DiagramGroupData,
  DiagramNodeData,
  NodeType,
} from "../types";
import { cleanLabel, syntaxError, type SourceLine } from "./validation";

interface Pending {
  id: string;
  guard?: string;
}

export function parseActivityDiagram(lines: SourceLine[]): DiagramData {
  const nodes: DiagramNodeData[] = [];
  const edges: DiagramEdgeData[] = [];
  const groups: DiagramGroupData[] = [];
  let lane: string | undefined;
  let index = 0;
  let started = false;
  let title: string | undefined;

  function fail(message: string): never {
    return syntaxError(
      lines[Math.min(index, lines.length - 1)]?.number ?? 1,
      message,
    );
  }

  function add(type: NodeType, label = "", explicitId?: string) {
    if (nodes.length >= 100)
      fail("Activity diagram exceeds the 100-node limit.");
    const id = explicitId ?? "$activity-" + (nodes.length + 1);
    if (
      nodes.some((node) => node.id === id) ||
      groups.some((group) => group.id === id)
    )
      fail("Duplicate activity ID: " + id);
    nodes.push({ id, type, label: cleanLabel(label), group: lane });
    return id;
  }

  function connect(incoming: Pending[], target: string) {
    for (const item of incoming) {
      edges.push({
        from: item.id,
        to: target,
        end: "open",
        label: item.guard,
      });
    }
  }

  function guard(value: string) {
    const label = cleanLabel(value).replace(/^\[|\]$/g, "");
    return "[" + label + "]";
  }

  function sequence(incoming: Pending[], stops: RegExp, depth = 0): Pending[] {
    if (depth > 16) fail("Activity blocks may nest at most 16 levels.");
    let tails = incoming;
    while (index < lines.length && !stops.test(lines[index].text)) {
      const { text } = lines[index];
      let match: RegExpExecArray | null;
      if ((match = /^title\s+(.+)$/.exec(text)) && !started) {
        title = cleanLabel(match[1]);
        index++;
        continue;
      }
      if (
        (match = /^\|([^|]+)\|$/.exec(text)) ||
        (match = /^partition\s+"([^"]+)"\s+as\s+([\w-]+)$/.exec(text)) ||
        (match = /^partition\s+(.+)$/.exec(text))
      ) {
        const label = cleanLabel(match[1]);
        if (!label) fail("Partition requires a name.");
        const explicitId = match[2];
        let group = groups.find((item) =>
          explicitId ? item.id === explicitId : item.label === label,
        );
        if (group && group.label !== label)
          fail("Conflicting partition ID: " + explicitId);
        if (!group) {
          const id = explicitId ?? "$lane-" + (groups.length + 1);
          if (nodes.some((node) => node.id === id))
            fail("Duplicate activity ID: " + id);
          group = {
            id,
            label,
            kind: "partition",
          };
          groups.push(group);
        }
        lane = group.id;
        index++;
        continue;
      }
      if (text === "start") {
        if (started) fail("Use one initial start node.");
        started = true;
        tails = [{ id: add("start") }];
        index++;
        continue;
      }
      if (!tails.length) fail("Activity requires a live incoming flow.");
      if (text === "stop" || text === "end") {
        connect(tails, add("end"));
        tails = [];
        index++;
      } else if ((match = /^:(.+);(?:\s+as\s+([\w-]+))?$/.exec(text))) {
        const id = add("action", match[1], match[2]);
        connect(tails, id);
        tails = [{ id }];
        index++;
      } else if ((match = /^object\s+(.+)$/.exec(text))) {
        const id = add("object", match[1]);
        connect(tails, id);
        tails = [{ id }];
        index++;
      } else if ((match = /^note\s*:\s*(.+)$/.exec(text))) {
        const id = add("note", match[1]);
        edges.push({ from: tails[0].id, to: id, dashed: true });
        index++;
      } else if (
        (match =
          /^if\s*\((.+)\)\s*then\s*(?:\(([^()]*)\))?(?:\s+as\s+([\w-]+))?$/.exec(
            text,
          ))
      ) {
        const decision = add("decision", match[1], match[3]);
        const branchLane = lane;
        connect(tails, decision);
        const positive = guard(match[2] || "yes");
        index++;
        const yes = sequence(
          [{ id: decision, guard: positive }],
          /^(?:else(?:\s*\([^()]*\))?|endif)$/,
          depth + 1,
        );
        lane = branchLane;
        let no: Pending[] = [{ id: decision, guard: guard("no") }];
        const otherwise = /^else(?:\s*\(([^()]*)\))?$/.exec(
          lines[index]?.text ?? "",
        );
        if (otherwise) {
          index++;
          no = sequence(
            [{ id: decision, guard: guard(otherwise[1] || "no") }],
            /^endif$/,
            depth + 1,
          );
        }
        if (lines[index]?.text !== "endif") fail("Expected endif.");
        index++;
        lane = branchLane;
        const surviving = [...yes, ...no];
        if (surviving.length > 1) {
          const merge = add("merge");
          connect(surviving, merge);
          tails = [{ id: merge }];
        } else {
          tails = surviving;
        }
      } else if (
        (match = /^while\s*\((.+?)\)\s*(?:is\s*\(([^()]*)\))?$/.exec(text))
      ) {
        const loopLane = lane;
        const entry = add("merge");
        connect(tails, entry);
        const decision = add("decision", match[1]);
        connect([{ id: entry }], decision);
        const positive = guard(match[2] || "yes");
        index++;
        const body = sequence(
          [{ id: decision, guard: positive }],
          /^endwhile(?:\s*\([^()]*\))?$/,
          depth + 1,
        );
        const closing = /^endwhile(?:\s*\(([^()]*)\))?$/.exec(
          lines[index]?.text ?? "",
        );
        if (!closing) fail("Expected endwhile.");
        if (!body.length || body.some((item) => item.id === decision))
          fail("While loop requires a body that reaches its return.");
        connect(body, entry);
        index++;
        lane = loopLane;
        tails = [{ id: decision, guard: guard(closing[1] || "no") }];
      } else if (text === "repeat") {
        const loopLane = lane;
        const entry = add("merge");
        connect(tails, entry);
        index++;
        const body = sequence([{ id: entry }], /^repeat while\s*\(/, depth + 1);
        const closing =
          /^repeat while\s*\((.+?)\)\s*(?:is\s*\(([^()]*)\))?\s*(?:not\s*\(([^()]*)\))?$/.exec(
            lines[index]?.text ?? "",
          );
        if (!closing) fail("Expected repeat while (condition).");
        if (!body.length || body.some((item) => item.id === entry))
          fail("Repeat loop requires a body that reaches its condition.");
        lane = loopLane;
        const decision = add("decision", closing[1]);
        connect(body, decision);
        connect([{ id: decision, guard: guard(closing[2] || "yes") }], entry);
        index++;
        tails = [{ id: decision, guard: guard(closing[3] || "no") }];
      } else if (text === "fork") {
        const fork = add("fork");
        const forkLane = lane;
        connect(tails, fork);
        const branches: Pending[] = [];
        let count = 0;
        do {
          lane = forkLane;
          index++;
          const branch = sequence(
            [{ id: fork }],
            /^(?:fork again|end fork)$/,
            depth + 1,
          );
          if (branch.length !== 1 || branch[0].id === fork) {
            fail(
              "Each parallel branch must contain an activity and reach the join.",
            );
          }
          branches.push(...branch);
          count++;
        } while (lines[index]?.text === "fork again");
        if (lines[index]?.text !== "end fork" || count < 2) {
          fail("Expected at least two branches and end fork.");
        }
        index++;
        lane = forkLane;
        const join = add("join");
        connect(branches, join);
        tails = [{ id: join }];
      } else {
        fail("Unsupported activity statement: " + text);
      }
    }
    return tails;
  }

  const tails = sequence([], /$^/);
  if (!started) fail("Expected start.");
  if (tails.length) fail("Every activity path must end with stop.");
  return { kind: "activity", title, direction: "TB", nodes, edges, groups };
}
