/** Original source coordinates, including the final empty editor line. */
export interface SourceLine {
  text: string;
  ending: string;
  offset: number;
}

export function sourceLines(source: string): SourceLine[] {
  if (!source.length) return [];
  const lines: SourceLine[] = [];
  let offset = 0;
  for (const match of source.matchAll(/\r\n|\r|\n/g)) {
    const end = match.index;
    lines.push({ text: source.slice(offset, end), ending: match[0], offset });
    offset = end + match[0].length;
  }
  lines.push({ text: source.slice(offset), ending: "", offset });
  return lines;
}

function indentation(text: string, start: number): number {
  let index = start;
  while (text[index] === " " || text[index] === "\t") index++;
  return index;
}

/** Read only the explicit container prefix, never the paragraph body. */
export function quotePrefix(text: string, limit = Infinity) {
  let end = indentation(text, 0);
  let depth = 0;
  while (depth < limit && text[end] === ">") {
    depth++;
    end = indentation(text, end + 1);
  }
  return { depth, end };
}

export function blankLines(
  lines: SourceLine[],
  first: number,
  last: number,
  quoteDepth: number,
  occupied?: ReadonlySet<number>,
): number {
  let count = 0;
  for (
    let line = Math.max(1, first);
    line <= Math.min(last, lines.length);
    line++
  ) {
    if (occupied?.has(line)) continue;
    const text = lines[line - 1].text;
    const prefix = quotePrefix(text, quoteDepth);
    if (prefix.depth === quoteDepth && prefix.end === text.length) count++;
  }
  return count;
}
