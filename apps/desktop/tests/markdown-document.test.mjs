import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markdownMetadataRows, splitMarkdownDocument } from '../src/shared/markdownDocument.ts'

test('Markdown document front matter stays metadata, not a heading', () => {
  const metadata = 'name: ARCHITECTURE\ndescription: Record durable knowledge.'
  const body = '\n## Desktop app\n\nText content.\n'
  assert.deepEqual(splitMarkdownDocument('---\n' + metadata + '\n---\n' + body), {metadata, body})
  const multiline = '# comment\n"title": Example\ndescription: |\n  First line\n  ---\n  Text\nlist:\n  - one\n  - two'
  assert.deepEqual(splitMarkdownDocument('\uFEFF---\r\n' + multiline.replaceAll('\n','\r\n') + '\r\n...\r\n\r\n# Heading'), {
    metadata: multiline.replaceAll('\n','\r\n'), body: '\r\n# Heading'
  })
  assert.deepEqual(splitMarkdownDocument('---\rname: x\r---'), {metadata:'name: x',body:''})
  assert.deepEqual(splitMarkdownDocument('---\n\n# yaml comment\nname: x\n---\n# Real heading'), {
    metadata: '\n# yaml comment\nname: x', body:'# Real heading'
  })
})
test('Legitimate Markdown horizontal rules and Setext headings are never removed', () => {
  for (const text of ['---\n\n---\n', '---\nA normal heading\n---\n', '---\n# Actual heading\n---',
    'Ordinary heading\n---\n\nParagraph', '\n---\nname: x\n---\n', '---\nname: x\n\n## Still Markdown',
    '   ---\nname: x\n---', '---\nParagraph text\n---\n# Heading']) {
    assert.deepEqual(splitMarkdownDocument(text), {body:text}, JSON.stringify(text))
  }
})

test('Front matter table keeps top-level fields, nested lists and scalars literal', () => {
  const metadata = '# comment\nname: Example\n"key: quoted": value\n\'key with spaces\': x\ntags:\n  - one\n  - two\noptions:\n  child: yes\ndescription: |\n  one\n  two\n!unfamiliar directive'
  assert.deepEqual(markdownMetadataRows(metadata), [
    { key: '', value: '# comment' },
    { key: 'name', value: 'Example' },
    { key: '"key: quoted"', value: 'value' },
    { key: "'key with spaces'", value: 'x' },
    { key: 'tags', value: '  - one\n  - two' },
    { key: 'options', value: '  child: yes' },
    { key: 'description', value: '|\n  one\n  two\n!unfamiliar directive' },
  ])
})
