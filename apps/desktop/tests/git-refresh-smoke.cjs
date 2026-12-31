// Native Git fixtures; no Electron window, user repo changes or network.
const assert = require('node:assert/strict')
const child = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { registerHooks, syncBuiltinESMExports } = require('node:module')

// Node 24 strips types; resolve the desktop bundler's extensionless TS imports.
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) }
  catch (error) {
    if (!specifier.startsWith('.') || path.extname(specifier)) throw error
    return next(specifier + '.ts', context)
  }
} })
const actualExecFile = child.execFile
let commands = []
child.execFile = function (exe, args, ...rest) {
  commands.push(args)
  return actualExecFile.call(this, exe, args, ...rest)
}
syncBuiltinESMExports()
const { gitBranch, gitSnapshot, prepareGitDiscard, performGitAction } = require('../electron/projects/projectGit.ts')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tidecode-git-refresh-'))
const repo = path.join(temp, 'project')
// Isolate Git's user configuration for the app runner as well as fixture setup.
process.env.HOME = temp
process.env.USERPROFILE = temp
process.env.XDG_CONFIG_HOME = path.join(temp, 'config')
const testEnv = { ...process.env, GIT_CONFIG_GLOBAL: path.join(temp, 'empty.gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
function git(...args) {
  return child.execFileSync('git', ['-C', repo, ...args], { env: testEnv, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
async function timed(label, fn, count = 3) {
  const times = []
  let result
  for (let i = 0; i < count; i++) {
    commands = []
    const start = performance.now()
    result = await fn()
    times.push(performance.now() - start)
  }
  console.log(label + ': ' + commands.length + ' processes; ' + Math.round(times.sort((a, b) => a - b)[Math.floor(count / 2)]) + ' ms median')
  return result
}
function ran(cmd) { return commands.some(args => args.includes(cmd)) }
async function main() {
  fs.mkdirSync(repo)
  assert.equal(await gitBranch(repo), null)
  assert.equal((await gitSnapshot(repo)).kind, 'not-repository')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'TideCode fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  const unborn = await gitSnapshot(repo)
  assert.equal(unborn.branch, 'main')
  assert.equal(unborn.head, '')
  assert.deepEqual(unborn.history, [])
  assert.equal(await gitBranch(repo), 'main')
  const file = path.join(repo, 'file.txt')
  fs.writeFileSync(file, 'first\n')
  git('add', 'file.txt')
  git('commit', '-qm', 'first')
  fs.writeFileSync(file, 'second\n')
  git('commit', '-qam', 'second')
  assert.equal(await timed('branch only', () => gitBranch(repo)), 'main')
  assert.equal(commands.length, 1)
  const full = await timed('fresh full snapshot', () => gitSnapshot(repo))
  assert.ok(full.historyKey)
  assert.deepEqual(full.history.map(entry => entry.subject), ['second', 'first'])
  assert.ok(ran('log'))
  const incremental = await timed('unchanged panel + footer', () => gitSnapshot(repo, full.historyKey))
  assert.equal(incremental.history, null)
  assert.equal(incremental.version, full.version)
  assert.ok(!ran('log') && !ran('ls-files'))
  git('switch', '-qc', 'same-tip')
  git('remote', 'add', 'origin', 'https://github.com/example/project.git')
  git('config', 'branch.same-tip.remote', 'origin')
  git('config', 'branch.same-tip.merge', 'refs/heads/other')
  const sameTip = await gitSnapshot(repo, full.historyKey)
  assert.equal(sameTip.branch, 'same-tip')
  assert.equal(sameTip.upstream, 'origin/other')
  assert.equal(sameTip.canOpenPullRequest, true)
  assert.equal(sameTip.history, null)
  git('remote', 'set-url', '--push', 'origin', 'https://example.invalid/repo.git')
  assert.equal((await gitSnapshot(repo, full.historyKey)).canOpenPullRequest, false)
  git('switch', '--detach', '-q', 'HEAD')
  assert.equal(await gitBranch(repo), 'Detached HEAD')
  assert.equal((await gitSnapshot(repo, full.historyKey)).branch, '')
  git('switch', '-q', 'same-tip')
  fs.writeFileSync(file, 'unstaged\n')
  const dirty = await gitSnapshot(repo, full.historyKey)
  assert.equal(dirty.unstaged[0].path, 'file.txt')
  const review = await prepareGitDiscard(repo, ['file.txt'])
  fs.writeFileSync(file, 'newer unstaged\n')
  await assert.rejects(performGitAction(repo, { kind: 'discard', paths: ['file.txt'], version: review.version }, () => assert.fail()), /changed after review/)
  git('add', 'file.txt')
  await assert.rejects(performGitAction(repo, { kind: 'stage', paths: ['file.txt'], version: dirty.version }, () => assert.fail()), /repository changed/)
  const staged = await gitSnapshot(repo, full.historyKey)
  assert.equal(staged.staged[0].path, 'file.txt')
  fs.writeFileSync(file, 'newer staged\n')
  git('add', 'file.txt')
  await assert.rejects(performGitAction(repo, { kind: 'commit', message: 'stale', branch: '', step: 'commit', version: staged.version }, () => assert.fail()), /repository changed/)
  assert.equal(git('rev-parse', 'HEAD'), full.head)
  git('commit', '-qm', 'third')
  const advanced = await gitSnapshot(repo, full.historyKey)
  assert.equal(advanced.history[0].subject, 'third')
  assert.notEqual(advanced.historyKey, full.historyKey)
  const linked = path.join(temp, 'linked')
  git('worktree', 'add', '-qb', 'linked-branch', linked)
  assert.equal((await gitSnapshot(linked, advanced.historyKey)).branch, 'linked-branch')
  assert.equal(await gitBranch(linked), 'linked-branch')
  git('replace', 'HEAD', 'HEAD~1')
  assert.equal((await gitSnapshot(repo, advanced.historyKey)).history[0].subject, 'second')
  git('replace', '-d', advanced.head)
  const graft = path.join(repo, '.git', 'info', 'grafts')
  fs.writeFileSync(graft, advanced.head + '\n')
  assert.equal((await gitSnapshot(repo, advanced.historyKey)).history.length, 1)
  fs.unlinkSync(graft)
  const shallow = path.join(temp, 'shallow')
  git('clone', '-q', '--depth=1', require('node:url').pathToFileURL(repo).href, shallow)
  assert.equal((await gitSnapshot(shallow, advanced.historyKey)).history.length, 1)
  console.log('PASS: ordinary, unborn, detached, linked, replacement, graft and shallow histories; live branch, remote, index and worktree; forced log and stale-write guards.')
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => {
  if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('tidecode-git-refresh-')) {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
})
