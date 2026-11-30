import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  createWorkspaceEntry,
  importWorkspaceEntry,
  renameWorkspaceEntry,
  transferWorkspaceEntry,
  writeWorkspaceFile,
} from '../../electron/workspace/explorer'
import {
  copyExplorerDirectory,
  removeExplorerEntry,
  retryTransientExplorerOperation,
} from '../../electron/workspace/explorerFilesystem'

async function withWorkspace(run: (workspaceRootPath: string) => Promise<void>) {
  const workspaceRootPath = await fs.mkdtemp(path.join(tmpdir(), 'tidecode-explorer-operations-'))
  try {
    await run(workspaceRootPath)
  } finally {
    await fs.rm(workspaceRootPath, { force: true, recursive: true, maxRetries: 3, retryDelay: 50 })
  }
}

test('internal directory copying and external importing preserve regular nested files', async () => {
  await withWorkspace(async (workspaceRootPath) => {
    await fs.mkdir(path.join(workspaceRootPath, 'folder', 'nested'), { recursive: true })
    await fs.writeFile(path.join(workspaceRootPath, 'folder', 'nested', 'example.txt'), 'example')

    const copied = await transferWorkspaceEntry({
      mode: 'copy',
      relativePath: 'folder',
      targetDirectoryRelativePath: '.',
      workspaceRootPath,
    })
    assert.equal(copied.targetRelativePath, 'folder copy')
    assert.equal(
      await fs.readFile(path.join(workspaceRootPath, 'folder copy', 'nested', 'example.txt'), 'utf8'),
      'example',
    )

    const imported = await importWorkspaceEntry({
      sourcePath: path.join(workspaceRootPath, 'folder'),
      targetDirectoryRelativePath: '.',
      workspaceRootPath,
    })
    assert.equal(imported.targetRelativePath, 'folder copy 2')
    assert.equal(
      await fs.readFile(path.join(workspaceRootPath, 'folder copy 2', 'nested', 'example.txt'), 'utf8'),
      'example',
    )
  })
})

test('directory copy skips symlinks instead of attempting privilege-dependent creation', async (t) => {
  await withWorkspace(async (workspaceRootPath) => {
    const sourcePath = path.join(workspaceRootPath, 'source')
    const destinationPath = path.join(workspaceRootPath, 'destination')
    await fs.mkdir(sourcePath)
    await fs.writeFile(path.join(sourcePath, 'regular.txt'), 'regular')

    const linkName = process.platform === 'win32' ? 'junction' : 'link.txt'
    try {
      if (process.platform === 'win32') {
        const linkedDirectory = path.join(sourcePath, 'linked-directory')
        await fs.mkdir(linkedDirectory)
        await fs.symlink(linkedDirectory, path.join(sourcePath, linkName), 'junction')
      } else {
        await fs.symlink('regular.txt', path.join(sourcePath, linkName), 'file')
      }
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        t.skip('This filesystem cannot create a link fixture')
        return
      }
      throw error
    }

    await copyExplorerDirectory(sourcePath, destinationPath)
    assert.equal(await fs.readFile(path.join(destinationPath, 'regular.txt'), 'utf8'), 'regular')
    await assert.rejects(fs.lstat(path.join(destinationPath, linkName)), { code: 'ENOENT' })
    assert.equal((await fs.lstat(path.join(sourcePath, linkName))).isSymbolicLink(), true)
  })
})

test('create, rename, and write continue to work for ordinary workspace entries', async () => {
  await withWorkspace(async (workspaceRootPath) => {
    await createWorkspaceEntry({ relativePath: 'docs', isDirectory: true, workspaceRootPath })
    await createWorkspaceEntry({ relativePath: path.join('docs', 'draft.txt'), isDirectory: false, workspaceRootPath })
    await writeWorkspaceFile({ relativePath: path.join('docs', 'draft.txt'), content: 'draft', workspaceRootPath })
    await renameWorkspaceEntry({
      relativePath: path.join('docs', 'draft.txt'),
      nextRelativePath: path.join('docs', 'final.txt'),
      workspaceRootPath,
    })
    assert.equal(await fs.readFile(path.join(workspaceRootPath, 'docs', 'final.txt'), 'utf8'), 'draft')
    await assert.rejects(fs.stat(path.join(workspaceRootPath, 'docs', 'draft.txt')), { code: 'ENOENT' })
  })
})

test('explorer rename recovers when Windows initially rejects a file in use', async (t) => {
  await withWorkspace(async (workspaceRootPath) => {
    const sourcePath = path.join(workspaceRootPath, 'first.txt')
    const nextPath = path.join(workspaceRootPath, 'second.txt')
    await fs.writeFile(sourcePath, 'preserved')

    const originalRename = fs.rename.bind(fs)
    let attempts = 0
    t.mock.method(fs, 'rename', async (fromPath, toPath) => {
      if (String(fromPath) === sourcePath && String(toPath) === nextPath) {
        attempts += 1
        if (attempts === 1) {
          throw Object.assign(new Error('temporarily locked'), { code: 'EPERM' })
        }
      }
      return originalRename(fromPath, toPath)
    })

    await renameWorkspaceEntry({
      relativePath: 'first.txt',
      nextRelativePath: 'second.txt',
      workspaceRootPath,
    })
    assert.equal(attempts, 2)
    assert.equal(await fs.readFile(nextPath, 'utf8'), 'preserved')
    await assert.rejects(fs.stat(sourcePath), { code: 'ENOENT' })
  })
})

test('temporary file sharing errors are retried, but permanent failures remain visible', async () => {
  let attempts = 0
  const result = await retryTransientExplorerOperation(async () => {
    attempts += 1
    if (attempts <= 2) {
      throw Object.assign(new Error('temporarily in use'), { code: 'EPERM' })
    }
    return 'recovered'
  })
  assert.equal(result, 'recovered')
  assert.equal(attempts, 3)

  let forbiddenAttempts = 0
  await assert.rejects(
    retryTransientExplorerOperation(async () => {
      forbiddenAttempts += 1
      throw Object.assign(new Error('blocked'), { code: 'EACCES' })
    }),
    { code: 'EACCES' },
  )
  assert.equal(forbiddenAttempts, 4)

  let collisionAttempts = 0
  await assert.rejects(
    retryTransientExplorerOperation(async () => {
      collisionAttempts += 1
      throw Object.assign(new Error('already exists'), { code: 'EEXIST' })
    }),
    { code: 'EEXIST' },
  )
  assert.equal(collisionAttempts, 1)
})

test('failed Recycle Bin operations preserve the original entry', async () => {
  await withWorkspace(async (workspaceRootPath) => {
    const targetPath = path.join(workspaceRootPath, 'important.txt')
    await fs.writeFile(targetPath, 'keep me')

    await assert.rejects(
      removeExplorerEntry(targetPath, false, false, async () => {
        throw Object.assign(new Error('Recycle Bin unavailable'), { code: 'EPERM' })
      }),
      { code: 'EPERM' },
    )
    assert.equal(await fs.readFile(targetPath, 'utf8'), 'keep me')
  })
})

test('explicitly disposable directories still use their existing removal policy', async () => {
  await withWorkspace(async (workspaceRootPath) => {
    const targetPath = path.join(workspaceRootPath, 'build')
    await fs.mkdir(targetPath)
    await fs.writeFile(path.join(targetPath, 'generated.txt'), 'generated')
    let trashed = false

    await removeExplorerEntry(targetPath, true, true, async () => {
      trashed = true
    })

    assert.equal(trashed, false)
    await assert.rejects(fs.stat(targetPath), { code: 'ENOENT' })
  })
})
