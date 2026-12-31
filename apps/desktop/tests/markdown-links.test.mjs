import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markdownWebUrl, resolveMarkdownTarget } from '../src/shared/markdownLinks.ts'

test('Markdown relative links resolve from document directory and stay inside project', () => {
  assert.deepEqual(resolveMarkdownTarget('docs/timeline/entry.md', '../index.md'), { kind: 'file', relative: 'docs/index.md', anchor: undefined })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', '/src/main.ts'), { kind: 'file', relative: 'src/main.ts', anchor: undefined })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', 'with%20spaces.md#chapter%20one'), { kind: 'file', relative: 'docs/with spaces.md', anchor: 'chapter one' })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', './index.md#title'), { kind: 'anchor', anchor: 'title' })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', '#another-heading'), { kind: 'anchor', anchor: 'another-heading' })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', '#'), { kind: 'anchor', anchor: '' })
  assert.deepEqual(resolveMarkdownTarget('docs/index.md', 'a%23b.png'), { kind: 'file', relative: 'docs/a#b.png', anchor: undefined })
})

test('Markdown project navigation refuses traversal and invalid paths', () => {
  for (const link of ['../../outside.md', '/../../outside.md', '%2e%2e/%2e%2e/outside.md',
    'a%2fb.md', 'a%5cb.md', 'C:/absolute.md', '../CON.md', 'foo. ', 'bad?query', 'bad%3Fname',
    'bad%00name.md', '%zz', '//server/share', 'file:///etc/passwd', 'javascript:alert(1)',
    'data:image/png,aaa', 'mailto:person@example.org', 'docs/']) {
    assert.equal(resolveMarkdownTarget('docs/index.md', link), undefined, link)
  }
})

test('Only explicit credential-free HTTP(S) links can be opened in system browser', () => {
  assert.equal(markdownWebUrl('https://example.org/path?q=hello%20there#section'), 'https://example.org/path?q=hello%20there#section')
  assert.deepEqual(resolveMarkdownTarget('README.md', 'http://example.org'), { kind: 'external', url: 'http://example.org/' })
  for (const link of ['https://user:password@example.org', 'https://example.org\\@untrusted.net',
    '//example.org', 'https:example.org', 'https://', ' https://example.org', 'https://a.com/a b',
    'https://a.com\n', 'javascript:alert(1)', 'file:///C:/Windows/', 'mailto:name@example.com']) {
    assert.equal(markdownWebUrl(link), undefined, link)
  }
})
