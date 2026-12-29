// Offsets are UTF-16 selection offsets, the same unit as a native textarea.
import type { ProjectMentionEntry } from './projectWorkspace'
export interface FileMention extends ProjectMentionEntry { start: number; end: number; label: string }
export interface ComposerDraft { text: string; mentions: FileMention[] }
export const blankComposer: ComposerDraft = { text: '', mentions: [] }

/** Keep any follow-up text already typed while a stopped prompt was pending. */
export function prependRecoveredDraft(original: ComposerDraft, current: ComposerDraft): ComposerDraft {
  if (!current.text) return original
  const prefix = original.text + '\n\n'
  return { text: prefix + current.text, mentions: [...original.mentions, ...current.mentions.map(item => ({
    ...item, start: item.start + prefix.length, end: item.end + prefix.length,
  }))] }
}

export function mentionTrigger(draft: ComposerDraft, caret: number) {
  const from = Math.max(0, caret - 257)
  const offset = draft.text.slice(from, caret).lastIndexOf('@')
  if (offset < 0) return null
  const start = from + offset
  if (start && !/\s/u.test(draft.text[start - 1])) return null
  const query = draft.text.slice(start + 1, caret)
  if (/[\r\n]/.test(query) || query.length > 256 || draft.mentions.some(item => start >= item.start && start < item.end)) return null
  return { start, query }
}

export function spliceDraft(draft: ComposerDraft, start: number, end: number, replacement: string): ComposerDraft {
  const shift = replacement.length - (end - start)
  const mentions = draft.mentions.flatMap(item => item.end <= start ? [item] :
    item.start >= end ? [{ ...item, start: item.start + shift, end: item.end + shift }] : [])
  return { text: draft.text.slice(0, start) + replacement + draft.text.slice(end), mentions }
}

// Use the browser's post-edit caret so inserting identical text beside a bound
// mention never transfers its identity to the newly typed occurrence.
export function nativeDraftEdit(draft: ComposerDraft, text: string, caret: number): ComposerDraft {
  if (!draft.mentions.length || draft.text === text) return { text, mentions: draft.mentions }
  let oldEnd = draft.text.length, newEnd = text.length
  while (newEnd > caret && oldEnd > 0 && draft.text[oldEnd - 1] === text[newEnd - 1]) { oldEnd--; newEnd-- }
  let start = 0
  while (start < oldEnd && start < newEnd && draft.text[start] === text[start]) start++
  return spliceDraft(draft, start, oldEnd, text.slice(start, newEnd))
}

// Chat attachment aliases already carry the reference marker. Workspace paths
// remain relative and receive the traditional marker on serialization.
export function isAttachmentPath(path: string) { return path.startsWith('@attachments/') }
function pathReference(path: string) { return isAttachmentPath(path) ? path : '@' + path }

export function chooseMention(draft: ComposerDraft, start: number, caret: number, path: string, kind: ProjectMentionEntry['kind'] = 'file') {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const collision = draft.mentions.some(item => item.path !== path && item.path.slice(item.path.lastIndexOf('/') + 1) === name)
  const label = collision ? pathReference(path) : '@' + name
  let end = caret
  while (end < draft.text.length && !/\s/.test(draft.text[end])) end++
  const trailing = draft.text[end] === ' ' ? '' : ' '
  const next = spliceDraft(draft, start, end, label + trailing)
  next.mentions = [...next.mentions, { start, end: start + label.length, path, label, kind }].sort((a, b) => a.start - b.start)
  let nextCaret = start + label.length + 1
  if (collision) {
    // Show both paths immediately, not just a numeric suffix or two identical
    // badges. Rebuild in one pass, retaining their exact UTF-16 ranges.
    let cursor = 0, length = 0
    const segments: string[] = []
    next.mentions = next.mentions.map(item => {
      const prefix = next.text.slice(cursor, item.start)
      const full = item.label === '@' + name ? pathReference(item.path) : item.label
      segments.push(prefix, full)
      length += prefix.length
      const updated = { ...item, start: length, end: length + full.length, label: full }
      length = updated.end
      if (item.end <= start) nextCaret += full.length - item.label.length
      cursor = item.end
      return updated
    })
    next.text = segments.join('') + next.text.slice(cursor)
  }
  return { draft: next, caret: nextCaret }
}

// Insert bound references without consuming adjacent draft text. Preserve
// existing bound mentions, keeping all ranges in native UTF-16 offsets.
export function insertBoundMentions(draft: ComposerDraft, position: number, entries: readonly ProjectMentionEntry[]) {
  let next = draft, caret = Math.max(0, Math.min(draft.text.length, position))
  for (const { path, kind } of entries) {
    const bound = next.mentions.find(item => caret > item.start && caret < item.end)
    if (bound) caret = bound.end
    const leading = caret > 0 && !/\s/u.test(next.text[caret - 1]) ? ' ' : ''
    const trailing = next.text[caret] === ' ' ? '' : ' '
    const start = caret + leading.length
    const inserted = spliceDraft(next, caret, caret, leading + '@' + trailing)
    const selected = chooseMention(inserted, start, start + 1, path, kind)
    next = selected.draft
    caret = selected.caret
  }
  return { draft: next, caret }
}

export function insertAttachmentMentions(draft: ComposerDraft, position: number, paths: readonly string[]) {
  return insertBoundMentions(draft, position, paths.filter(isAttachmentPath).map(path => ({ path, kind: 'file' })))
}

// Path references are plain visible message text, not automatic content reads.
export function messageWithFilePaths(draft: ComposerDraft) {
  let cursor = 0, result = ''
  for (const item of draft.mentions) {
    if (draft.text.slice(item.start, item.end) !== item.label) continue
    result += draft.text.slice(cursor, item.start) + pathReference(item.path)
    cursor = item.end
  }
  return result + draft.text.slice(cursor)
}
