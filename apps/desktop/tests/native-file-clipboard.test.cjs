const { test } = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
const { mkdtemp, mkdir, writeFile, readFile, realpath, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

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

const format = 'text/uri-list'
function item(type, content) {
  return { types: [type], getType: async requested => {
    assert.equal(type, requested)
    return new Blob([content])
  } }
}

test('native Explorer file URI list preserves Unicode, spaces, percent and hash characters', async () => {
  const { parseWindowsFileUris, readWindowsClipboardFiles } = await import('../electron/projects/nativeFileClipboard.ts')
  const uris = 'file:///C:/Users/Test/space%20name.txt\r\nfile:///D:/dir/%E6%B5%8B%E8%AF%95%23%25.png\r\nfile://server/share/a.txt\r\n'
  const expected = ['C:\\Users\\Test\\space name.txt', 'D:\\dir\\测试#%.png', '\\\\server\\share\\a.txt']
  assert.deepEqual(parseWindowsFileUris(uris), expected)
  assert.deepEqual(await readWindowsClipboardFiles([item(format, uris)]), expected)
})

test('native file clipboard rejects plain text, malformed paths and oversized lists without partial results', async () => {
  const { parseWindowsFileUris, readWindowsClipboardFiles } = await import('../electron/projects/nativeFileClipboard.ts')
  assert.deepEqual(await readWindowsClipboardFiles([item('text/plain', 'file:///C:/test.txt')]), [])
  assert.deepEqual(parseWindowsFileUris('file:///C:/test.txt\r\nhttps://example.com/a'), [])
  assert.deepEqual(parseWindowsFileUris('file:///C:/dir/a%2fb.txt'), [])
  assert.deepEqual(parseWindowsFileUris('file:///relative.txt'), [])
  assert.deepEqual(parseWindowsFileUris('file://./C:/Windows'), [])
  assert.deepEqual(parseWindowsFileUris('file:///C:/dir/file.txt#fragment'), [])
  assert.equal(parseWindowsFileUris(Array.from({length:128}, (_, i) => 'file:///C:/dir/'+i).join('\r\n')).length,128)
  assert.deepEqual(parseWindowsFileUris(Array.from({length:129}, (_, i) => 'file:///C:/dir/'+i).join('\r\n')), [])
})

test('clipboard arbitration requires the current exact TideCode marker, not stale state or copied text', async () => {
  const { ownsExplorerClipboard, explorerClipboardFormat } = await import('../electron/projects/nativeFileClipboard.ts')
  const source = item(explorerClipboardFormat, 'current-token')
  assert.equal(await ownsExplorerClipboard([source], 'current-token'), true)
  assert.equal(await ownsExplorerClipboard([source], 'stale-token'), false)
  assert.equal(await ownsExplorerClipboard([item('text/plain','current-token')], 'current-token'), false)
  assert.equal(await ownsExplorerClipboard([item(format,'file:///C:/dir/file.txt')], 'current-token'), false)
})

test('native Explorer clipboard paths use existing no-clobber file/folder importer', { skip: process.platform !== 'win32' }, async t => {
  const { readWindowsClipboardFiles } = await import('../electron/projects/nativeFileClipboard.ts')
  const { importDroppedEntries } = await import('../electron/projects/projectTransfer.ts')
  const parent = await realpath(tmpdir())
  const fixture = await mkdtemp(path.join(parent, 'tidecode-clipboard-test-'))
  t.after(async () => {
    assert.equal(path.dirname(await realpath(fixture)), parent)
    assert.ok(path.basename(fixture).startsWith('tidecode-clipboard-test-'))
    await rm(fixture, { recursive: true, force: true })
  })
  const root = path.join(fixture,'project')
  const source = path.join(fixture,'native-explorer')
  await mkdir(root); await mkdir(source)
  const file = path.join(source,'space name.txt'), folder = path.join(source,'folder')
  await writeFile(file,'native source')
  await mkdir(folder); await writeFile(path.join(folder,'hello.txt'),'folder child')
  await writeFile(path.join(root,'space name.txt'),'existing')
  const uris = [file,folder].map(p=>pathToFileURL(p).href).join('\r\n')
  const files = await readWindowsClipboardFiles([item(format,uris)])
  assert.equal(await importDroppedEntries(root,'',files),2)
  assert.equal(await readFile(path.join(root,'space name.txt'),'utf8'),'existing')
  assert.equal(await readFile(path.join(root,'space name copy.txt'),'utf8'),'native source')
  assert.equal(await readFile(path.join(root,'folder','hello.txt'),'utf8'),'folder child')
  assert.equal(await readFile(file,'utf8'),'native source')
  assert.equal(await readFile(path.join(folder,'hello.txt'),'utf8'),'folder child')
})
