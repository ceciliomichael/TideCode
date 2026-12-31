// Usage: node tests/project-search-perf.cjs (same machine, otherwise idle).
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { registerHooks } = require('node:module')
const path = require('node:path')
const { tmpdir } = require('node:os')

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !path.extname(specifier)) return next(specifier + '.ts', context)
    throw error
  }
} })
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

async function main() {
  const { searchProject } = await import('../electron/projects/projectSearch.ts')
  const parent = await fs.realpath(tmpdir())
  const root = await fs.mkdtemp(path.join(parent, 'tidecode-search-perf-'))
  try {
    const fixtures = [
      { name: 'small', count: 5, body: 'ordinary fixture\n' },
      { name: 'many', count: 2100, body: 'ordinary fixture\n' },
      { name: 'large', count: 25, body: 'ordinary fixture content line\n'.repeat(45000) },
    ]
    for (const { name, count, body } of fixtures) {
      const dir = path.join(root, name)
      await fs.mkdir(dir)
      for (let offset = 0; offset < count; offset += 40) {
        await Promise.all(Array.from({ length: Math.min(40, count - offset) }, (_, index) => {
          const i = offset + index
          return fs.writeFile(path.join(dir, 'file' + i + '.txt'), body + (i === count - 1 ? 'needle_123\n' : ''))
        }))
      }
      for (const [query, regex] of [['needle_123', false], ['needle_(\\d+)', true], ['absent_xyz', false], ['ordinary', false]]) {
        const times = { guarded: [], auto: [] }
        let expected
        for (let run = 0; run < 3; run++) {
          for (const engine of run % 2 ? ['auto', 'guarded'] : ['guarded', 'auto']) {
            const started = performance.now()
            const result = await searchProject(dir, query, { matchCase: false, wholeWord: false, regex }, new AbortController().signal, undefined, engine)
            times[engine].push(Math.round(performance.now() - started))
            const actual = [result.results.matches.length, result.results.limited]
            if (!expected) expected = actual
            else assert.deepEqual(actual, expected)
          }
        }
        console.log(JSON.stringify({ fixture: name, query, regex, matched: expected[0], limited: expected[1],
          guardedMs: times.guarded, autoMs: times.auto, guardedMedian: median(times.guarded), autoMedian: median(times.auto) }))
      }
    }
  } finally {
    const target = await fs.realpath(root)
    if (path.dirname(target) === parent && path.basename(target).startsWith('tidecode-search-perf-')) await fs.rm(target, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
