import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import { copyFile, cp, link, lstat, mkdtemp, open, realpath, rename, rm, rmdir, unlink, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { profileDirectory } from './profileStorage.ts'
import { hideActiveSaveStage, inspectProjectTarget, parseProjectReference, sameEntry, WorkspaceAccessError } from './projectFilesystem'

interface CapturedFile {
  parts: string[]
  info: Stats
}

const runExecutable = promisify(execFile)

function sameVersion(left: Stats, right: Stats) {
  return left.isFile() && right.isFile() && sameEntry(left, right) &&
    left.size === right.size && left.mtimeMs === right.mtimeMs
}

function changedSource() {
  return new WorkspaceAccessError('The source file changed. Select it again before transferring.')
}

function changedEntry() {
  return new WorkspaceAccessError('The selected file changed. Select it again and retry.')
}

async function verifyCaptured(root: string, source: CapturedFile) {
  const current = await inspectProjectTarget(root, source.parts)
  if (!source.info.ino || !sameVersion(source.info, current.info) || source.info.ctimeMs !== current.info.ctimeMs) {
    throw changedEntry()
  }
  return current
}

export async function captureProjectFile(root: string, relative: unknown): Promise<CapturedFile> {
  const parts = parseProjectReference(relative)
  const { info } = await inspectProjectTarget(root, parts)
  if (!info.isFile() || !parts.length) throw new WorkspaceAccessError('Only regular files can be transferred.')
  return { parts, info }
}

export async function captureProjectFolder(root: string, relative: unknown): Promise<CapturedFile> {
  const parts = parseProjectReference(relative)
  if (!parts.length) throw new WorkspaceAccessError('The project root cannot be renamed here.')
  const { info } = await inspectProjectTarget(root, parts)
  if (!info.isDirectory() || !info.ino) throw new WorkspaceAccessError('Select a regular project folder.')
  return { parts, info }
}

/** Verify the captured entry again immediately before a batch operation. */
export async function inspectCapturedEntry(root: string, source: CapturedFile) {
  if (source.info.isFile()) return verifyCaptured(root, source)
  const current = await inspectProjectTarget(root, source.parts)
  if (!source.parts.length || !current.info.isDirectory() || !sameEntry(source.info, current.info) ||
      source.info.mtimeMs !== current.info.mtimeMs || source.info.ctimeMs !== current.info.ctimeMs) throw changedEntry()
  return current
}

export function folderRenameDestination(source: CapturedFile, basename: unknown) {
  if (!source.parts.length || !source.info.isDirectory() || typeof basename !== 'string' || basename.length > 255) {
    throw new WorkspaceAccessError('Enter a valid folder name.')
  }
  const name = basename.trim()
  if (parseProjectReference(name).length !== 1) throw new WorkspaceAccessError('Enter one name without a folder path.')
  const current = source.parts.at(-1)!
  if (name !== current && name.toLowerCase() === current.toLowerCase()) {
    throw new WorkspaceAccessError('Changing only the letter case is not supported.')
  }
  return [...source.parts.slice(0, -1), name].join('/')
}

export async function moveDirectoryWithoutReplacing(from: string, to: string) {
  const windows = process.env.SystemRoot
  if (process.platform !== 'win32' || !windows || !path.win32.isAbsolute(windows)) {
    throw new WorkspaceAccessError('This operation is only available on Windows.')
  }
  const powershell = path.win32.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // Directory.Move fails instead of replacing a racing destination directory.
  await runExecutable(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference = 'Stop'; [System.IO.Directory]::Move($env:TIDECODE_RENAME_FROM, $env:TIDECODE_RENAME_TO)"], {
    env: { ...process.env, TIDECODE_RENAME_FROM: from, TIDECODE_RENAME_TO: to },
    windowsHide: true, timeout: 8000, maxBuffer: 4096,
  })
}

