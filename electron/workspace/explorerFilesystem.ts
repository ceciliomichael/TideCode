import { constants, promises as fs } from 'node:fs'
import path from 'node:path'

const TRANSIENT_EXPLORER_ERROR_CODES = new Set(['EACCES', 'EBUSY', 'EPERM', 'UNKNOWN'])
const RETRY_DELAYS_MS = [25, 75, 150]
const COPY_BATCH_SIZE = 16

/**
 * Retry short-lived Windows sharing and indexing failures only when the caller
 * can safely repeat the same operation. Permanent access failures still reject.
 */
export async function retryTransientExplorerOperation<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      const delayMs = RETRY_DELAYS_MS[attempt]
      if (!code || !TRANSIENT_EXPLORER_ERROR_CODES.has(code) || delayMs === undefined) {
        throw error
      }

      await new Promise<void>((resolve) => setTimeout(resolve, delayMs))
    }
  }
}

/**
 * Copies regular files and directories without attempting to create Windows
 * symlinks, which can require elevated privileges. Matches explorer imports.
 * Exclusive creation prevents a concurrent copy from replacing an entry.
 */
export async function copyExplorerDirectory(sourcePath: string, targetPath: string): Promise<void> {
  await retryTransientExplorerOperation(() => fs.mkdir(targetPath))
  const entries = await retryTransientExplorerOperation(() => fs.readdir(sourcePath, { withFileTypes: true }))

  for (let index = 0; index < entries.length; index += COPY_BATCH_SIZE) {
    const batch = entries.slice(index, index + COPY_BATCH_SIZE)
    await Promise.all(batch.map(async (entry) => {
      if (entry.isSymbolicLink()) {
        return
      }

      const sourceEntryPath = path.join(sourcePath, entry.name)
      const targetEntryPath = path.join(targetPath, entry.name)
      if (entry.isDirectory()) {
        await copyExplorerDirectory(sourceEntryPath, targetEntryPath)
      } else if (entry.isFile()) {
        await copyExplorerFile(sourceEntryPath, targetEntryPath)
      }
    }))
  }
}

export async function copyExplorerFile(sourcePath: string, targetPath: string): Promise<void> {
  await retryTransientExplorerOperation(() =>
    fs.copyFile(sourcePath, targetPath, constants.COPYFILE_EXCL))
}

/**
 * A failed move to the Recycle Bin must not turn into permanent deletion.
 * Only explicitly disposable directories use the existing removal policy.
 */
export async function removeExplorerEntry(
  targetPath: string,
  isDirectory: boolean,
  isDisposableDirectory: boolean,
  moveToTrash: (targetPath: string) => Promise<void>,
): Promise<void> {
  if (isDirectory && isDisposableDirectory) {
    await fs.rm(targetPath, {
      force: true,
      maxRetries: 3,
      recursive: true,
      retryDelay: 100,
    })
    return
  }

  await moveToTrash(targetPath)
}
