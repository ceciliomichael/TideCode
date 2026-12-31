import type { ProjectDocument } from './projectWorkspace'

// Count UTF-16 source bytes, not the size of any file's on-disk encoding.
export const recentDocumentBytes = 4 * 1024 * 1024
export const documentKey = (projectId: string, relative: string) => projectId + ':' + relative
export const sourceBytes = (text: string) => text.length * 2

interface RecentDocument {
  key: string
  document: ProjectDocument
}

export function retainDocument(entries: RecentDocument[], key: string, document?: ProjectDocument) {
  const remaining = entries.filter(entry => entry.key !== key)
  if (!document || document.largePreview || sourceBytes(document.text) > recentDocumentBytes) return remaining
  const next = [{ key, document }, ...remaining]
  let used = 0
  return next.filter(entry => {
    used += sourceBytes(entry.document.text)
    return used <= recentDocumentBytes
  })
}
