import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, rename, writeFile, realpath, symlink } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { inspectProjectFiles } from '../electron/projects/projectFilesystem.ts'

test('metadata inspection distinguishes missing paths from unreadable or linked paths and unavailable roots', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'tidecode-presence-'))
  const root = path.join(fixture, 'project'), outside = path.join(fixture, 'outside')
  try {
    await mkdir(root); await mkdir(outside)
    await mkdir(path.join(root, 'folder'))
    await writeFile(path.join(root, 'folder', 'existing.txt'), Buffer.from([0, 10, 255]))
    await writeFile(path.join(outside, 'outside.txt'), 'outside')
    await symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    const canonical = await realpath(root)
    const result = await inspectProjectFiles(canonical, ['folder/existing.txt', 'folder/gone.txt', 'missing/child.txt', 'linked/outside.txt', 'folder'])
    assert.deepEqual(result, { present: ['folder/existing.txt'], missing: ['folder/gone.txt', 'missing/child.txt', 'folder'] })
    assert.deepEqual(await readFile(path.join(root, 'folder', 'existing.txt')), Buffer.from([0, 10, 255]))
    await assert.rejects(inspectProjectFiles(canonical, ['../outside/outside.txt']))
    await rename(root, root + '-moved')
    await assert.rejects(inspectProjectFiles(canonical, ['folder/existing.txt']), 'An unavailable root must never be interpreted as every file being deleted')
  } finally { await rm(fixture, { recursive: true, force: true }) }
})
