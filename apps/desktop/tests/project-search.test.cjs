const assert = require('node:assert/strict')
const { mkdir, mkdtemp, opendir, readFile, realpath, rm, stat, symlink, utimes, writeFile } = require('node:fs/promises')
const { registerHooks } = require('node:module')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

// Run the same Electron backend directly in Node 24. Resolve its bundler-style relative TS imports.
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context) } catch (error) {
      if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !path.extname(specifier)) {
        return next(specifier + '.ts', context)
      }
      throw error
    }
  },
})
const backend = import('../electron/projects/projectSearch.ts')
const defaults = { regex: false, wholeWord: false, matchCase: false }

async function fixture(t, engine = 'auto') {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(path.join(parent, 'tidecode-search-test-'))
  t.after(async () => {
    assert.equal(path.dirname(await realpath(root)), parent)
    assert.ok(path.basename(root).startsWith('tidecode-search-test-'))
    await rm(root, { recursive: true, force: true })
  })
  return {
    root,
    write: (file, text) => writeFile(path.join(root, file), text),
    search: async (query, options, previous, signal = new AbortController().signal) =>
      (await backend).searchProject(root, query, { ...defaults, ...options }, signal, previous?.misses, engine),
  }
}

test('incremental search reuses only verified negatives; edited, new and deleted files stay current', async t => {
  const { root, write, search } = await fixture(t, 'guarded')
  const padding = 'one ordinary line\r\n'.repeat(900)
  const original = padding + 'abc_000\r\n'
  await write('edited.txt', original)
  await write('unchanged.txt', padding)
  const first = await search('qz_')
  assert.equal(first.results.matches.length, 0)
  assert.equal(first.misses.hashes.size, 2)
  const saved = await stat(path.join(root, 'edited.txt'))
  await write('edited.txt', padding + 'QZ_0000\r\n') // Same byte size; even restore the old write time.
  await utimes(path.join(root, 'edited.txt'), saved.atime, saved.mtime)
  await write('new.txt', 'qz_0000')
  const next = await search('qz_0000', {}, first)
  assert.deepEqual(next.results.matches.map(m => [m.path, m.line, m.column]).sort(), [['edited.txt', 901, 1], ['new.txt', 1, 1]])
  assert.equal(next.results.limited, false)
  assert.equal(next.versions.size, 2)
  assert.equal(next.misses.hashes.size, 1)
  await rm(path.join(root, 'new.txt'))
  assert.deepEqual((await search('QZ_0000', {}, next)).results.matches.map(m => m.path), ['edited.txt'])
})

test('a changed case mode, whole-word constraint or Unicode boundary cannot hide new matches', async t => {
  const { write, search } = await fixture(t)
  await write('example.txt', ' '.repeat(9000) + 'DOGGY\r\n😀\r\nÅ cat\r\n')
  const exact = await search('dog', { matchCase: true })
  assert.equal(exact.results.matches.length, 0)
  const relaxed = await search('dogg', {}, exact)
  assert.equal(relaxed.results.matches[0].match, 'DOGG')
  const whole = await search('dog', { wholeWord: true })
  assert.equal(whole.results.matches.length, 0)
  assert.equal((await search('doggy', {}, whole)).results.matches.length, 1)
  const half = await search('\uD83D')
  assert.equal(half.results.matches.length, 0)
  assert.deepEqual((await search('😀', {}, half)).results.matches.map(m => [m.line, m.column, m.length]), [[2, 1, 2]])
})

test('ordered capped matches, regex captures, exclusions and cancellation survive prefetch', async t => {
  const { root, write, search } = await fixture(t)
  await write('a.txt', 'foo 123\r\nfoo 456\n')
  await write('binary.dat', Buffer.from([0, 102, 111, 111]))
  await mkdir(path.join(root, 'node_modules'))
  await write('node_modules/ignored', 'foo 404')
  await write('.tidecode-save-hidden', 'foo 808')
  const found = await search('foo (\\d+)', { regex: true })
  assert.deepEqual(found.results.matches.map(m => [m.path, m.line, m.column]), [['a.txt', 1, 1], ['a.txt', 2, 1]])
  assert.deepEqual(found.regexDetails.get(found.results.matches[1]).captures, [[12, 15]])
  await assert.rejects(() => search('[', { regex: true }), /Invalid regular expression/)
  await write('many.txt', 'foo\n'.repeat(510))
  const capped = await search('foo')
  assert.equal(capped.results.matches.length, 500)
  assert.equal(capped.results.limited, true)
  const controller = new AbortController()
  const underway = search('foo', {}, undefined, controller.signal)
  controller.abort()
  assert.equal((await underway).results.matches.length, 0)
})

