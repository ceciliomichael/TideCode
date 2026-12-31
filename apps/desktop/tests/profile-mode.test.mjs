import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { homedir } from 'node:os'
import { isDevelopmentLaunch } from '../electron/projects/profileMode.ts'
import { protectControlRead, protectedMutationPath } from '../electron/ai/codeMode/locations.ts'
import { excludedSearchDirectory } from '../electron/projects/searchExclusions.ts'

test('only Vite Electron CLI development selects an isolated profile', () => {
  assert.equal(isDevelopmentLaunch(true, 'http://localhost:5173/'), true)
  assert.equal(isDevelopmentLaunch(true, undefined), false)
  assert.equal(isDevelopmentLaunch(false, 'http://localhost:5173/'), false)
  assert.equal(isDevelopmentLaunch(undefined, 'http://localhost:5173/'), false)
})

test('both release and development profiles are protected from file tools and search', () => {
  for (const name of ['.tidecode', path.join('.tidecode', 'dev')]) {
    const root = path.join(homedir(), name)
    assert.throws(() => protectControlRead(path.join(root, 'ai', 'chatgpt.enc')), /control storage/)
    assert.throws(() => protectedMutationPath(root, null), /control storage/)
    assert.throws(() => protectedMutationPath(path.dirname(root), null), /control storage/)
    assert.ok(excludedSearchDirectory('.tidecode'))
  }
})
