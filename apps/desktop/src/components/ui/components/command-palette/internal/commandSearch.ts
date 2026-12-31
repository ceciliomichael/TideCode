import type { CommandFilter, CommandItem } from "../types";

interface Match {
  score: number;
  positions: number[];
}

function match(text: string, term: string, fuzzy: boolean): Match | undefined {
  const value = text.toLowerCase();
  const index = value.indexOf(term);
  if (index >= 0) {
    let score = 600;
    if (value === term) score = 1000;
    else if (index === 0) score = 850;
    else if (/[^\p{L}\p{N}]/u.test(value[index - 1])) score = 750;
    return {
      score: score - Math.min(index, 100),
      positions: Array.from({ length: term.length }, (_, i) => index + i),
    };
  }
  if (!fuzzy) return;
  const positions: number[] = [];
  let cursor = 0;
  for (const letter of term) {
    const next = value.indexOf(letter, cursor);
    if (next < 0) return;
    positions.push(next);
    cursor = next + letter.length;
  }
  const span = positions.at(-1)! - positions[0] + 1;
  return {
    score: 300 - Math.min(200, span - term.length + positions[0]),
    positions,
  };
}

export interface CommandMatch {
  item: CommandItem;
  highlights: readonly number[];
}

export function searchCommands(
  items: readonly CommandItem[],
  query: string,
  filter: CommandFilter,
): CommandMatch[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (filter === "external" || terms.length === 0) {
    return items.map((item) => ({ item, highlights: [] }));
  }
  const ranked: (CommandMatch & { score: number; order: number })[] = [];
  for (const [order, item] of items.entries()) {
    let score = 0;
    const highlights = new Set<number>();
    const fields = [
      item.label,
      ...(item.keywords ?? []),
      item.group ?? "",
      item.description ?? "",
    ];
    let matched = true;
    for (const term of terms) {
      let best: Match | undefined;
      for (const [index, field] of fields.entries()) {
        const result = match(field, term, filter === "fuzzy");
        if (!result) continue;
        const weight = index === 0 ? 1 : 0.55;
        const adjusted = result.score * weight;
        if (!best || adjusted > best.score) {
          best = {
            score: adjusted,
            positions: index === 0 ? result.positions : [],
          };
        }
      }
      if (!best) {
        matched = false;
        break;
      }
      score += best.score;
      for (const position of best.positions) highlights.add(position);
    }
    if (matched) {
      const full = item.label.toLowerCase() === query.trim().toLowerCase();
      ranked.push({
        item,
        score: score + (full ? 2000 : 0),
        order,
        highlights: [...highlights].sort((a, b) => a - b),
      });
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  return ranked;
}

export function groupCommands(matches: readonly CommandMatch[]) {
  const groups = new Map<string, CommandMatch[]>();
  for (const result of matches) {
    const group = result.item.group ?? "";
    const entries = groups.get(group);
    if (entries) entries.push(result);
    else groups.set(group, [result]);
  }
  return [...groups.entries()].map(([label, entries]) => ({ label, entries }));
}
