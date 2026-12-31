import type { ProjectMentionEntry } from './projectWorkspace'

export const explorerDragType = 'application/x-tidecode-explorer'
type DragTicket = { projectId: string; entries: readonly ProjectMentionEntry[]; nonce: string; nativePaths: readonly string[] }
let ticket: DragTicket | undefined
const maxEntries = 128
const validEntry = (entry: ProjectMentionEntry) => entry.kind === 'file' || entry.kind === 'directory'
const validPath = (path: string) => typeof path === 'string' && path.length <= 4096 && !/[\\:\x00-\x1f]/.test(path) &&
  !path.startsWith('@attachments/') && path.split('/').every(part => !!part && part !== '.' && part !== '..')

/** Only the live renderer-created ticket can bind a workspace reference. Native
 * drags additionally need exact OS file identities, never arbitrary Files. */
export function beginExplorerMentionDrag(projectId: string, entries: readonly ProjectMentionEntry[], transfer: DataTransfer, expectedNativePaths: readonly string[] = []) {
  ticket = undefined
  if (!projectId || !entries.length || entries.length > maxEntries || entries.some(entry => !validEntry(entry) || !validPath(entry.path))) return
  if (new Set(entries.map(entry => entry.path)).size !== entries.length) return
  const nonce = crypto.randomUUID()
  ticket = { projectId, entries: entries.map(entry => ({ ...entry })), nonce, nativePaths: [...expectedNativePaths] }
  transfer.setData(explorerDragType, nonce)
}
export function endExplorerMentionDrag() { ticket = undefined }

function pathKey(path: string) {
  // Windows file paths are case-insensitive; Unix paths are not.
  return /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.replaceAll('\\', '/').toLowerCase() : path
}

export function readExplorerMentionDrag(transfer: DataTransfer, projectId: string | undefined | null, phase: 'over' | 'drop', nativePaths: readonly string[] = []) {
  const current = ticket
  if (!current || current.projectId !== projectId) return null
  if (transfer.types.includes(explorerDragType)) {
    if (phase === 'drop' && transfer.getData(explorerDragType) !== current.nonce) return null
    return current.entries
  }
  if (!current.nativePaths.length || !transfer.types.includes('Files')) return null
  if (phase === 'over') return current.entries
  const expected = current.nativePaths.map(pathKey).sort()
  if (nativePaths.length !== expected.length ||
      nativePaths.map(pathKey).sort().some((path, index) => path !== expected[index])) return null
  return current.entries
}
