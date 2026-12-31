import { fileURLToPath } from 'node:url'
import path from 'node:path'

const maximumItems = 128
const maximumBytes = 2 * 1024 * 1024
const filesFormat = 'text/uri-list'
export const explorerClipboardFormat = 'web application/x.tidecode-explorer-selection'

type ExplorerClipboardItem = {
  readonly types: readonly string[]
  getType(type: typeof filesFormat | typeof explorerClipboardFormat): Promise<unknown>
}

/** Electron 45's main-process text/uri-list is the platform-native file list,
 * decoded via Chromium's ReadFilenames (CF_HDROP on Windows). Do not read
 * arbitrary clipboard text or infer paths from other clipboard formats. */
export function parseWindowsFileUris(text: string) {
  if (text.length > maximumBytes) return []
  const uris = text.split(/\r?\n/).filter(line => line.length && !line.startsWith('#'))
  if (!uris.length || uris.length > maximumItems) return []
  const paths: string[] = []
  for (const uri of uris) {
    try {
      const url = new URL(uri)
      if (url.protocol !== 'file:' || url.search || url.hash) return []
      const filename = fileURLToPath(url, { windows: true })
      if (filename.length > 4096 || !path.win32.isAbsolute(filename) || filename.includes('\0') || /^[\\/]{2}[?.][\\/]/.test(filename) ||
          !(/^[a-z]:[\\/]/i.test(filename) || /^\\\\[^\\]/.test(filename))) return []
      paths.push(filename)
    } catch { return [] }
  }
  return paths
}

export async function ownsExplorerClipboard(items: readonly ExplorerClipboardItem[], token: string | undefined) {
  if (!token) return false
  try {
    const item = items.find(entry => entry.types.includes(explorerClipboardFormat))
    if (!item) return false
    const blob = await item.getType(explorerClipboardFormat)
    return blob instanceof Blob && blob.size === Buffer.byteLength(token) && await blob.text() === token
  } catch { return false }
}

export async function readWindowsClipboardFiles(items: readonly ExplorerClipboardItem[]) {
  const item = items.find(entry => entry.types.includes(filesFormat))
  if (!item) return []
  const blob = await item.getType(filesFormat)
  if (!(blob instanceof Blob) || blob.size > maximumBytes) return []
  return parseWindowsFileUris(await blob.text())
}
