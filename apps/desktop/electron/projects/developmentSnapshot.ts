import { randomUUID } from 'node:crypto'
import { lstat, realpath, mkdir, mkdtemp, readdir, copyFile, rename, rm } from 'node:fs/promises'
import { constants, type Stats } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { isMissing, releaseProfileDirectory } from './profileStorage.ts'

async function entry(file: string): Promise<Stats | undefined> {
  try {
    const info = await lstat(file)
    if (info.isSymbolicLink() || path.relative(file, await realpath(file)) ||
        (!info.isDirectory() && (!info.isFile() || info.nlink !== 1))) {
      throw new Error('Unsafe profile entry.')
    }
    return info
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

async function directory(file: string) {
  const info = await entry(file)
  if (info && !info.isDirectory()) throw new Error('Invalid profile directory.')
  return info
}

async function regularFile(file: string) {
  const info = await entry(file)
  if (info && !info.isFile()) throw new Error('Invalid profile file.')
  return info
}

async function copyRegular(source: string, target: string) {
  const info = await regularFile(source)
  if (!info) return
  await copyFile(source, target, constants.COPYFILE_EXCL)
  const after = await regularFile(source)
  if (!after || after.ino !== info.ino || after.dev !== info.dev ||
      after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
    throw new Error('Release data changed while being copied. Retry the launch.')
  }
}

async function copyDirectory(source: string, target: string) {
  if (!await directory(source)) return
  await mkdir(target, { mode: 0o700 })
  for (const name of await readdir(source)) {
    const from = path.join(source, name), to = path.join(target, name)
    const info = await entry(from)
    if (!info) throw new Error('Release data changed while being copied. Retry the launch.')
    if (info.isDirectory()) await copyDirectory(from, to)
    else await copyRegular(from, to)
  }
}

async function copyDatabase(source: string, target: string) {
  if (!await regularFile(source)) return
  for (const suffix of ['-wal', '-shm', '-journal']) await regularFile(source + suffix)
  // SQLite's online backup includes committed WAL pages without copying a live
  // database file or stealing its lock. All updates below affect the clone only.
  const release = new DatabaseSync(source, { readOnly: true })
  try {
    release.exec('PRAGMA busy_timeout=1500')
    await backup(release, target)
  } finally {
    release.close()
  }
  const clone = new DatabaseSync(target)
  try {
    const hasTable = (name: string) => !!clone.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
    clone.exec('BEGIN IMMEDIATE')
    if (hasTable('turns')) clone.prepare("UPDATE turns SET status='cancelled',finished_at=?,owner_pid=0 WHERE status='running'").run(Date.now())
    if (hasTable('code_mutations')) clone.exec("UPDATE code_mutations SET state='uncertain' WHERE state='started'")
    if (hasTable('code_reverts')) {
      // Never continue a release process's in-flight filesystem journal.
      clone.exec("DELETE FROM code_reverts WHERE state<>'preview' OR inflight IS NOT NULL; UPDATE code_reverts SET owner_pid=0")
    }
    clone.exec('COMMIT')
  } finally {
    clone.close()
  }
}

/** Electron async safeStorage encryption is scoped to the Chromium profile.
 * Never copy release ciphertext or its encryption keys. Keep the existing
 * development account and MCP configuration opaque and independent. */
async function keepDevelopmentProviders(dev: string, stage: string) {
  const source = path.join(dev, 'ai'), dest = path.join(stage, 'ai')
  if (!await directory(source)) return
  await mkdir(dest, { mode: 0o700 })
  for (const name of ['chatgpt.enc', 'mcp.enc']) {
    await copyRegular(path.join(source, name), path.join(dest, name))
  }
}
/** Called once after the development instance lock, before any stores open.
 * Stage a complete snapshot, then publish by rename; never write to release. */
export async function refreshDevelopmentSnapshot(home: string) {
  const root = await releaseProfileDirectory(home, true)
  const dev = path.join(root, 'dev')
  const hadDev = !!await directory(dev)
  const stage = await mkdtemp(path.join(root, '.dev-snapshot-'))
  const retired = path.join(root, '.dev-retired-' + randomUUID())
  let movedOld = false, published = false
  try {
    for (const name of ['settings.json', 'projects.json', 'workspace-state.json']) {
      await copyRegular(path.join(root, name), path.join(stage, name))
    }
    await copyDatabase(path.join(root, 'chats.sqlite'), path.join(stage, 'chats.sqlite'))
    for (const name of ['attachments', 'chat-read-images', 'skills']) {
      await copyDirectory(path.join(root, name), path.join(stage, name))
    }
    await keepDevelopmentProviders(dev, stage)
    if (root !== await releaseProfileDirectory(home, false)) throw new Error('Profile location changed.')
    if (hadDev) {
      if (!await directory(dev)) throw new Error('Development profile changed.')
      await rename(dev, retired)
      movedOld = true
    }
    await rename(stage, dev)
    published = true
  } catch (error) {
    if (movedOld) await rename(retired, dev)
    throw error
  } finally {
    // Only delete the directories created/renamed by this call. Node rm does
    // not traverse symbolic links; never recurse into the installed profile.
    if (!published) await rm(stage, { recursive: true, force: true }).catch(() => undefined)
    if (published && movedOld) await rm(retired, { recursive: true, force: true }).catch(() => undefined)
  }
}
