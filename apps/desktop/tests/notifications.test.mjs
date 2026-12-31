import test from 'node:test'
import assert from 'node:assert/strict'
import { createNotificationStore } from '../src/shared/notifications.ts'

test('notification feed counts unread, deduplicates bursts, preserves severity and scope, and has bounded history', () => {
  let time = 1000
  const store = createNotificationStore(() => time, 3)
  let calls = 0
  const unsubscribe = store.subscribe(() => calls++)
  const item = { source: 'Files', severity: 'warning', message: 'Save failed', scope: 'a' }
  store.publish(item)
  assert.equal(store.getSnapshot()[0].unread, true)
  const original = store.getSnapshot()[0]
  time += 1
  store.publish(item)
  assert.equal(store.getSnapshot()[0].id, original.id)
  assert.equal(store.getSnapshot()[0].count, 2)
  store.markRead()
  assert.equal(store.getSnapshot()[0].unread, false)
  store.publish({ ...item, scope: 'b' })
  store.publish({ ...item, severity: 'error' })
  assert.equal(store.getSnapshot().length, 3)
  assert.equal(store.getSnapshot()[0].severity, 'error')
  assert.equal(store.getSnapshot().filter(item => item.unread).length, 2)
  time += 6000
  store.publish(item)
  assert.equal(store.getSnapshot().length, 3)
  assert.notEqual(store.getSnapshot()[0].id, original.id)
  assert.equal(store.getSnapshot()[0].count, 1)
  const id = store.getSnapshot()[0].id
  store.dismiss(id)
  assert.equal(store.getSnapshot().length, 2)
  store.publish({ ...item, message: '  ' })
  assert.equal(store.getSnapshot().length, 2)
  store.publish({ ...item, message: 'x'.repeat(8000) })
  assert.equal(store.getSnapshot()[0].message.length, 1200)
  store.clear()
  assert.deepEqual(store.getSnapshot(), [])
  const saved = calls
  unsubscribe()
  store.publish(item)
  assert.equal(calls, saved)
})