export async function renameProjectFolder(root: string, source: CapturedFile, destination: string) {
  const original = await inspectProjectTarget(root, source.parts)
  if (!original.info.isDirectory() || !sameEntry(source.info, original.info)) {
    throw new WorkspaceAccessError('The selected folder changed. Select it again and retry.')
  }
  const parts = parseProjectReference(destination)
  const parent = await inspectProjectTarget(root, parts.slice(0, -1))
  const target = path.join(parent.target, parts.at(-1)!)
  try {
    await moveDirectoryWithoutReplacing(original.target, target)
  } catch {
    const current = await inspectProjectTarget(root, parts).catch(() => undefined)
    // A helper interrupted after Windows completed the operation still has
    // to update the open tabs to the new location.
    if (current?.info.isDirectory() && sameEntry(source.info, current.info)) return destination
    if (await lstat(target).then(() => true, () => false)) {
      throw new WorkspaceAccessError('A file or folder with this name already exists.')
    }
    throw new WorkspaceAccessError('Could not rename this folder. It may be open in another program.')
  }
  return destination
}

async function makeStage(root: string, container: string, identity: Stats) {
  const relative = path.relative(root, container).split(path.sep).join('/')
  const verified = await inspectProjectTarget(root, parseProjectReference(relative))
  if (!sameEntry(verified.info, identity)) throw new WorkspaceAccessError('The containing folder changed.')
  const directory = await mkdtemp(path.join(container, '.tidecode-transfer-'))
  const parts = parseProjectReference(path.relative(root, directory).split(path.sep).join('/'))
  const inspection = await inspectProjectTarget(root, parts)
  return { directory, file: path.join(directory, 'file'), parts, identity: inspection.info }
}

type Stage = Awaited<ReturnType<typeof makeStage>>

async function inspectDroppedPath(source: string) {
  const info = await lstat(source)
  if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()) || path.relative(source, await realpath(source))) {
    throw new WorkspaceAccessError('Links and special files cannot be imported into Explorer.')
  }
  return info
}

export async function importDroppedEntries(root: string, directory: unknown, input: unknown, expected?: CapturedFile) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 128 ||
      !input.every(source => typeof source === 'string' && source.length <= 4096 && path.isAbsolute(source))) {
    throw new WorkspaceAccessError('Drop up to 128 items from Windows File Explorer.')
  }
  const parts = parseProjectReference(directory)
  const target = await inspectProjectTarget(root, parts)
  if (!target.info.isDirectory()) throw new WorkspaceAccessError('Choose a destination folder.')

  let copied = 0
  for (const source of new Set<string>(input.map(source => path.normalize(source)))) {
    try {
      const info = await inspectDroppedPath(source)
      if (expected) {
        const captured=await inspectCapturedEntry(root,expected)
        if (path.relative(captured.target,source)) throw changedSource()
      }
      const basename = path.basename(source)
      if (parseProjectReference(basename).length !== 1) throw new WorkspaceAccessError('The dropped item has no usable name.')
      if (info.isDirectory()) {
        const relative = path.relative(source, target.target)
        if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
          throw new WorkspaceAccessError('A folder cannot be copied into itself.')
        }
      }
      const stage = await makeStage(root, target.target, target.info)
      const showStage = hideActiveSaveStage(stage.directory)
      try {
        await cp(source, stage.file, {
          recursive: info.isDirectory(), dereference: false, force: false, errorOnExist: true,
          filter: async candidate => {
            if (parseProjectReference(path.basename(candidate)).length !== 1) {
              throw new WorkspaceAccessError('The dropped item contains an unsupported name.')
            }
            const current = await inspectDroppedPath(candidate)
            if (candidate === source && !sameEntry(info, current)) throw changedSource()
            return true
          },
        })
        const staged = await stagedFile(root, stage)
        if (expected) await inspectCapturedEntry(root,expected)
        const suffix = info.isDirectory() ? '' : path.extname(basename)
        const base = suffix ? basename.slice(0, -suffix.length) : basename
        for (let attempt = 0; ; attempt++) {
          if (attempt === 1000) throw new WorkspaceAccessError('Could not find an unused copy name.')
          const name = attempt === 0 ? basename : base + (attempt === 1 ? ' copy' : ' copy ' + attempt) + suffix
          if (parseProjectReference(name).length !== 1) throw new WorkspaceAccessError('The copy name is invalid.')
          const final = path.join(target.target, name)
          const parent = await inspectProjectTarget(root, parts)
          if (!sameEntry(target.info, parent.info)) throw new WorkspaceAccessError('The destination folder changed.')
          try {
            if (info.isDirectory()) await moveDirectoryWithoutReplacing(staged.target, final)
            else await link(staged.target, final)
            break
          } catch (error) {
            const existing = await lstat(final).catch(() => undefined)
            if (existing && sameEntry(existing, staged.info)) break
            if (!existing) throw error
          }
        }
        copied++
      } finally {
        try {
          const verified = await inspectProjectTarget(root, stage.parts)
          if (sameEntry(stage.identity, verified.info)) await rm(verified.target, { recursive: true, force: true })
        } catch { /* Never clean up a staging directory after its identity changed. */ }
        showStage()
      }
    } catch (error) {
      if (!copied) throw error
      throw new WorkspaceAccessError('Copied ' + copied + ' item(s) before an import failed. Existing items were not replaced.')
    }
  }
  return copied
}

