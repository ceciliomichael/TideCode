import test from 'node:test'
import assert from 'node:assert/strict'
import { chatModelPreference, normalizeTaskModelSelection } from '../src/shared/chatModelPreference.ts'

const models = [
  { id: 'same', profileId: 'a', value: 'a:same', defaultEffort: 'low' },
  { id: 'same', profileId: 'b', value: 'b:same', defaultEffort: 'medium' },
  { id: 'other', profileId: 'b', value: 'b:other', defaultEffort: 'high' },
]
const last = { model: 'a:same', effort: 'low' }
const configured = { profileId: 'b', modelId: 'same', effort: 'max' }

test('default preference is provider-specific, wins over the last selection on new conversations, and respects a draft override', () => {
  const first = chatModelPreference(models, last, undefined, configured, undefined, undefined)
  assert.equal(first.preferred, models[1])
  assert.deepEqual(first.chosen, { model: 'b:same', effort: 'max' })
  const override = { model: 'b:other', effort: 'high' }
  assert.equal(chatModelPreference(models, last, override, configured, undefined, undefined).preferred, models[2])
  assert.equal(chatModelPreference(models, override, undefined, configured, undefined, undefined).preferred, models[1], 'another new draft returns to default')
})

test('existing thread follows its own last model rather than transferring to the configured provider', () => {
  const bound = chatModelPreference(models, { model: 'b:same', effort: 'medium' }, undefined, configured, 'a', 'same')
  assert.equal(bound.preferred, models[0])
  assert.deepEqual(bound.chosen, { model: 'a:same', effort: 'low' })
  assert.equal(chatModelPreference(models, last, undefined, configured, 'b', 'other').preferred, models[2])
  assert.equal(chatModelPreference(models, last, { model: 'b:same', effort: 'max' }, configured, 'a', 'same').preferred, models[1], 'explicit provider switch remains possible')
})

test('clear and unavailable defaults keep the existing selection fallback; malformed settings are discarded', () => {
  assert.equal(chatModelPreference(models, last, undefined, null, undefined, undefined).preferred, models[0])
  const unavailable = chatModelPreference([models[0]], last, undefined, configured, undefined, undefined)
  assert.equal(unavailable.preferred, models[0])
  assert.equal(unavailable.waitingForDefault, true)
  assert.deepEqual(normalizeTaskModelSelection(configured), configured)
  for (const invalid of [undefined, null, {}, { ...configured, profileId: '' }, { ...configured, modelId: 'x'.repeat(257) }, { ...configured, effort: 1 }]) assert.equal(normalizeTaskModelSelection(invalid), null)
})
