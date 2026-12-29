import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatDiffSnapshot } from '../src/components/chat/chatDiffSnapshot.ts'

test('inactive large diff compacts and reloads exact historical text, independent of disk', async () => {
  const file = { filename: 'C:/folder/file.txt', oldContent: 'abc💡\r\nline\r'.repeat(25000)+'\ud800', newContent: 'new text\nline\n'.repeat(25000)+'\udfff', status: 'modified', startLineNumber: 2 }
  const snapshot = new ChatDiffSnapshot(file)
  const before = snapshot.storedBytes
  const [a,b] = [snapshot.compact(),snapshot.compact()]
  assert.equal(a,b)
  assert.deepEqual(await snapshot.read(),file)
  await a
  assert.equal(snapshot.current(),undefined)
  assert.ok(snapshot.storedBytes < before/10)
  assert.deepEqual(await snapshot.read(),file)
  assert.deepEqual(await snapshot.read(),file)
  assert.equal(snapshot.filename,file.filename)
})
test('small snapshots do not pay compression or reload overhead', async () => {
  const file={filename:'a.txt',oldContent:'old',newContent:'new'}
  const snapshot=new ChatDiffSnapshot(file)
  await snapshot.compact()
  assert.equal(snapshot.current(),file)
  assert.equal(await snapshot.read(),file)
})
