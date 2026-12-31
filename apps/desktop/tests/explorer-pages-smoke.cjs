// Read-only listing tests against disposable native folders; never touch a user repository.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { registerHooks } = require('node:module')
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !path.extname(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { readProjectDirectory, hideActiveSaveStage } = require('../electron/projects/projectFilesystem.ts')
const temp = fs.realpathSync(os.tmpdir())
const root = fs.mkdtempSync(path.join(temp, 'tidecode-explorer-pages-'))
const sizes = []
async function main() {
  const expected = Array.from({ length: 2100 }, (_, i) => 'file-' + String(i).padStart(4, '0') + '.txt')
  for (const file of expected.toReversed()) fs.writeFileSync(path.join(root, file), '')
  const nested = path.join(root, 'nested')
  fs.mkdirSync(nested)
  fs.writeFileSync(path.join(nested, 'unopened.txt'), '')
  fs.symlinkSync(nested, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  const hidden = path.join(root, 'temporary-save-stage')
  fs.writeFileSync(hidden, '')
  const release = hideActiveSaveStage(hidden)
  try {
    const started = performance.now()
    let page = await readProjectDirectory(root, ''), all = [], cursor
    const initialMs = performance.now() - started
    while (true) {
      assert.ok(page.entries.length <= 512)
      sizes.push(page.entries.length)
      all.push(...page.entries.map(entry => entry.name))
      if (!page.limited) break
      cursor = page.entries.at(-1)
      page = await readProjectDirectory(root, '', cursor)
    }
    assert.deepEqual(all, ['nested', ...expected])
    assert.deepEqual(sizes, [512, 512, 512, 512, 53])
    console.log('2,100 files + one folder: ' + sizes.join(', ') + ' names/page; first ' + initialMs.toFixed(1) + ' ms; all ' + (performance.now() - started).toFixed(1) + ' ms')
    fs.unlinkSync(path.join(root, expected.at(-1)))
    fs.writeFileSync(path.join(root, 'z-new.txt'), '')
    page = await readProjectDirectory(root, '', cursor)
    assert.equal(page.entries.at(-1).name, 'z-new.txt')
    assert.ok(!page.entries.some(entry => entry.name === expected.at(-1)))
    await assert.rejects(() => readProjectDirectory(root, '../'))
    await assert.rejects(() => readProjectDirectory(root, 'linked'))
    await assert.rejects(() => readProjectDirectory(root, '', { kind: 'file', name: '../' }))
    assert.deepEqual((await readProjectDirectory(root, 'nested')).entries, [{ name: 'unopened.txt', kind: 'file' }])
    console.log('PASS: sorted pages, all entries exactly once, external edits, no child contents, hidden stages, guarded links and cursors.')
  } finally { release() }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => {
  const target = fs.realpathSync(root)
  if (path.dirname(target) === temp && path.basename(target).startsWith('tidecode-explorer-pages-')) fs.rmSync(target, { recursive: true, force: true })
})
