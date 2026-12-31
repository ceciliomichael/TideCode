const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { registerHooks } = require('node:module')
registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !path.extname(specifier) ? specifier + '.ts' : specifier, context)
} })
const { absoluteMentionText } = require('../electron/ai/absoluteMentionText.ts')
const { chooseMention, messageWithFilePaths } = require('../src/shared/composerMentions.ts')

test('no project lookup or rewriting for unbound text', async () => {
  const text = 'Please check @file.ts'
  assert.deepEqual(await absoluteMentionText({ text, draft: { text, mentions: [] } }, () => assert.fail('Unexpected lookup')), { text, draft: { text, mentions: [] } })
})

test('absolute text expands selected files and folders from a saved root only', async t => {
  const temp = await fs.realpath(os.tmpdir())
  const dir = await fs.mkdtemp(path.join(temp, 'tidecode-absolute-references-'))
  t.after(async () => {
    const target = await fs.realpath(dir)
    assert.equal(path.dirname(target), temp)
    assert.ok(path.basename(target).startsWith('tidecode-absolute-references-'))
    await fs.rm(target, { recursive: true, force: true })
  })
  const root = path.join(dir, 'project'), foreign = path.join(dir, 'foreign')
  await fs.mkdir(path.join(root, 'src'), { recursive: true })
  await fs.mkdir(foreign)
  await fs.writeFile(path.join(root, 'src', 'some file.ts'), 'private-content')
  await fs.symlink(foreign, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  const first = 'literal @file.ts then @fr'
  const selected = chooseMention({ text: first, mentions: [] }, first.lastIndexOf('@'), first.length, 'src/some file.ts')
  const next = { ...selected.draft, text: selected.draft.text + '@sr' }
  const draft = chooseMention(next, selected.draft.text.length, next.text.length, 'src', 'directory').draft
  const text = messageWithFilePaths(draft).trim()
  const request = { projectId: 'fixture-project', text, draft }
  const resolve = id => { assert.equal(id, 'fixture-project'); return Promise.resolve(root) }
  const output = await absoluteMentionText(request, resolve)
  assert.deepEqual(output.draft, draft)
  assert.equal(output.text, 'literal @file.ts then @' + path.join(root, 'src', 'some file.ts') + ' @' + path.join(root, 'src'))
  assert.ok(!output.text.includes('private-content'))
  await assert.rejects(absoluteMentionText({ ...request, text: 'not the bound draft' }, resolve), /Invalid chat draft/)
  for (const [relative, kind] of [['../foreign', 'directory'], ['linked','directory'], ['src/some file.ts','directory'], ['missing.txt','file']]) {
    const invalid = chooseMention({ text: '@x', mentions: [] }, 0, 2, relative, kind).draft
    await assert.rejects(absoluteMentionText({ ...request, text: messageWithFilePaths(invalid).trim(), draft: invalid }, resolve))
  }
})