async function stagedFile(root: string, stage: Stage) {
  const folder = await inspectProjectTarget(root, stage.parts)
  if (!sameEntry(stage.identity, folder.info)) throw new WorkspaceAccessError('The transfer staging folder changed.')
  return inspectProjectTarget(root, [...stage.parts, 'file'])
}

async function discardStage(root: string, stage: Stage, owned?: Stats) {
  try {
    if (owned) {
      const file = await stagedFile(root, stage)
      if (!sameEntry(owned, file.info)) return
      await unlink(file.target)
    }
    const folder = await inspectProjectTarget(root, stage.parts)
    if (sameEntry(stage.identity, folder.info)) await rmdir(folder.target)
  } catch { /* Do not remove an unverified file or a nonempty folder. */ }
}

async function requireExclusivePublication(root: string, stage: Stage) {
  const name = 'rename-probe'
  const targetName = 'rename-probe-link'
  const probe = await open(path.join(stage.directory, name), 'wx', 0o600)
  const identity = await probe.stat().finally(() => probe.close())
  let linked = false
  try {
    const original = await inspectProjectTarget(root, [...stage.parts, name])
    if (!sameEntry(identity, original.info)) throw changedEntry()
    await link(original.target, path.join(stage.directory, targetName))
    linked = true
  } catch {
    throw new WorkspaceAccessError('This folder does not support a safe no-overwrite rename.')
  } finally {
    for (const basename of linked ? [targetName, name] : [name]) {
      try {
        const file = await inspectProjectTarget(root, [...stage.parts, basename])
        if (sameEntry(identity, file.info)) await unlink(file.target)
      } catch { /* Never remove an unverified probe. */ }
    }
  }
}

export async function renameProjectFile(root: string, source: CapturedFile, basename: unknown) {
  if (typeof basename !== 'string' || basename.length > 255) throw new WorkspaceAccessError('Enter a valid file name.')
  const name = basename.trim()
  if (parseProjectReference(name).length !== 1) throw new WorkspaceAccessError('Enter one name without a folder path.')
  const currentName = source.parts.at(-1)!
  const original = await verifyCaptured(root, source)
  if (name === currentName) return source.parts.join('/')
  if (name.toLowerCase() === currentName.toLowerCase()) throw new WorkspaceAccessError('Changing only the letter case is not supported.')
  const directoryParts = source.parts.slice(0, -1)
  const parent = await inspectProjectTarget(root, directoryParts)
  const target = path.join(parent.target, name)
  const taken = () => new WorkspaceAccessError('A file or folder with this name already exists.')
  try {
    await lstat(target)
    throw taken()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const stage = await makeStage(root, parent.target, parent.info)
  let reserved = false
  let owned: Stats | undefined
  try {
    await requireExclusivePublication(root, stage)
    const verifiedParent = await inspectProjectTarget(root, directoryParts)
    if (!sameEntry(parent.info, verifiedParent.info)) throw changedEntry()
    const verified = await verifyCaptured(root, source)
    await rename(verified.target, stage.file)
    reserved = true
    const stashed = await stagedFile(root, stage)
    if (!sameVersion(source.info, stashed.info)) throw changedEntry()
    owned = stashed.info
    const destinationParent = await inspectProjectTarget(root, directoryParts)
    if (!sameEntry(parent.info, destinationParent.info)) throw changedEntry()

    // The exclusive link keeps the original inode, permissions and file data; it
    // cannot overwrite a destination that appeared after the initial check.
    await link(stashed.target, target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') throw taken()
      throw new WorkspaceAccessError('This folder does not support a safe no-overwrite rename.')
    })
    const published = await inspectProjectTarget(root, [...directoryParts, name])
    if (!sameVersion(stashed.info, published.info)) throw changedEntry()
    reserved = false
    return [...directoryParts, name].join('/')
  } catch (error) {
    if (reserved) {
      try {
        const stashed = await stagedFile(root, stage)
        const restoreParent = await inspectProjectTarget(root, directoryParts)
        if (!sameEntry(parent.info, restoreParent.info)) throw changedEntry()
        await link(stashed.target, original.target)
        owned = stashed.info
        reserved = false
      } catch {
        throw new WorkspaceAccessError(`The rename could not finish. The file was kept at ${stage.parts.join('/')}/file.`)
      }
    }
    throw error
  } finally {
    if (!reserved) await discardStage(root, stage, owned)
  }
}

