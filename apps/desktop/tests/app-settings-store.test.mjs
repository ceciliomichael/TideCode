import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createAppSettingsStore } from '../electron/projects/appSettingsStore.ts'
import { defaultAppSettings, normalizeAppSettings } from '../src/shared/appSettings.ts'

async function fixture(t) {
  const parent = await realpath(tmpdir())
  const home = await mkdtemp(path.join(parent, 'tidecode-settings-'))
  t.after(async () => {
    assert.equal(path.dirname(await realpath(home)), parent)
    assert.ok(path.basename(home).startsWith('tidecode-settings-'))
    await rm(home, { recursive: true, force: true })
  })
  return { home, profile: path.join(home, '.tidecode'), file: path.join(home, '.tidecode', 'settings.json') }
}

test('creates fresh direct profile defaults and leaves prior and unrelated files alone', async t => {
  const { home, profile, file } = await fixture(t)
  await mkdir(path.join(profile, 'v2'), { recursive:true })
  await writeFile(path.join(profile, 'v2', 'settings.json'), '{"version":1,"appearance":"dark"}')
  await writeFile(path.join(profile, 'projects.json'), 'existing catalog')
  const store = createAppSettingsStore(home)
  assert.deepEqual(await store.read(), defaultAppSettings)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version:1, ...defaultAppSettings })
  assert.equal(await readFile(path.join(profile, 'projects.json'), 'utf8'), 'existing catalog')
  assert.equal(await readFile(path.join(profile, 'v2', 'settings.json'), 'utf8'), '{"version":1,"appearance":"dark"}')
})

test('rapid settings changes serialize, reload and preserve deliberate selections', async t => {
  const { home, file } = await fixture(t)
  const store = createAppSettingsStore(home)
  const settings = await store.read()
  const model = { profileId:'fixture', modelId:'summary', effort:'medium' }
  const first = { ...settings, appearance:'dark', editorWordWrap:false }
  const final = { ...first, defaultChatModel:model, gitTaskModel:model, contextCompaction:{ ...settings.contextCompaction, model, thresholdMode:'tokens', thresholdTokens:8192, retainTokens:512 } }
  const pending = [store.write(first), store.write(final)]
  const observed = store.read()
  await store.flush()
  await Promise.all(pending)
  assert.deepEqual(await observed, final)
  assert.deepEqual(await createAppSettingsStore(home).read(), final)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version:1, ...final })
})

test('rejects malformed and future settings without overwriting', async t => {
  const { home, profile, file } = await fixture(t)
  await mkdir(profile)
  for (const bad of ['not JSON', '{"version":2,"appearance":"dark"}']) {
    await writeFile(file, bad)
    const store = createAppSettingsStore(home)
    await assert.rejects(store.read())
    await assert.rejects(store.write(defaultAppSettings))
    await store.flush()
    assert.equal(await readFile(file, 'utf8'), bad)
  }
})

test('normalizes persisted settings and discards unexpected properties', () => {
  const normalized = normalizeAppSettings({ appearance:'bad', chatModelSelection:{model:'x'.repeat(257)}, gitTaskModel:{profileId:7}, contextCompaction:{thresholdMode:'tokens', thresholdTokens:-5}, editorWordWrap:false, debugShowDiscovery:true, unexpected:'ignored' })
  assert.deepEqual(normalized, { ...defaultAppSettings, editorWordWrap:false, debugShowDiscovery:true, contextCompaction:{ ...defaultAppSettings.contextCompaction, thresholdMode:'tokens' } })
})
