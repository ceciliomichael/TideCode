import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { link, mkdir, open, rename, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { ProjectDocument } from '../../src/shared/projectWorkspace'
import { decodeProjectText, hideActiveSaveStage, inspectProjectTarget, maxPreviewBytes, normalizeProjectLineEndings, parseProjectReference,
  readProjectBytes, sameEntry, WorkspaceAccessError } from './projectFilesystem'

const bom = Buffer.from([0xef, 0xbb, 0xbf])
const missing = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export class ProjectDocumentConflict extends WorkspaceAccessError {}

function recoveryName(name: string) {
  // Deterministic per basename, so a new app process can recognize an interrupted save.
  return '.tidecode-save-' + digest(process.platform === 'win32' ? name.toLowerCase() : name).slice(0, 24)
}

export function projectDocumentVersion({ bytes, info }: Awaited<ReturnType<typeof readProjectBytes>>) {
  return digest(JSON.stringify([info.dev, info.ino, info.birthtimeMs, info.mtimeMs, info.ctimeMs, info.size, digest(bytes)]))
}

function describeDocument({ bytes, info }: Awaited<ReturnType<typeof readProjectBytes>>) {
  const content = decodeProjectText(bytes)
  const plain = normalizeProjectLineEndings(content)
  // Match Monaco's preference: CRLF when more than half of the line
  // endings contain CR, otherwise LF. This also accepts legacy CR files.
  let crlf = false
  if (content.includes('\r')) {
    let crCount = 0
    let lineCount = 0
    for (let i = content.indexOf('\r'); i >= 0; i = content.indexOf('\r', i + 1)) crCount++
    for (let i = plain.indexOf('\n'); i >= 0; i = plain.indexOf('\n', i + 1)) lineCount++
    crlf = crCount > lineCount / 2
  }
  const version = projectDocumentVersion({ bytes, info })
  let readOnlyReason: string | undefined
  if (!info.ino || info.nlink !== 1) readOnlyReason = 'Linked files can only be previewed.'
  else if (!(info.mode & 0o200)) readOnlyReason = 'This file is read-only.'
  return {
    document: { text: plain, version, readOnlyReason } satisfies ProjectDocument,
    crlf, hasBom: bytes.subarray(0, bom.length).equals(bom),
  }
}

async function verifyNoRecovery(root: string, parent: string[], name: string) {
  const location = [...parent, recoveryName(name)]
  try {
    await inspectProjectTarget(root, location)
    throw new ProjectDocumentConflict(`An interrupted save needs attention. Recovery files are in ${location.join('/')}.`)
  } catch (error) {
    if (!missing(error)) throw error
  }
}

// Expanded limit is exclusive to explicitly requested read-only editor previews.
const maxEditorPreviewBytes = 16 * 1024 * 1024

export async function readProjectDocument(root: string, relative: unknown, editorPreview = false): Promise<ProjectDocument> {
  const parts = parseProjectReference(relative)
  const name = parts.at(-1)
  if (!name) throw new WorkspaceAccessError('Choose a text file.')
  await verifyNoRecovery(root, parts.slice(0, -1), name)
  const stored = await readProjectBytes(root, relative, editorPreview ? maxEditorPreviewBytes : maxPreviewBytes)
  if (stored.bytes.length > maxPreviewBytes) {
    return { text: normalizeProjectLineEndings(decodeProjectText(stored.bytes)), version: projectDocumentVersion(stored), largePreview: true,
      readOnlyReason: 'Large text preview is read-only. Syntax highlighting and word wrap are off.' }
  }
  return describeDocument(stored).document
}

export async function createProjectEntry(root: string, relativeParent: unknown, basename: unknown, folder: unknown) {
  const parts = parseProjectReference(relativeParent)
  if (typeof basename !== 'string' || basename.length > 255 || typeof folder !== 'boolean') {
    throw new WorkspaceAccessError('Enter a valid name.')
  }
  const name = basename.trim()
  const validName = parseProjectReference(name)
  if (validName.length !== 1) throw new WorkspaceAccessError('Enter one name without a folder path.')
  const parent = await inspectProjectTarget(root, parts)
  if (!parent.info.isDirectory()) throw new WorkspaceAccessError('Choose an existing folder.')
  const target = path.join(parent.target, name)
  try {
    if (folder) await mkdir(target)
    else await (await open(target, 'wx')).close()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new WorkspaceAccessError('An item with this name already exists.')
    throw error
  }
  await inspectProjectTarget(root, [...parts, name])
  return [...parts, name].join('/')
}

type SavedBytes = Awaited<ReturnType<typeof readProjectBytes>>

function sameContents(left: SavedBytes, right: SavedBytes) {
  return sameEntry(left.info, right.info) && left.info.mtimeMs === right.info.mtimeMs &&
    left.bytes.equals(right.bytes)
}

function staleDocument() {
  return new ProjectDocumentConflict('The file changed, moved, or was removed outside TideCode. Your edits were kept without overwriting it.')
}

async function readExpected(root: string, relative: string, version: string) {
  try {
    const stored = await readProjectBytes(root, relative)
    const format = describeDocument(stored)
    if (format.document.version !== version || format.document.readOnlyReason) throw staleDocument()
    return { stored, format }
  } catch (error) {
    if (missing(error) || error instanceof WorkspaceAccessError) throw staleDocument()
    throw error
  }
}

async function guardedCleanup(root: string, stageParts: string[], identity: Stats, files: Map<string, Stats>) {
  try {
    const stage = await inspectProjectTarget(root, stageParts)
    if (!sameEntry(stage.info, identity)) return
    for (const [name, expected] of files) {
      const file = await inspectProjectTarget(root, [...stageParts, name])
      if (sameEntry(file.info, expected)) await unlink(file.target)
    }
    await rmdir(stage.target)
  } catch { /* Anything ambiguous is deliberately left as visible recovery material. */ }
}

export async function saveProjectDocument(root: string, reference: unknown, expected: unknown, draft: unknown) {
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected) || typeof draft !== 'string' ||
      draft.length > maxPreviewBytes || draft.includes('\0') || /[\uD800-\uDFFF]/u.test(draft)) {
    throw new WorkspaceAccessError('This edit is too large or contains unsupported text.')
  }
  const parts = parseProjectReference(reference)
  const filename = parts.at(-1)
  if (!filename) throw new WorkspaceAccessError('Choose a text file.')
  const relative = parts.join('/')
  const parentParts = parts.slice(0, -1)
  await verifyNoRecovery(root, parentParts, filename)
  const { stored, format } = await readExpected(root, relative, expected)
  const newline = format.crlf ? '\r\n' : '\n'
  const normalized = normalizeProjectLineEndings(draft)
  // A no-op must never rewrite mixed endings or alter file identity.
  if (normalized === format.document.text) return format.document
  const body = format.crlf ? normalized.replaceAll('\n', newline) : normalized
  if (Buffer.byteLength(body) + (format.hasBom ? bom.length : 0) > maxPreviewBytes) {
    throw new WorkspaceAccessError('This edit exceeds the 2 MiB limit.')
  }
  const bytes = Buffer.from((format.hasBom ? '\uFEFF' : '') + body, 'utf8')
  return publishProjectDocument(root, relative, expected, stored, bytes)
}

