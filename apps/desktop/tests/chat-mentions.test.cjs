const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { registerHooks } = require('node:module')
registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !path.extname(specifier) ? specifier + '.ts' : specifier, context)
} })
const { chooseMention, mentionTrigger, nativeDraftEdit, messageWithFilePaths, insertAttachmentMentions } = require('../src/shared/composerMentions.ts')
const { createMentionFileFinder } = require('../electron/projects/projectMentionFiles.ts')
const plain = text => ({ text, mentions: [] })

test('only a standalone @ near the caret is a trigger; names with spaces and Unicode work', () => {
  assert.equal(mentionTrigger(plain('dev@example.test'), 16), null)
  assert.equal(mentionTrigger(plain('x @line\nnext'), 12), null)
  assert.equal(mentionTrigger(plain('x@'), 1), null)
  assert.equal(mentionTrigger(plain('@' + 'a'.repeat(257)), 258), null)
  assert.deepEqual(mentionTrigger(plain('😄 @src/猫 doc'), 13), { start: 3, query: 'src/猫 doc' })
})

test('only selected occurrences bind, moving with edits; duplicate leaf names send exact distinct paths', () => {
  const before = 'raw @cat.ts then @ca'
  const first = chooseMention(plain(before), before.lastIndexOf('@'), before.length, 'lib/cat.ts')
  assert.equal(first.draft.text, 'raw @cat.ts then @cat.ts ')
  assert.equal(mentionTrigger(first.draft, first.caret), null)
  assert.equal(first.draft.mentions.length, 1)
  const padded = nativeDraftEdit(first.draft, '😄 ' + first.draft.text + '', 3)
  assert.equal(padded.mentions[0].start, before.lastIndexOf('@') + 3)
  const q = nativeDraftEdit(padded, padded.text + '@ca', padded.text.length + 3)
  const second = chooseMention(q, padded.text.length, q.text.length, 'other/cat.ts').draft
  assert.match(second.text, /@other\/cat\.ts $/)
  assert.deepEqual(second.mentions.map(item=>item.label), ['@lib/cat.ts', '@other/cat.ts'])
  assert.equal(second.mentions.every(item=>second.text.slice(item.start,item.end)===item.label),true)
  assert.equal(chooseMention(q, padded.text.length, q.text.length, 'other/cat.ts').caret,second.text.length)
  assert.equal(messageWithFilePaths(second), '😄 raw @cat.ts then @lib/cat.ts @other/cat.ts ')
  const m = second.mentions[0]
  const revised = nativeDraftEdit(second, second.text.slice(0,m.start+2)+'x'+second.text.slice(m.start+2), m.start+3)
  assert.deepEqual(revised.mentions.map(item=>item.path), ['other/cat.ts'])
  const twin = nativeDraftEdit(first.draft, first.draft.text.slice(0, first.draft.mentions[0].start) + '@cat.ts ' + first.draft.text.slice(first.draft.mentions[0].start), first.draft.mentions[0].start + 8)
  assert.equal(twin.mentions[0].start, first.draft.mentions[0].start + 8)
})

test('lookup ranks real filenames (including images), excludes generated or linked trees and isolates project roots', async t => {
  const temp = await fs.realpath(os.tmpdir()), dir = await fs.mkdtemp(path.join(temp,'tidecode-mention-'))
  t.after(async () => {
    const actual = await fs.realpath(dir)
    assert.equal(path.dirname(actual), temp)
    assert.ok(path.basename(actual).startsWith('tidecode-mention-'))
    await fs.rm(actual,{ recursive:true,force:true })
  })
  const root = path.join(dir,'first'), other = path.join(dir,'other')
  for (const folder of [root,other,path.join(root,'src'),path.join(root,'node_modules')]) await fs.mkdir(folder)
  for (const file of ['prefix-main.md','src/main.md','src/猫 diagram.png','node_modules/main.md','.tidecode-save-yes']) await fs.writeFile(path.join(root,file),'')
  await fs.writeFile(path.join(other,'private.txt'),'')
  await fs.symlink(other,path.join(root,'linked'),process.platform === 'win32' ? 'junction' : 'dir')
  const find = createMentionFileFinder(), signal = new AbortController().signal
  const paths = async (...args) => (await find(...args)).entries.map(item=>item.path)
  assert.deepEqual(await paths(root,'main',signal),['src/main.md','prefix-main.md'])
  assert.deepEqual(await paths(root,'src/猫',signal),['src/猫 diagram.png'])
  const src = await find(root,'src',signal)
  assert.deepEqual(src.entries[0],{path:'src',kind:'directory'})
  const folder = chooseMention(plain('@ne'),0,3,'src/nested','directory').draft
  assert.equal(folder.text,'@nested '); assert.equal(messageWithFilePaths(folder),'@src/nested ')
  assert.equal(folder.mentions[0].kind,'directory')
  assert.deepEqual(await paths(root,'node_modules/main',signal),[])
  assert.deepEqual(await paths(root,'linked/private',signal),[])
  assert.deepEqual(await paths(root,'private',signal),[])
  assert.deepEqual(await paths(other,'private',signal),['private.txt'])
  assert.deepEqual(await paths(root,'not-found',AbortSignal.abort()),[])
  await assert.rejects(find(root,'../secret',signal))
  await assert.rejects(find(root,'/absolute',signal))
  await assert.rejects(find(root,'C:\\outside\\file',signal))
  assert.ok((await find(root,'',signal)).entries.length <= 8)
})

test('attachment aliases serialize once, preserve UTF-16 ranges, and safely share file mention labels', () => {
  const prefix = '📎 review'
  const placed = insertAttachmentMentions(plain(prefix + ' after'), prefix.length, ['@attachments/cat.png','@attachments/dog.png'])
  assert.equal(placed.draft.text, prefix + ' @cat.png @dog.png after')
  assert.equal(messageWithFilePaths(placed.draft), prefix + ' @attachments/cat.png @attachments/dog.png after')
  assert.equal(placed.draft.mentions.every(item => placed.draft.text.slice(item.start,item.end)===item.label),true)
  assert.equal(placed.draft.text.slice(placed.caret),'after')
  const workspace = chooseMention(plain('😄 @ca'),3,6,'src/cat.png').draft
  const both = insertAttachmentMentions(workspace, workspace.text.length, ['@attachments/cat.png']).draft
  assert.deepEqual(both.mentions.map(item=>item.label),['@src/cat.png','@attachments/cat.png'])
  assert.equal(messageWithFilePaths(both),'😄 @src/cat.png @attachments/cat.png ')
  assert.equal(both.mentions.every(item=>both.text.slice(item.start,item.end)===item.label),true)
  // A clicked caret inside a bound token must not split its stored reference.
  const inserted = insertAttachmentMentions(both,both.mentions[0].start+2,['@attachments/test.png']).draft
  assert.equal(messageWithFilePaths(inserted),'😄 @src/cat.png @attachments/test.png @attachments/cat.png ')
  assert.equal(inserted.mentions.every(item=>inserted.text.slice(item.start,item.end)===item.label),true)
})
