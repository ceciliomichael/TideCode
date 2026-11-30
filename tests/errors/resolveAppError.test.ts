import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveAppError } from '../../src/lib/errors/resolveAppError'

test('explicit sharing conflicts are identified as in-use errors', () => {
  for (const error of [
    { code: 'EBUSY', message: 'EBUSY: resource busy or locked, rename C:\\workspace\\file.txt' },
    { code: 'ETXTBSY', message: 'ETXTBSY: text file busy' },
    new Error('The file is being used by another process'),
    new Error('Sharing violation: C:\\workspace\\file.txt'),
  ]) {
    const feedback = resolveAppError(error, 'file.rename')
    assert.equal(feedback.id, 'filesystem.inUse')
    assert.match(feedback.message, /Close programs/)
    assert.doesNotMatch(feedback.message, /C:\\|EBUSY|ETXTBSY/i)
  }
})

test('ambiguous Windows access errors do not assert missing permissions', () => {
  for (const code of ['EPERM', 'EACCES']) {
    const feedback = resolveAppError(
      new Error(`Error invoking remote method 'workspace:explorer:renameEntry': Error: ${code}: operation not permitted, rename 'C:\\workspace\\file.txt'`),
      'file.rename',
    )
    assert.equal(feedback.id, 'filesystem.permissionDenied')
    assert.equal(feedback.title, 'Item access blocked')
    assert.match(feedback.message, /may be in use or restricted/)
    assert.doesNotMatch(feedback.message, /C:\\|EPERM|EACCES/)
  }
})

test('duplicate names are not mistaken for permission failures', () => {
  const feedback = resolveAppError(
    { code: 'EEXIST', message: 'EEXIST: file already exists, mkdir C:\\workspace\\docs' },
    'folder.create',
  )
  assert.equal(feedback.id, 'folder.nameExists')
})