test('aborting a pending bounded file batch stops delivery and releases its handles', async t => {
  const { root, write } = await fixture(t)
  for (let i = 0; i < 8; i++) await write(String(i), 'fixture')
  const { projectSearchFiles } = await import('../electron/projects/projectSearchFiles.ts')
  const controller = new AbortController()
  const rows = projectSearchFiles(root, controller.signal, { limited: false })
  const first = await rows.next()
  assert.equal(first.done, false)
  controller.abort()
  assert.equal((await rows.next()).done, true)
  for (let i = 0; i < 8; i++) await rm(path.join(root, String(i)))
})

test('Replace uses the searched bytes and skips files modified after the search', async t => {
  const { root, write, search } = await fixture(t)
  await write('safe.txt', 'x=old\r\n')
  await write('external.txt', 'x=old\r\n')
  const result = await search('x=(old)', { regex: true })
  await write('external.txt', 'x=new\r\n')
  const { replaceProjectMatches } = await import('../electron/projects/projectReplace.ts')
  const { saveProjectDocument } = await import('../electron/projects/projectDocuments.ts')
  const outcome = await replaceProjectMatches(root, result.results.matches, result.versions, result.regexDetails,
    '$1!', false, (relative, version, text) => saveProjectDocument(root, relative, version, text))
  assert.deepEqual(outcome.changed, ['safe.txt'])
  assert.deepEqual(outcome.skipped.map(entry => entry.path), ['external.txt'])
  assert.equal(await readFile(path.join(root, 'external.txt'), 'utf8'), 'x=new\r\n')
  assert.equal(await readFile(path.join(root, 'safe.txt'), 'utf8'), 'old!\r\n')
})

test('bounded parallel reads do not skip a fitting tail file or exceed the aggregate byte cap', async t => {
  const { root, write, search } = await fixture(t)
  const blockSize = 2 * 1024 * 1024
  const block = Buffer.alloc(blockSize, 32)
  // Exercise the actual listing order rather than relying on the filesystem to sort names.
  for (let i = 0; i < 35; i++) await write(String(i), '')
  const ordered = []
  for await (const entry of await opendir(root)) ordered.push(entry.name)
  for (const name of ordered.slice(0, 31)) await write(name, block)
  await write(ordered[31], block.subarray(0, blockSize - 3))
  await write(ordered[32], 'large')
  await write(ordered[33], 'hit')
  await write(ordered[34], 'hit')
  const result = await search('hit')
  assert.equal(result.results.limited, true)
  assert.deepEqual(result.results.matches.map(m => m.path), [ordered[33]])
})

test('Mixed LF, CRLF and old CR keep Search coordinates and replacement captures aligned', async t => {
  const { root, write, search } = await fixture(t)
  const raw = '\uFEFFfoo 123\r\nfoo 456\rfoo 789\n'
  await write('mixed.txt', raw)
  const literal = await search('foo')
  assert.deepEqual(literal.results.matches.map(m => [m.line, m.column, m.after]),
    [[1, 1, ' 123'], [2, 1, ' 456'], [3, 1, ' 789']])
  const pattern = await search('foo (?<number>\\d+)', { regex: true })
  assert.deepEqual(pattern.results.matches.map(m => [m.line, m.column]), [[1, 1], [2, 1], [3, 1]])
  assert.deepEqual(pattern.regexDetails.get(pattern.results.matches[2]).groups.number, [20, 23])
  assert.equal(await readFile(path.join(root, 'mixed.txt'), 'utf8'), raw)
  const { replaceProjectMatches } = await import('../electron/projects/projectReplace.ts')
  const { saveProjectDocument } = await import('../electron/projects/projectDocuments.ts')
  const outcome = await replaceProjectMatches(root, pattern.results.matches, pattern.versions, pattern.regexDetails,
    'num=$<number>', false, (relative, version, text) => saveProjectDocument(root, relative, version, text))
  assert.deepEqual(outcome, { changed: ['mixed.txt'], replaced: 3, skipped: [] })
  assert.equal(await readFile(path.join(root, 'mixed.txt'), 'utf8'), '\uFEFFnum=123\r\nnum=456\r\nnum=789\r\n')
})

