import { readProjectDocument, ProjectDocumentConflict } from './projectDocuments'
import { maxPreviewBytes, WorkspaceAccessError, workspaceErrorMessage } from './projectFilesystem'
import type { ProjectReplaceOutcome, ProjectSearchMatch } from '../../src/shared/projectWorkspace'
import { defaultFindOptions, replacementText, type TextMatch } from '../../src/components/ui/components/find-replace/searchText'

import type { RegexScanMatch } from './projectRegexWorker'

// Guard large substitutions before constructing them (for example many copies of the file prefix).
function assertExpansionBound(text: string, match: TextMatch, replacement: string) {
  let bound = replacement.length
  for (const token of replacement.matchAll(/\$(\$|&|\x60|'|<[^>]*>|\d{1,2})/g)) {
    const key = token[1]
    if (key === '&') bound += match.text.length
    else if (key === String.fromCharCode(96)) bound += match.start
    else if (key === "'") bound += text.length - match.end
    else if (key.startsWith('<')) bound += match.groups?.[key.slice(1, -1)]?.length ?? 0
    else if (/^\d/.test(key)) bound += match.captures[Number(key) - 1]?.length ??
      match.captures[Number(key[0]) - 1]?.length ?? 0
    if (bound > maxPreviewBytes) throw new WorkspaceAccessError('Replacement would exceed the 2 MiB file limit.')
  }
}

export async function replaceProjectMatches(
  root: string,
  matches: readonly ProjectSearchMatch[],
  versions: ReadonlyMap<string, string>,
  regexDetails: ReadonlyMap<ProjectSearchMatch, RegexScanMatch> | undefined,
  replacement: string,
  preserveCase: boolean,
  save: (path: string, version: string, text: string) => Promise<unknown>,
): Promise<ProjectReplaceOutcome> {
  const byFile = new Map<string, ProjectSearchMatch[]>()
  for (const match of matches) {
    let group = byFile.get(match.path)
    if (!group) byFile.set(match.path, group = [])
    group.push(match)
  }
  const outcome: ProjectReplaceOutcome = { changed: [], replaced: 0, skipped: [] }
  for (const [path, group] of byFile) {
    try {
      const file = await readProjectDocument(root, path)
      if (file.readOnlyReason) throw new WorkspaceAccessError(file.readOnlyReason)
      if (file.version !== versions.get(path)) throw new ProjectDocumentConflict('The file changed after the search.')
      const ranges: TextMatch[] = []
      let offset = 0
      let line = 1
      for (const match of group) {
        while (line < match.line) {
          const next = file.text.indexOf('\n', offset)
          if (next < 0) throw new ProjectDocumentConflict('The match moved after the search.')
          offset = next + 1
          line++
        }
        const start = offset + match.column - 1
        const end = start + match.length
        const value = file.text.slice(start, end)
        if (!value.startsWith(match.match) || value.length !== match.length ||
            (ranges.length && start < ranges[ranges.length - 1].end)) {
          throw new ProjectDocumentConflict('The match changed after the search.')
        }
        const detail = regexDetails?.get(match)
        // Search scans the same LF-normalized text as the editor and save path.
        const capture = (range?: [number, number]) => range
          ? file.text.slice(range[0], range[1]) : undefined
        ranges.push({ start, end, text: value, captures: detail?.captures.map(capture) ?? [],
          groups: detail?.groups && Object.assign(Object.create(null), Object.fromEntries(Object.entries(detail.groups).map(([key, range]) => [key, capture(range)]))) })
      }
      const parts: string[] = []
      let cursor = 0
      let length = file.text.length
      const options = { ...defaultFindOptions, preserveCase, regex: Boolean(regexDetails) }
      for (const range of ranges) {
        if (options.regex) assertExpansionBound(file.text, range, replacement)
        const next = replacementText(file.text, range, replacement, options)
        length += next.length - (range.end - range.start)
        if (length > maxPreviewBytes) throw new WorkspaceAccessError('Replacement would exceed the 2 MiB file limit.')
        parts.push(file.text.slice(cursor, range.start), next)
        cursor = range.end
      }
      parts.push(file.text.slice(cursor))
      const next = parts.join('')
      if (next === file.text) continue
      await save(path, file.version, next)
      outcome.changed.push(path)
      outcome.replaced += ranges.length
    } catch (error) {
      outcome.skipped.push({ path, reason: workspaceErrorMessage(error, 'Could not safely save this file.') })
    }
  }
  return outcome
}