import type { MarkdownNode } from "./headings";

function endOffset(node: MarkdownNode) { return node.position?.end.offset ?? -1; }
function startOffset(node: MarkdownNode) { return node.position?.start.offset ?? -1; }
function plain(value: string): MarkdownNode { return { type: "text", value }; }

/** Only provisional syntax at the stream boundary changes. The same remark
 * tree still resolves references, nested lists and headings document-wide. */
export function streamingMarkdown(content: string) {
  const lastLineStart = Math.max(content.lastIndexOf("\n"), content.lastIndexOf("\r")) + 1;
  const lastLine = content.slice(lastLineStart);
  let previousEnd = lastLineStart - 1;
  if (content[previousEnd] === "\n" && content[previousEnd - 1] === "\r") previousEnd--;
  const previousStart = previousEnd > 0 ? Math.max(content.lastIndexOf("\n", previousEnd - 1), content.lastIndexOf("\r", previousEnd - 1)) + 1 : 0;
  const previousLine = previousEnd >= 0 ? content.slice(previousStart, previousEnd) : "";
  const pendingLine = !!lastLine;
  const trailing = content.trimEnd().length;
  const delimiterDraft = pendingLine && previousLine.includes("|") && /^\s*[|:\-]+[|:\- \t]*$/.test(lastLine);

  function reachesTail(node: MarkdownNode) {
    return endOffset(node) >= trailing && endOffset(node) >= lastLineStart;
  }

  function markOpenFence(node: MarkdownNode) {
    // Preserve indented code semantics; only fenced blocks have an explicit end.
    const start = startOffset(node), end = endOffset(node);
    if (start < 0 || end < trailing) return;
    const firstLf = content.indexOf("\n", start), firstCr = content.indexOf("\r", start);
    const firstBreak = Math.min(firstLf < 0 ? end : firstLf, firstCr < 0 ? end : firstCr, end);
    const lastBreak = Math.max(content.lastIndexOf("\n", end - 1), content.lastIndexOf("\r", end - 1));
    const opening = /^[ \t>]*(`{3,}|~{3,}|\${2,})/.exec(content.slice(start, firstBreak))?.[1];
    const closing = /^[ \t>]*(`{3,}|~{3,}|\${2,})[ \t]*$/.exec(content.slice(Math.max(start, lastBreak + 1), end))?.[1];
    const endedOnNewline = /[\r\n]/.test(content.slice(end));
    // A closing line at EOF might still receive more text. Do not switch from
    // the lightweight live preview until the delimiter line is confirmed.
    const closed = opening && closing && lastBreak >= firstBreak && firstBreak < end && closing[0] === opening[0] && closing.length >= opening.length && endedOnNewline;
    if (!closed) node.data = {
      ...node.data,
      hProperties: { ...(node.data?.hProperties as object | undefined), "data-md-streaming": "true" },
    };
  }

  function visit(parent: MarkdownNode) {
    for (let index = 0; index < (parent.children?.length ?? 0); index++) {
      const node = parent.children![index];
      if (endOffset(node) < trailing) continue;
      if (node.type === "code" || node.type === "math") { markOpenFence(node); continue; }
      // A one-character '-' on a new line parses as an H2 until the next
      // character makes it a bullet. Confirm its line before styling Setext.
      if (pendingLine && reachesTail(node) && node.type === "heading" && /^\s*[-=]+[ \t]*$/.test(lastLine) && startOffset(node) < lastLineStart) {
        node.type = "paragraph";
        node.depth = undefined;
      } else if (pendingLine && reachesTail(node) && node.type === "heading" && !node.children?.length) {
        // A '#' or '##' alone otherwise creates an empty, oversized heading.
        parent.children!.splice(index--, 1);
        continue;
      } else if (pendingLine && reachesTail(node) && node.type === "thematicBreak") {
        parent.children!.splice(index--, 1);
        continue;
      } else if (delimiterDraft && reachesTail(node) && node.type === "table") {
        // GFM can recognize a delimiter row before the final column has been
        // typed. Preserve the header as readable text until that row is final.
        const header = content.slice(startOffset(node), lastLineStart).trimEnd();
        parent.children![index] = { type: "paragraph", children: [plain(header)] };
        continue;
      }
      // GFM may already have made the raw destination a separate autolink.
      // Inspect the containing paragraph's actual source, then replace only
      // that final draft span (never a real inline-code or completed link).
      if (pendingLine && reachesTail(node) && (node.type === "paragraph" || node.type === "heading")) {
        const raw = content.slice(Math.max(startOffset(node), lastLineStart), endOffset(node));
        const draft = /(?<![\\])!?\[([^\]\n]*)\]\((?:[^)\\\n]|\\.)*$/.exec(raw);
        if (draft && node.children) {
          const offset = Math.max(startOffset(node), lastLineStart) + draft.index;
          const index = node.children.findIndex(child => endOffset(child) > offset);
          const first = node.children[index];
          if (first?.type === "text" && first.value !== undefined) {
            const prefix = content.slice(startOffset(first), offset);
            if (first.value.startsWith(prefix)) {
              node.children = [...node.children.slice(0, index), plain(prefix + draft[1])];
            }
          }
        }
      }
      if (pendingLine && reachesTail(node) && node.type === "text" && node.value !== undefined) {
        let value = node.value;
        if (delimiterDraft && value.endsWith(lastLine)) value = value.slice(0, -lastLine.length).replace(/\r?\n$|\r$/, "");
        node.value = value;
      }
      visit(node);
    }
  }
  return () => (tree: MarkdownNode) => visit(tree);
}
