export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  preserveCase: boolean;
}

export interface TextMatch {
  start: number;
  end: number;
  text: string;
  captures: readonly (string | undefined)[];
  groups?: Record<string, string | undefined>;
}

export interface SearchResult {
  matches: TextMatch[];
  error: string | null;
}

export const defaultFindOptions: FindOptions = {
  matchCase: false,
  wholeWord: false,
  regex: false,
  preserveCase: false,
};

export function searchText(
  text: string,
  query: string,
  options: FindOptions,
): SearchResult {
  if (!query) return { matches: [], error: null };
  const escaped = query.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&");
  const source = options.regex ? query : escaped;
  const pattern = options.wholeWord
    ? "(?<![\\p{L}\\p{M}\\p{N}_])(?:" + source + ")(?![\\p{L}\\p{M}\\p{N}_])"
    : source;
  try {
    const expression = new RegExp(pattern, options.matchCase ? "gu" : "giu");
    const matches = Array.from(text.matchAll(expression), (match) => ({
      start: match.index,
      end: match.index + match[0].length,
      text: match[0],
      captures: match.slice(1),
      groups: match.groups,
    }));
    return { matches, error: null };
  } catch {
    return { matches: [], error: "Invalid regular expression" };
  }
}

function preserveCase(value: string, original: string) {
  if (!original || original.toUpperCase() === original.toLowerCase())
    return value;
  if (original === original.toUpperCase()) return value.toUpperCase();
  if (original === original.toLowerCase()) return value.toLowerCase();
  const first = Array.from(original)[0]!;
  if (
    first === first.toUpperCase() &&
    original.slice(first.length) === original.slice(first.length).toLowerCase()
  ) {
    const lower = value.toLowerCase();
    const initial = Array.from(lower)[0] ?? "";
    return initial.toUpperCase() + lower.slice(initial.length);
  }
  return value;
}

export function replacementText(
  text: string,
  match: TextMatch,
  replacement: string,
  options: FindOptions,
) {
  let value = replacement;
  if (options.regex) {
    value = replacement.replace(
      /\$(\$|&|`|'|<[^>]*>|\d{1,2})/g,
      (token, key: string) => {
        if (key === "$") return "$";
        if (key === "&") return match.text;
        if (key === "`") return text.slice(0, match.start);
        if (key === "'") return text.slice(match.end);
        if (key.startsWith("<")) {
          return match.groups ? (match.groups[key.slice(1, -1)] ?? "") : token;
        }
        const index = Number(key);
        if (index > 0 && index <= match.captures.length)
          return match.captures[index - 1] ?? "";
        const first = Number(key[0]);
        if (key.length === 2 && first > 0 && first <= match.captures.length) {
          return (match.captures[first - 1] ?? "") + key[1];
        }
        return token;
      },
    );
  }
  return options.preserveCase ? preserveCase(value, match.text) : value;
}

export function replaceMatches(
  text: string,
  matches: readonly TextMatch[],
  replacement: string,
  options: FindOptions,
) {
  const parts: string[] = [];
  let offset = 0;
  for (const match of matches) {
    parts.push(
      text.slice(offset, match.start),
      replacementText(text, match, replacement, options),
    );
    offset = match.end;
  }
  parts.push(text.slice(offset));
  return parts.join("");
}