/** Byte-exact Code Mode publication reuses the same guarded replacement as the editor. */
export async function saveProjectDocumentBytes(root: string, relative: string, expected: string, bytes: Buffer, signal: AbortSignal) {
  const parts = parseProjectReference(relative)
  const filename = parts.at(-1)
  if (!filename || bytes.length > maxPreviewBytes || !/^[0-9a-f]{64}$/.test(expected)) throw new WorkspaceAccessError('Invalid file replacement.')
  decodeProjectText(bytes)
  await verifyNoRecovery(root, parts.slice(0,-1), filename)
  const { stored, format } = await readExpected(root, relative, expected)
  signal.throwIfAborted()
  if (stored.bytes.equals(bytes)) return format.document
  return publishProjectDocument(root, relative, expected, stored, bytes, signal)
}

async function publishProjectDocument(root: string, relative: string, expected: string, stored: SavedBytes, bytes: Buffer, signal?: AbortSignal) {
  const parts = parseProjectReference(relative)
  const filename = parts.at(-1)!
  const parentParts = parts.slice(0,-1)
  const parent = await inspectProjectTarget(root, parentParts)
  const stageParts = [...parentParts, recoveryName(filename)]
  const stagePath = path.join(parent.target, stageParts.at(-1)!)
  const targetPath = path.join(parent.target, filename)
  const editedPath = path.join(stagePath, 'edited.txt')
  const originalPath = path.join(stagePath, 'original.txt')
  const probePath = path.join(stagePath, 'publish-check')
  const reveal = hideActiveSaveStage(stagePath)
  const owned = new Map<string, Stats>()
  let stageIdentity: Stats | undefined
  let movedOriginal = false
  let keepRecovery = false
  try {
    await mkdir(stagePath, { mode: 0o700 })
    stageIdentity = (await inspectProjectTarget(root, stageParts)).info
    const output = await open(editedPath, 'wx', stored.info.mode & 0o777)
    try {
      owned.set('edited.txt', await output.stat())
      await output.writeFile(bytes)
      await output.sync()
    } finally {
      await output.close()
    }

    // If this volume cannot publish a complete file exclusively, leave the original alone.
    await link(editedPath, probePath).catch(() => {
      throw new WorkspaceAccessError('This folder does not support safe autosave. Your edits were kept.')
    })
    const probe = await inspectProjectTarget(root, [...stageParts, 'publish-check'])
    if (!sameEntry(probe.info, owned.get('edited.txt')!)) throw staleDocument()
    owned.set('publish-check', probe.info)
    await unlink(probe.target)
    owned.delete('publish-check')

    const original = await readExpected(root, relative, expected)
    const currentParent = await inspectProjectTarget(root, parentParts)
    const currentStage = await inspectProjectTarget(root, stageParts)
    if (!sameEntry(parent.info, currentParent.info) || !sameEntry(stageIdentity, currentStage.info) ||
        !sameContents(stored, original.stored)) throw staleDocument()
    signal?.throwIfAborted()
    await rename(targetPath, originalPath)
    movedOriginal = true
    const backedUp = await readProjectBytes(root, [...stageParts, 'original.txt'].join('/'))
    if (!sameContents(stored, backedUp) || backedUp.info.nlink !== 1) throw staleDocument()
    owned.set('original.txt', backedUp.info)

    // No overwrite: if another process recreates the name, link fails and both versions remain.
    await link(editedPath, targetPath)
    const finished = await readProjectBytes(root, relative)
    if (!finished.bytes.equals(bytes) || !sameEntry(finished.info, owned.get('edited.txt')!)) throw staleDocument()
    const staged = await inspectProjectTarget(root, [...stageParts, 'edited.txt'])
    if (!sameEntry(staged.info, finished.info)) throw staleDocument()
    await unlink(staged.target)
    owned.delete('edited.txt')
    const published = await readProjectBytes(root, relative)
    if (!published.bytes.equals(bytes) || !sameEntry(published.info, finished.info)) throw staleDocument()
    // An external process may still hold the displaced file open. Keep its
    // recovery bytes if it changed even after we published the new name.
    const originalAtCompletion = await readProjectBytes(root, [...stageParts, 'original.txt'].join('/'))
    if (!sameContents(backedUp, originalAtCompletion)) throw staleDocument()
    movedOriginal = false
    return describeDocument(published).document
  } catch (error) {
    if (movedOriginal) {
      try {
        const backup = await inspectProjectTarget(root, [...stageParts, 'original.txt'])
        const verifiedParent = await inspectProjectTarget(root, parentParts)
        if (!sameEntry(parent.info, verifiedParent.info)) throw staleDocument()
        await link(backup.target, targetPath)
        // Preserve an original that changed during reservation, not the older draft base.
        owned.set('original.txt', backup.info)
      } catch {
        keepRecovery = true
        throw new ProjectDocumentConflict(`The file changed during saving. Your edits were kept; recovery files are in ${stageParts.join('/')}.`)
      }
      throw staleDocument()
    }
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ProjectDocumentConflict(`Another save or recovery is present at ${stageParts.join('/')}. Your edits were kept.`)
    }
    // A failed permission or write check leaves the original path intact.
    throw error
  } finally {
    if (stageIdentity && !keepRecovery) await guardedCleanup(root, stageParts, stageIdentity, owned)
    reveal()
  }
}