function requireRecyclable(target: string) {
  if (process.platform !== 'win32' || !/^[a-z]:\\$/i.test(path.win32.parse(target).root)) {
    throw new WorkspaceAccessError('This location cannot be safely moved to the Windows Recycle Bin. No file was permanently deleted.')
  }
}

async function recycleVerifiedFile(target: string, recycle: (filename: string) => Promise<void>) {
  try {
    // Electron's Windows PreDeleteItem sink aborts when the shell doesn't
    // offer TSF_DELETE_RECYCLE_IF_POSSIBLE, on any drive type. No preflight
    // subprocess is needed to enforce Recycle Bin-only behavior.
    // Never retry with a destructive operation on this path.
    await recycle(target)
  } catch {
    throw new WorkspaceAccessError('Windows could not move the file to the Recycle Bin. No permanent deletion was attempted.')
  }
  try {
    await lstat(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  throw new WorkspaceAccessError('The original path still exists or was recreated. TideCode did not try to remove it again.')
}

export async function recycleProjectFile(root: string, source: CapturedFile, recycle: (filename: string) => Promise<void>) {
  const current = await verifyCaptured(root, source)
  requireRecyclable(current.target)
  await recycleVerifiedFile(current.target, recycle)
}

export async function recycleProjectEntry(root: string, source: CapturedFile, recycle: (filename: string) => Promise<void>) {
  const current = await inspectCapturedEntry(root, source)
  requireRecyclable(current.target)
  await recycleVerifiedFile(current.target, recycle)
}

type RecycleBackup = { name: string; info: Stats }
type RecycleUndo = { root: string; parts: string[]; parent: Stats; backup: RecycleBackup }

const maxRecycleUndoEntries = 8
const maxRecycleUndoBytes = 32 * 1024 * 1024

export function createRecycleUndoStore(home: string) {
  const history = new Map<string, RecycleUndo[]>()
  const owned = new Map<string, Stats>()
  const preparing = new Set<Promise<unknown>>()
  let directory: Promise<{ target: string; info: Stats }> | undefined
  let closed = false

  function storage() {
    if (!directory) {
      const pending = (async () => {
        // Use the current user's existing TideCode profile, not a shared temp
        // directory or a path inside the selected project.
        const profile = await inspectProjectTarget(await profileDirectory(home, false), [])
        const target = await mkdtemp(path.join(profile.target, '.recycle-undo-'))
        return inspectProjectTarget(profile.target, [path.basename(target)])
      })()
      directory = pending
      void pending.catch(() => { if (directory === pending) directory = undefined })
    }
    return directory
  }

  async function verifiedStorage() {
    const saved = await storage()
    const current = await inspectProjectTarget(saved.target, [])
    if (!sameEntry(saved.info, current.info)) throw changedEntry()
    return current
  }

  async function readBackup(name: string) {
    const folder = await verifiedStorage()
    const file = await inspectProjectTarget(folder.target, [name])
    const identity = owned.get(name)
    if (!identity || !file.info.isFile() || !sameEntry(identity, file.info)) throw changedEntry()
    return file
  }

  async function removeBackup(name: string) {
    if (!owned.has(name)) return
    try {
      const file = await readBackup(name)
      await unlink(file.target)
      owned.delete(name)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') owned.delete(name)
      // Keep failed removals counted against the cap. Never remove a path
      // that has been replaced or is no longer inside our staging directory.
    }
  }

  async function prepareBackup(root: string, source: CapturedFile, target: string) {
    const folder = await verifiedStorage().catch(() => undefined)
    if (!folder || closed) return
    const parent = await inspectProjectTarget(root, source.parts.slice(0, -1))
    const name = randomUUID()
    const filename = path.join(folder.target, name)
    let retained = false
    try {
      if (folder.info.dev === source.info.dev && source.info.nlink === 1) {
        const linked = await link(target, filename).then(() => true, () => false)
        if (linked) {
          owned.set(name, source.info)
          const file = await readBackup(name)
          // NTFS changes ctime when creating a hard link. Rebase that one
          // field only after checking the inode, data version and link count.
          if (!sameVersion(source.info, file.info) || file.info.nlink !== 2) throw changedEntry()
          retained = true
          return { parent: parent.info, backup: { name, info: file.info }, expected: file.info }
        }
      }

      // A bounded copy also handles another volume or a source that was
      // already hard-linked. Read only from the verified open file.
      const input = await open(target, constants.O_RDONLY)
      try {
        const before = await input.stat()
        if (!sameVersion(source.info, before) || before.ctimeMs !== source.info.ctimeMs) throw changedEntry()
        const output = await open(filename, 'wx', 0o600)
        try {
          owned.set(name, await output.stat())
          await copyBytes(input, output, before.size)
          const after = await input.stat()
          if (!sameVersion(before, after) || before.ctimeMs !== after.ctimeMs) throw changedEntry()
        } finally {
          await output.close()
        }
      } finally {
        await input.close()
      }
      const file = await readBackup(name)
      if (file.info.size !== source.info.size) throw changedEntry()
      retained = true
      return { parent: parent.info, backup: { name, info: file.info }, expected: source.info }
    } finally {
      if (!retained) await removeBackup(name)
    }
  }

  function stage(root: string, source: CapturedFile, target: string) {
    if (closed || source.info.size > maxRecycleUndoBytes ||
        owned.size + preparing.size >= maxRecycleUndoEntries + 3 || preparing.size >= 3) return
    const task = prepareBackup(root, source, target)
    preparing.add(task)
    return task.finally(() => { preparing.delete(task) })
  }

  function retire(project: string) {
    const entry = history.get(project)
    history.delete(project)
    if (entry) for (const item of entry) void removeBackup(item.backup.name)
  }

  return {
    last: (project: string) => history.get(project)?.at(-1),
    lastBatch: (project: string) => [...(history.get(project) ?? [])],
    forget: retire,
    async recycle(project: string, root: string, source: CapturedFile, recycle: (filename: string) => Promise<void>, append = false) {
      const original = await verifyCaptured(root, source)
      requireRecyclable(original.target)
      const pending = stage(root, source, original.target)
      const staged = await pending?.catch(error => {
        if (error instanceof WorkspaceAccessError) throw error
        // Cannot stage on this profile/device: leave ordinary native recycle available.
        return undefined
      })
      let retained = false
      try {
        const confirmed = pending ? await verifyCaptured(root, { ...source, info: staged?.expected ?? source.info }) : original
        await recycleVerifiedFile(confirmed.target, recycle)
        if (!append) retire(project)
        if (!staged || closed) return
        const file = await readBackup(staged.backup.name).catch(() => undefined)
        if (!file || !sameVersion(staged.backup.info, file.info) || closed) return
        if (!history.has(project) && history.size >= maxRecycleUndoEntries) retire(history.keys().next().value!)
        history.set(project, [...(history.get(project) ?? []), { root, parts: source.parts, parent: staged.parent, backup: { name: staged.backup.name, info: file.info } }])
        retained = true
      } finally {
        if (!retained && staged) await removeBackup(staged.backup.name)
      }
    },
    async undo(project: string, root: string, entry: RecycleUndo, authorize: () => void) {
      if (closed || !history.get(project)?.includes(entry) || entry.root !== root) {
        throw new WorkspaceAccessError('There is no recent file deletion to undo.')
      }
      const backup = entry.backup
      async function verifiedBackup() {
        const file = await readBackup(backup.name).catch(() => undefined)
        if (!file || !sameVersion(backup.info, file.info) || backup.info.ctimeMs !== file.info.ctimeMs) {
          retire(project)
          throw new WorkspaceAccessError('The undo copy is no longer available. Check the Windows Recycle Bin.')
        }
        return file
      }
      const source = await verifiedBackup()
      const parts = entry.parts.slice(0, -1)
      const parent = await inspectProjectTarget(root, parts)
      if (!parent.info.isDirectory() || !sameEntry(entry.parent, parent.info)) {
        throw new WorkspaceAccessError('The original folder changed. Restore the file from the Windows Recycle Bin.')
      }
      const originalPath = path.join(parent.target, entry.parts.at(-1)!)
      const taken = () => new WorkspaceAccessError('A file or folder with this name already exists. Nothing was overwritten.')
      try {
        await lstat(originalPath)
        throw taken()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      const temporary = await makeStage(root, parent.target, parent.info)
      const revealStage = hideActiveSaveStage(temporary.directory)
      let copied: Stats | undefined
      try {
        // The file in the Recycle Bin can still share the backup inode. Stage
        // a fresh copy so that editing the restored file cannot change it.
        await copyFile(source.target, temporary.file, constants.COPYFILE_EXCL)
        const staged = await stagedFile(root, temporary)
        copied = staged.info
        await verifiedBackup()
        const currentParent = await inspectProjectTarget(root, parts)
        if (!sameEntry(entry.parent, currentParent.info)) throw changedEntry()
        authorize()
        if (closed || !history.get(project)?.includes(entry)) throw changedEntry()
        try {
          await link(staged.target, path.join(currentParent.target, entry.parts.at(-1)!))
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken()
          throw new WorkspaceAccessError('This folder does not support a safe restore. Use the Windows Recycle Bin.')
        }
        const remaining = history.get(project)?.filter(item => item !== entry) ?? []
        if (remaining.length) history.set(project, remaining); else history.delete(project)
        await removeBackup(backup.name)
        return entry.parts.join('/')
      } finally {
        await discardStage(root, temporary, copied)
        revealStage()
      }
    },
    async dispose() {
      closed = true
      history.clear()
      await Promise.allSettled(preparing)
      await Promise.allSettled([...owned.keys()].map(removeBackup))
      if (directory) {
        try { await rmdir((await verifiedStorage()).target) } catch { /* Leave an unverified or nonempty directory alone. */ }
      }
    },
  }
}

async function finishMove(root: string, source: CapturedFile, verifyDestination: () => Promise<void>) {
  const original = await inspectProjectTarget(root, source.parts)
  if (!sameVersion(source.info, original.info)) throw changedSource()
  const parent = await inspectProjectTarget(root, source.parts.slice(0, -1))
  const stage = await makeStage(root, parent.target, parent.info)
  let movedToStage = false
  try {
    const verified = await inspectProjectTarget(root, source.parts)
    if (!sameVersion(source.info, verified.info)) throw changedSource()
    await rename(verified.target, stage.file)
    movedToStage = true
    const stashed = await stagedFile(root, stage)
    let safeToRemove = false
    if (sameVersion(source.info, stashed.info)) {
      try {
        await verifyDestination()
        safeToRemove = true
      } catch { /* A lost destination never authorizes unlinking the source. */ }
    }
    if (!safeToRemove) {
      // Preserve a concurrently replaced source. Restoration must not overwrite a new entry.
      await link(stashed.target, original.target)
      await discardStage(root, stage, stashed.info)
      movedToStage = false
      throw changedSource()
    }
    await unlink(stashed.target)
    movedToStage = false
    await discardStage(root, stage)
  } catch (error) {
    if (movedToStage) {
      throw new WorkspaceAccessError(`The destination was copied. The original was kept at ${stage.parts.join('/')}/file.`)
    }
    await discardStage(root, stage)
    throw error
  }
}

async function copyBytes(input: FileHandle, output: FileHandle, length: number) {
  const buffer = Buffer.alloc(Math.min(length, 64 * 1024))
  for (let position = 0; position < length;) {
    const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, length - position), position)
    if (!bytesRead) throw changedSource()
    for (let written = 0; written < bytesRead;) {
      const { bytesWritten } = await output.write(buffer, written, bytesRead - written, position + written)
      if (!bytesWritten) throw new WorkspaceAccessError('The destination could not be written.')
      written += bytesWritten
    }
    position += bytesRead
  }
}

export async function transferProjectFile(root: string, source: CapturedFile, destination: unknown, move: boolean) {
  const directoryParts = parseProjectReference(destination)
  const name = source.parts.at(-1)!
  const targetDirectory = await inspectProjectTarget(root, directoryParts)
  if (!targetDirectory.info.isDirectory()) throw new WorkspaceAccessError('Choose a destination folder.')
  const original = await inspectProjectTarget(root, source.parts)
  if (!sameVersion(source.info, original.info)) throw changedSource()
  const final = path.join(targetDirectory.target, name)
  if (!path.relative(original.target, final)) throw new WorkspaceAccessError('The file is already in this folder.')
  try {
    await lstat(final)
    throw new WorkspaceAccessError('A file or folder with this name already exists at the destination.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const input = await open(original.target, flags)
  let stage: Stage | undefined
  let owned: Stats | undefined
  try {
    const [opened, verified] = await Promise.all([input.stat(), inspectProjectTarget(root, source.parts)])
    if (!sameVersion(source.info, opened) || !sameVersion(opened, verified.info)) throw changedSource()
    stage = await makeStage(root, targetDirectory.target, targetDirectory.info)
    const output = await open(stage.file, 'wx', opened.mode & 0o777)
    try {
      owned = await output.stat()
      await copyBytes(input, output, opened.size)
      await output.sync()
      if ((await output.stat()).size !== opened.size || !sameVersion(opened, await input.stat())) throw changedSource()
    } finally {
      await output.close()
    }

    const [copied, currentSource, target] = await Promise.all([
      stagedFile(root, stage), inspectProjectTarget(root, source.parts), inspectProjectTarget(root, directoryParts),
    ])
    if (!sameVersion(source.info, currentSource.info)) throw changedSource()
    if (!sameEntry(copied.info, owned) || copied.info.size !== opened.size || !sameEntry(targetDirectory.info, target.info)) {
      throw new WorkspaceAccessError('The destination changed. No file was replaced.')
    }
    // Publish the complete copy without a check-then-overwrite race. Do not weaken
    // this guarantee on filesystems that don't support exclusive hard links.
    await link(copied.target, final).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') throw new WorkspaceAccessError('A file or folder with this name already exists at the destination.')
      throw new WorkspaceAccessError('This folder does not support a safe no-overwrite transfer.')
    })
    const verifyDestination = async () => {
      const [file, parent] = await Promise.all([
        inspectProjectTarget(root, [...directoryParts, name]), inspectProjectTarget(root, directoryParts),
      ])
      if (!sameVersion(file.info, copied.info) || !sameEntry(parent.info, targetDirectory.info)) {
        throw new WorkspaceAccessError('The destination changed after copying. The original was kept.')
      }
    }
    await verifyDestination()
    if (move) {
      await input.close()
      try {
        await finishMove(root, source, verifyDestination)
      } catch (error) {
        if (error instanceof WorkspaceAccessError && error.message.startsWith('The destination was copied.')) throw error
        throw new WorkspaceAccessError('The destination was copied, but the original was not removed.')
      }
    }
    return [...directoryParts, name].join('/')
  } finally {
    if (input.fd !== -1) await input.close()
    if (stage) await discardStage(root, stage, owned)
  }
}