test('bundled native ripgrep is a conservative candidate filter and preserves guarded results', async t => {
  const { root, write, search } = await fixture(t)
  const { findRipgrepCandidates, requiredSearchLiteral } = await import('../electron/projects/projectRipgrep.ts')
  const outside = await fixture(t)
  await outside.write('outside.txt', 'needle_123')
  await symlink(outside.root, path.join(root, 'outside-link'), 'junction')
  await mkdir(path.join(root, 'NODE_MODULES'))
  await write('NODE_MODULES/ignored.txt', 'needle_123')
  await write('.gitignore', 'ignored.txt\n')
  await write('ignored.txt', 'needle_123')
  await write('.hidden.txt', 'needle_123')
  await write('.tidecode-save-hidden', 'needle_123')
  await write('binary.txt', Buffer.from('needle_123\0invalid'))
  await write('legacy.txt', '\uFEFFfirst\rneedle_123\r\nNeedle_456\n')
  await write('unicode.txt', '\u212aey \u017fearch needle_123')
  await write('optional.txt', 'needl_789')
  for (let i = 0; i < 64; i++) await write('padding-' + i, 'ordinary')
  const native = await findRipgrepCandidates(root, 'needle_', false, new AbortController().signal)
  assert.ok(native, 'The platform prebuilt binary actually runs')
  assert.ok(native.paths.includes('legacy.txt') && native.paths.includes('ignored.txt') && native.paths.includes('.hidden.txt'))
  assert.ok(native.paths.every(p => !p.startsWith('outside-link/') && !p.startsWith('NODE_MODULES/') && !p.startsWith('.tidecode-save-')))
  for (const [query, options] of [
    ['needle_', {}], ['needle_', { matchCase: true }], ['needle_123', { wholeWord: true }],
    ['key', {}], ['search', {}], ['needle_(?<number>\\d+)', { regex: true }],
    ['needle?_(\\d+)', { regex: true }], ['needle|needl', { regex: true }], ['^needle_', { regex: true }],
    ['\\bneedle_', { regex: true }], ['^.*?needle_', { regex: true }],
  ]) {
    const auto = await search(query, options)
    const guarded = await (await backend).searchProject(root, query, { ...defaults, ...options }, new AbortController().signal, undefined, 'guarded')
    const order = result => [...result.results.matches].sort((a,b) => a.path.localeCompare(b.path) || a.line-b.line || a.column-b.column)
    assert.deepEqual(order(auto), order(guarded), query)
    assert.equal(auto.results.limited, guarded.results.limited, query)
    if (auto.regexDetails) for (const match of auto.results.matches) {
      const other = guarded.results.matches.find(m => m.path === match.path && m.line === match.line && m.column === match.column)
      assert.deepEqual(auto.regexDetails.get(match), guarded.regexDetails.get(other), query)
    }
    assert.deepEqual([...auto.versions].sort(), [...guarded.versions].sort(), query)
  }
  assert.equal(requiredSearchLiteral('needle?_(\\d+)', { ...defaults, regex: true }), 'needl')
  assert.equal(requiredSearchLiteral('needle|other', { ...defaults, regex: true }), undefined)
  assert.equal(requiredSearchLiteral('\u00e9', defaults), undefined)
  const ctl = new AbortController()
  const pending = findRipgrepCandidates(root, 'needle_', false, ctl.signal)
  ctl.abort()
  assert.deepEqual(await pending, { paths: [] })
  const result = await search('needle_123')
  await write('ignored.txt', 'changed')
  const { replaceProjectMatches } = await import('../electron/projects/projectReplace.ts')
  const { saveProjectDocument } = await import('../electron/projects/projectDocuments.ts')
  const outcome = await replaceProjectMatches(root, result.results.matches, result.versions, result.regexDetails,
    'replacement', false, (relative, version, text) => saveProjectDocument(root, relative, version, text))
  assert.ok(outcome.skipped.some(item => item.path === 'ignored.txt'))
  assert.equal(await readFile(path.join(outside.root, 'outside.txt'), 'utf8'), 'needle_123')
})

test('large-file snippets retain exact UTF-16 clipping and regex replacement offsets', async t => {
  const {write,search}=await fixture(t,'guarded')
  // The leading 60 code units start on the low surrogate; the 100-character
  // trailing preview ends on the high surrogate. Never silently repair them.
  const before='x'.repeat(9000)+'😀'+'a'.repeat(59)
  const after='b'.repeat(99)+'😀'+'z'.repeat(9000)
  const line=before+'NEEDLE'+after
  await write('big.txt',line)
  const literal=await search('NEEDLE')
  const regex=await search('(NEED)(LE)',{regex:true})
  for(const result of [literal,regex]){
    const [match]=result.results.matches
    assert.equal(match.column,before.length+1)
    assert.equal(match.length,6)
    assert.equal(match.before,'.'+before.slice(-60))
    assert.equal(match.match,'NEEDLE')
    assert.equal(match.after,after.slice(0,100)+'.')
  }
  assert.deepEqual(regex.regexDetails.get(regex.results.matches[0]).captures,[[before.length,before.length+4],[before.length+4,before.length+6]])
})