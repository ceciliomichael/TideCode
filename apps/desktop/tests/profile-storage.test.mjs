import test from 'node:test'
import assert from 'node:assert/strict'
import { access, link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { profileDirectory, profileSubdirectory, readProfileFile, writeProfileFile, readProtectedProfileFile, writeProtectedProfileFile } from '../electron/projects/profileStorage.ts'

async function fixture(t) {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(path.join(parent, 'tidecode-profile-test-'))
  t.after(async () => {
    assert.equal(path.dirname(await realpath(root)), parent)
    assert.ok(path.basename(root).startsWith('tidecode-profile-test-'))
    await rm(root, { recursive: true, force: true })
  })
  const home = path.join(root, 'home'), outside = path.join(root, 'outside')
  await mkdir(home); await mkdir(outside)
  return { home, outside, profile: path.join(home, '.tidecode') }
}

test('uses the direct root and neither migrates nor modifies older profile files', async t => {
  const { home, profile } = await fixture(t)
  const previous = path.join(profile, 'v2')
  await mkdir(path.join(previous, 'ai'), { recursive: true })
  await writeFile(path.join(previous, 'projects.json'), 'old catalog')
  await writeFile(path.join(previous, 'ai', 'chatgpt.enc'), 'old credentials')
  await mkdir(path.join(profile, 'history'))
  await writeFile(path.join(profile, 'history', 'legacy.json'), 'unrelated history')
  assert.equal(await readProfileFile(home, 'projects.json', 1024), null)
  assert.equal(await readProtectedProfileFile(home, 'chatgpt.enc'), null)
  await writeProfileFile(home, 'projects.json', 1024, 'fresh catalog')
  await writeProtectedProfileFile(home, 'chatgpt.enc', Buffer.from([0, 1, 255]))
  assert.equal(await profileDirectory(home, false), profile)
  assert.equal(await profileSubdirectory(home, 'ai', false), path.join(profile, 'ai'))
  assert.equal(await readProfileFile(home, 'projects.json', 1024), 'fresh catalog')
  assert.deepEqual(await readProtectedProfileFile(home, 'chatgpt.enc'), Buffer.from([0, 1, 255]))
  assert.equal(await readFile(path.join(previous, 'projects.json'), 'utf8'), 'old catalog')
  assert.equal(await readFile(path.join(previous, 'ai', 'chatgpt.enc'), 'utf8'), 'old credentials')
  assert.equal(await readFile(path.join(profile, 'history', 'legacy.json'), 'utf8'), 'unrelated history')
})

test('rejects a linked profile root before reading or writing any data', async t => {
  const { home, outside, profile } = await fixture(t)
  await symlink(outside, profile, process.platform === 'win32' ? 'junction' : 'dir')
  await writeFile(path.join(outside, 'projects.json'), 'outside catalog')
  await assert.rejects(readProfileFile(home, 'projects.json', 1024), /Invalid TideCode/)
  await assert.rejects(writeProfileFile(home, 'projects.json', 1024, 'new'), /Invalid TideCode/)
  await assert.rejects(writeProtectedProfileFile(home, 'mcp.enc', Buffer.from('new')), /Invalid TideCode/)
  assert.equal(await readFile(path.join(outside, 'projects.json'), 'utf8'), 'outside catalog')
  await assert.rejects(access(path.join(outside, 'ai')))
})

test('rejects a linked AI subdirectory and hard-linked protected files', async t => {
  const { home, outside, profile } = await fixture(t)
  await mkdir(profile)
  const ai = path.join(profile, 'ai')
  await writeFile(path.join(outside, 'mcp.enc'), 'outside bytes')
  await symlink(outside, ai, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(readProtectedProfileFile(home, 'mcp.enc'), /Invalid TideCode/)
  await assert.rejects(writeProtectedProfileFile(home, 'mcp.enc', Buffer.from('new')), /Invalid TideCode/)
  await rm(ai)
  await mkdir(ai)
  await link(path.join(outside, 'mcp.enc'), path.join(ai, 'mcp.enc'))
  await assert.rejects(readProtectedProfileFile(home, 'mcp.enc'), /Invalid TideCode/)
  await assert.rejects(writeProtectedProfileFile(home, 'mcp.enc', Buffer.from('new')), /Invalid TideCode/)
  assert.equal(await readFile(path.join(outside, 'mcp.enc'), 'utf8'), 'outside bytes')
})
