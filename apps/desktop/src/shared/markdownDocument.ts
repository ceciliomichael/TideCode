const mappingField = /^(?<key>"(?:[^"\\]|\\.)+"|'(?:[^']|'')+'|[\p{L}\p{N}_][^:\r\n]*):(?<value>(?:[\t ]+.*)?)$/u

export interface MarkdownDocument {
  body: string
  metadata?: string
}

/** Recognize conventional file-leading YAML mapping front matter without
 * interpreting YAML tags or aliases. A plain thematic break, a Setext
 * heading, or an unfinished metadata block remains ordinary Markdown. */
export function splitMarkdownDocument(text: string): MarkdownDocument {
  const opening = /^(?:\uFEFF)?---[ \t]*(?:\r\n|\n|\r)/.exec(text)
  if (!opening) return { body: text }
  const start = opening[0].length
  // Only unindented markers terminate front matter. In particular, indented
  // "---" in block scalar content is not a delimiter.
  const closing = /(?:^|\r\n|\n|\r)(?:---|\.\.\.)[ \t]*(?=\r\n|\n|\r|$)/.exec(text.slice(start))
  if (!closing) return { body: text }
  const metadata = text.slice(start, start + closing.index)
  // Distinguish metadata from actual paragraphs/Setext headings between rules.
  // A first meaningful mapping key is conventional Markdown front matter.
  // Comment-only/empty blocks are ambiguous and remain ordinary Markdown.
  const firstField = metadata.split(/\r\n|\n|\r/).find(line => line.trim() && !/^\s*#/.test(line))
  if (!firstField || !mappingField.test(firstField)) {
    return { body: text }
  }
  const end = start + closing.index + closing[0].length
  const boundary = /^(?:\r\n|\n|\r)/.exec(text.slice(end))
  return { metadata, body: text.slice(end + (boundary?.[0].length ?? 0)) }
}

export interface MarkdownMetadataRow { key: string; value: string }

/** Readable display of top-level fields, never a YAML interpreter. Nested
 * values, multiline scalars, arrays, comments and unfamiliar YAML syntax
 * remain literal text rather than being evaluated or silently discarded. */
export function markdownMetadataRows(metadata: string): MarkdownMetadataRow[] {
  const fields: MarkdownMetadataRow[] = []
  let current: MarkdownMetadataRow | undefined
  for (const line of metadata.split(/\r\n|\n|\r/)) {
    const field = mappingField.exec(line)?.groups
    if (field) {
      current = { key: field.key.trim(), value: field.value.replace(/^[ \t]+/, '') }
      fields.push(current)
    } else {
      if (!current) {
        current = { key: '', value: line }
        fields.push(current)
      } else {
        current.value += (current.value ? '\n' : '') + line
      }
    }
  }
  return fields
}