export async function createProjectDocumentBytes(root: string, relative: string, bytes: Buffer, signal: AbortSignal, expectedParent?: Stats) {
  const parts = parseProjectReference(relative)
  const filename = parts.at(-1)
  if (!filename || bytes.length > maxPreviewBytes) throw new WorkspaceAccessError('Invalid new file.')
  decodeProjectText(bytes)
  const parentParts = parts.slice(0,-1)
  await verifyNoRecovery(root,parentParts,filename)
  const parent = await inspectProjectTarget(root,parentParts)
  if (!parent.info.isDirectory() || expectedParent && !sameEntry(expectedParent,parent.info)) throw staleDocument()
  const stageParts = [...parentParts,recoveryName(filename)]
  const stagePath=path.join(parent.target,stageParts.at(-1)!)
  const editedPath=path.join(stagePath,'edited.txt')
  const targetPath=path.join(parent.target,filename)
  const reveal=hideActiveSaveStage(stagePath)
  const owned=new Map<string,Stats>()
  let identity: Stats|undefined
  try {
    await mkdir(stagePath,{mode:0o700})
    identity=(await inspectProjectTarget(root,stageParts)).info
    const output=await open(editedPath,'wx',0o666)
    try { owned.set('edited.txt',await output.stat());await output.writeFile(bytes);await output.sync() }
    finally { await output.close() }
    const latestParent=await inspectProjectTarget(root,parentParts)
    const latestStage=await inspectProjectTarget(root,stageParts)
    if (!sameEntry(parent.info,latestParent.info)||!sameEntry(identity,latestStage.info)) throw staleDocument()
    signal.throwIfAborted()
    // Link cannot overwrite a racing file or directory; publish only complete bytes.
    await link(editedPath,targetPath)
    const published=await readProjectBytes(root,relative)
    if (!published.bytes.equals(bytes)||!sameEntry(published.info,owned.get('edited.txt')!)) throw staleDocument()
    const staged=await inspectProjectTarget(root,[...stageParts,'edited.txt'])
    if (!sameEntry(staged.info,published.info)) throw staleDocument()
    await unlink(staged.target);owned.delete('edited.txt')
    return describeDocument(await readProjectBytes(root,relative)).document
  } catch (error) {
    if (error instanceof Error && (error as NodeJS.ErrnoException).code==='EEXIST') throw new ProjectDocumentConflict('The destination already exists or an interrupted save needs attention.')
    throw error
  } finally {
    if(identity)await guardedCleanup(root,stageParts,identity,owned)
    reveal()
  }
}
