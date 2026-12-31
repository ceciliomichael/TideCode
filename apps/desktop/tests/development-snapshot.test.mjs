import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { refreshDevelopmentSnapshot } from '../electron/projects/developmentSnapshot.ts'

test('every dev launch replaces old data from a live WAL database without modifying release', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'tidecode-snapshot-'))
  const root = path.join(home, '.tidecode'), dev = path.join(root, 'dev')
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(path.join(root, 'skills', 'example'), { recursive: true })
  await mkdir(path.join(root, 'attachments', 'fixture'), { recursive: true })
  await mkdir(path.join(root, 'ai'), { recursive: true })
  await mkdir(path.join(dev, 'ai'), { recursive: true })
  await writeFile(path.join(root, 'settings.json'), 'release settings')
  await writeFile(path.join(root, 'projects.json'), 'release projects')
  await writeFile(path.join(root, 'workspace-state.json'), 'release workspace')
  await writeFile(path.join(root, 'attachments', 'fixture', 'image.png'), 'image fixture')
  await writeFile(path.join(root, 'skills', 'example', 'SKILL.md'), 'skill fixture')
  await writeFile(path.join(root, 'ai', 'chatgpt.enc'), 'release credential ciphertext')
  await writeFile(path.join(root, 'ai', 'mcp.enc'), 'encrypted MCP fixture')
  await writeFile(path.join(dev, 'ai', 'chatgpt.enc'), 'dev credential ciphertext')
  await writeFile(path.join(dev, 'ai', 'mcp.enc'), 'dev MCP ciphertext')
  await writeFile(path.join(dev, 'dev-only.txt'), 'discard me')
  await mkdir(path.join(root, 'legacy-unrelated'))
  const source = new DatabaseSync(path.join(root, 'chats.sqlite'))
  try {
    source.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE turns(id INTEGER PRIMARY KEY,status TEXT,finished_at INTEGER,owner_pid INTEGER); CREATE TABLE code_mutations(state TEXT); CREATE TABLE code_reverts(state TEXT,inflight TEXT,owner_pid INTEGER); INSERT INTO turns VALUES(1,'running',NULL,123),(2,'completed',1,123); INSERT INTO code_mutations VALUES('started'),('applied'); INSERT INTO code_reverts VALUES('preview',NULL,123),('redoing','pending',123)")
    await refreshDevelopmentSnapshot(home)
    assert.equal(await readFile(path.join(dev, 'settings.json'),'utf8'), 'release settings')
    assert.equal(await readFile(path.join(dev, 'projects.json'),'utf8'), 'release projects')
    assert.equal(await readFile(path.join(dev, 'workspace-state.json'),'utf8'), 'release workspace')
    assert.equal(await readFile(path.join(dev, 'skills', 'example', 'SKILL.md'),'utf8'), 'skill fixture')
    assert.equal(await readFile(path.join(dev, 'attachments', 'fixture', 'image.png'),'utf8'), 'image fixture')
    assert.equal(await readFile(path.join(dev, 'ai', 'mcp.enc'),'utf8'), 'dev MCP ciphertext')
    assert.equal(await readFile(path.join(dev, 'ai', 'chatgpt.enc'),'utf8'), 'dev credential ciphertext')
    assert.equal(await readFile(path.join(root, 'ai', 'chatgpt.enc'),'utf8'), 'release credential ciphertext')
    assert.ok(!(await readdir(dev)).includes('dev-only.txt'))
    assert.ok(!(await readdir(dev)).includes('legacy-unrelated'))
    const clone = new DatabaseSync(path.join(dev, 'chats.sqlite'))
    try {
      assert.equal(clone.prepare('SELECT status FROM turns WHERE id=1').get().status, 'cancelled')
      assert.deepEqual(clone.prepare('SELECT state FROM code_mutations ORDER BY rowid').all().map(x=>x.state), ['uncertain','applied'])
      assert.deepEqual(clone.prepare('SELECT state FROM code_reverts').all().map(x=>x.state), ['preview'])
      clone.exec("INSERT INTO turns VALUES(3,'completed',1,123)")
    } finally { clone.close() }
    assert.equal(source.prepare('SELECT status FROM turns WHERE id=1').get().status, 'running')
    assert.equal(source.prepare('SELECT COUNT(*) AS n FROM turns').get().n, 2)
    source.exec("INSERT INTO turns VALUES(4,'completed',1,123)")
    await writeFile(path.join(dev, 'settings.json'), 'dev edits')
    await writeFile(path.join(root, 'settings.json'), 'new release settings')
    await refreshDevelopmentSnapshot(home)
    assert.equal(await readFile(path.join(dev, 'settings.json'),'utf8'), 'new release settings')
    assert.equal(await readFile(path.join(root, 'settings.json'),'utf8'), 'new release settings')
    const second = new DatabaseSync(path.join(dev, 'chats.sqlite'), { readOnly: true })
    try { assert.deepEqual(second.prepare('SELECT id FROM turns ORDER BY id').all().map(row=>row.id), [1,2,4]) }
    finally { second.close() }
    assert.ok(!(await readdir(root)).some(name=>name.startsWith('.dev-')))
    // Reject an unsafe source and leave the last known dev snapshot intact.
    const external = path.join(home, 'external')
    await mkdir(external)
    await symlink(external, path.join(root,'skills','unsafe'), 'junction')
    await assert.rejects(refreshDevelopmentSnapshot(home), /Unsafe profile entry/)
    assert.equal(await readFile(path.join(dev,'settings.json'),'utf8'),'new release settings')
    assert.ok(!(await readdir(root)).some(name=>name.startsWith('.dev-')))
  } finally { source.close() }
})
