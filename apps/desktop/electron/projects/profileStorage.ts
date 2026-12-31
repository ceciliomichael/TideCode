import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { developmentProfile } from './profileMode.ts'

type ProfileFile = 'projects.json' | 'workspace-state.json' | 'settings.json'
type ProtectedProfileFile = 'chatgpt.enc' | 'mcp.enc'
type ProfileSubdirectory = 'ai' | 'skills'
const protectedFileLimit = 64 * 1024 * 1024

export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

function invalidProfileLocation() {
  return new Error('Invalid TideCode V2 profile location or file.')
}

export async function profileDirectory(home: string, create: boolean) {
  const root = await releaseProfileDirectory(home, create)
  return developmentProfile ? checkedDirectory(path.join(root, 'dev'), create) : root
}

export async function releaseProfileDirectory(home: string, create: boolean) {
  return checkedDirectory(path.join(await realpath(home), '.tidecode'), create)
}

async function checkedDirectory(directory: string, create: boolean) {
  if (create) {
    await mkdir(directory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
  }
  const info = await lstat(directory)
  if (!info.isDirectory() || info.isSymbolicLink() || path.relative(directory, await realpath(directory)) !== '') {
    throw invalidProfileLocation()
  }
  return directory
}

export async function profileSubdirectory(home: string, name: ProfileSubdirectory, create: boolean) {
  return checkedDirectory(path.join(await profileDirectory(home, create), name), create)
}

async function profileFile(directory: string, name: ProfileFile | ProtectedProfileFile, limit: number) {
  const file = path.join(directory, name)
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.nlink > 1 || info.size > limit ||
        path.relative(file, await realpath(file)) !== '') throw invalidProfileLocation()
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  return file
}

async function readProfileBytes(directory: () => Promise<string>, name: ProfileFile | ProtectedProfileFile, limit: number) {
  try {
    const file = await profileFile(await directory(), name, limit)
    const handle = await open(file, 'r')
    try {
      const info = await handle.stat()
      const current = await lstat(file)
      if (!info.isFile() || !current.isFile() || current.isSymbolicLink() || current.nlink > 1 ||
          info.ino !== current.ino || info.dev !== current.dev || info.size > limit) throw invalidProfileLocation()
      const buffer = Buffer.alloc(info.size + 1)
      let size = 0
      while (size < buffer.length) {
        const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size)
        if (!bytesRead) break
        size += bytesRead
      }
      if (size !== info.size || file !== await profileFile(await directory(), name, limit)) throw invalidProfileLocation()
      return buffer.subarray(0, size)
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

export async function readProfileFile(home: string, name: ProfileFile, limit: number) {
  const bytes = await readProfileBytes(() => profileDirectory(home, false), name, limit)
  return bytes?.toString('utf8') ?? null
}

async function writeProfileBytes(resolveDirectory: (create: boolean) => Promise<string>, name: ProfileFile | ProtectedProfileFile, limit: number, contents: string | Buffer) {
  if (Buffer.byteLength(contents) > limit) throw invalidProfileLocation()
  const directory = await resolveDirectory(true)
  const file = await profileFile(directory, name, limit)
  const temporary = path.join(directory, name + '-' + randomUUID() + '.tmp')
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(contents, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    if (directory !== await resolveDirectory(false)) throw invalidProfileLocation()
    await profileFile(directory, name, limit)
    await rename(temporary, file)
  } finally {
    await unlink(temporary).catch(() => undefined)
  }
}

export async function writeProfileFile(home: string, name: ProfileFile, limit: number, contents: string) {
  return writeProfileBytes(create => profileDirectory(home, create), name, limit, contents)
}

export async function readProtectedProfileFile(home: string, name: ProtectedProfileFile) {
  return readProfileBytes(() => profileSubdirectory(home, 'ai', false), name, protectedFileLimit)
}

export async function writeProtectedProfileFile(home: string, name: ProtectedProfileFile, contents: Buffer) {
  return writeProfileBytes(create => profileSubdirectory(home, 'ai', create), name, protectedFileLimit, contents)
}
