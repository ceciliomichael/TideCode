import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TabRetentionScope, tabIdleMilliseconds } from '../src/shared/tabRetention.ts'

test('one idle deadline per resource without a tab count limit', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const scope = new TabRetentionScope(10_000)
  const expired = []
  for (let i = 0; i < 40; i++) scope.idle(String(i), 1, () => expired.push(i))
  t.mock.timers.tick(tabIdleMilliseconds - 10)
  assert.deepEqual(expired, [])
  scope.idle('0', 2, () => expired.push(0)) // render/weight update must not reset expiry
  scope.cancel('1') // active again; no longer expires
  scope.cancel('2') // closed; callback not called
  t.mock.timers.tick(11)
  assert.deepEqual(expired, Array.from({length:40}, (_, i)=>i).filter(i=>i!==1&&i!==2))
  scope.idle('1', 1, () => expired.push(1)) // a fresh leave resets deadline
  t.mock.timers.tick(tabIdleMilliseconds - 1)
  assert.equal(expired.includes(1), false)
  t.mock.timers.tick(1)
  assert.equal(expired.at(-1), 1)
  scope.clear()
})

test('byte pressure evicts the oldest inactive resource, not the selected target', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const scope = new TabRetentionScope(6)
  const evicted = []
  scope.idle('target', 3, () => evicted.push('target'))
  scope.idle('older', 3, () => evicted.push('older'))
  scope.protect('target') // release/acquire can overlap during an editor switch
  scope.idle('departing', 3, () => evicted.push('departing'))
  assert.deepEqual(evicted, ['older'])
  scope.cancel('target')
  scope.protect(undefined)
  t.mock.timers.tick(tabIdleMilliseconds)
  assert.deepEqual(evicted, ['older','departing'])
  scope.clear()
})
