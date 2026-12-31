import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { GitActionResult, GitBranchChoice, GitBranchList, GitBranchOperation, GitCommitDetails, GitChanges, GitCommit, GitDiffRequest, GitFile, GitSnapshot } from '../../src/shared/projectGit'
import { decodeProjectText, inspectProjectTarget, parseProjectReference, readProjectBytes, WorkspaceAccessError } from './projectFilesystem'
import { captureProjectFile, recycleProjectFile } from './projectTransfer'
import { findGit, gitRunner } from './projectGitRunner'
import { stagedDiffCollector, stagedFilesFromNumstat } from './stagedCommitEvidence'

const maxChanges = 500
const maxBatch = 500
const maxBlob = 2 * 1024 * 1024
const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const conflictCodes = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
const noRepo = { kind: 'not-repository' } as const
const noGit = { kind: 'git-unavailable' } as const
type Run = ReturnType<typeof gitRunner>

function fail(message: string): never { throw new WorkspaceAccessError(message) }

function filePath(value: unknown) {
  const parts = parseProjectReference(value)
  if (!parts.length || parts.some(part => part.toLowerCase() === '.git')) fail('Choose a regular repository file.')
  return parts.join('/')
}

function candidatePath(value: string) {
  try { return filePath(value) } catch { return undefined }
}

function versionOf(...parts: (string | Buffer)[]) {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(String(Buffer.byteLength(part)) + ':').update(part)
  return hash.digest('hex')
}

type HeadProbe = { head: string; branch?: string; ordinaryHistory: boolean }

function parseHead(lines: string[]): HeadProbe {
  const [shallow, candidate, ref, ...replacements] = lines
  const head = candidate && objectId.test(candidate) ? candidate : ''
  return { head, branch: head && ref?.startsWith('refs/heads/') ? ref.slice(11) : ref === 'HEAD' ? '' : undefined,
    ordinaryHistory: shallow === 'false' && !!head && !replacements.length }
}

async function repository(root: string, probe?: 'branch' | 'history') {
  await inspectProjectTarget(root, [])
  let linked: boolean
  try {
    const marker = await lstat(path.join(root, '.git'))
    if (marker.isSymbolicLink() || !(marker.isFile() || marker.isDirectory())) return noRepo
    linked = marker.isFile()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return noRepo
    throw error
  }
  const executable = findGit()
  if (!executable) return noGit
  const run = gitRunner(executable, root)
  // Do not fall back to a containing repository or an inherited Git directory.
  // Git can identify the current commit and its symbolic branch in the same
  // invocation that verifies the root. Validate a linked worktree first.
  const probeArgs = ['--is-shallow-repository', '--revs-only', 'HEAD', '--symbolic-full-name', 'HEAD',
    ...(probe === 'history' ? ['--glob=refs/replace/*'] : [])]
  const top = await run(['rev-parse', '--show-toplevel', ...(probe && !linked ? probeArgs : [])], {
    readOnly: true, opaqueError: 'Git could not open this repository. Check its ownership and configuration.',
  })
  const output = top.text.trimEnd()
  const split = probe && !linked ? [...output.matchAll(/\r?\n(?=(?:true|false)(?:\r?\n|$))/g)].at(-1) : undefined
  const topPath = split ? output.slice(0, split.index) : output
  if (path.relative(root, await realpath(topPath)) !== '') return noRepo
  let refs = split ? parseHead(output.slice(split.index + split[0].length).split(/\r?\n/)) : undefined
  if (linked) {
    // A linked worktree must point back to the exact folder selected in TideCode.
    const dir = (await run(['rev-parse', '--absolute-git-dir'], { readOnly: true })).text.trimEnd()
    const backlink = path.join(dir, 'gitdir')
    try {
      const stat = await lstat(backlink)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4096) return noRepo
      const pointer = (await readFile(backlink, 'utf8')).trimEnd()
      if (!path.isAbsolute(pointer) || path.relative(path.join(root, '.git'), await realpath(pointer)) !== '') return noRepo
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return noRepo
      throw error
    }
  }
  if (probe && linked) {
    refs = parseHead((await run(['rev-parse', ...probeArgs], { readOnly: true })).text.trimEnd().split(/\r?\n/))
    // The shallow and graft metadata may live in a separate common directory.
    refs.ordinaryHistory = false
  }
  return { kind: 'repository', run, refs } as const
}

async function requireRepository(root: string) {
  const repo = await repository(root)
  if (repo.kind !== 'repository') fail(repo.kind === 'git-unavailable' ? 'Install Git to use Source Control.' : 'This folder is not a Git repository.')
  return repo.run
}

function statusEntry(path: string, marker: string): GitFile {
  return { path, status: marker === 'A' || marker === 'D' || marker === 'R' || marker === 'U' ? marker : 'M' }
}

async function readStatus(run: Run) {
  // Status can invoke clean filters. Disable custom filter processes for this read;
  // explicit Stage still follows the user's Git configuration.
  const filters = await run(['config', '--null', '--name-only', '--get-regexp', '^filter\\.'], { allowFailure: true, readOnly: true })
  const drivers = new Set(filters.text.split('\0').map(key => /^filter\.(.+)\.(?:clean|smudge|process|required)$/i.exec(key)?.[1]).filter(Boolean))
  if (drivers.size > 64 || [...drivers].some(name => !name || name.length > 128 || /[=\r\n]/.test(name))) {
    fail('The repository has filter settings TideCode cannot safely inspect.')
  }
  const overrides = [...drivers]
    .flatMap(name => ['clean=', 'smudge=', 'process=', 'required=false'].flatMap(setting => ['-c', 'filter.' + name + '.' + setting]))
  return (await run([...overrides, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=all'], { readOnly: true })).text
}

async function changes(run: Run, head: string): Promise<GitChanges> {
  const status = await readStatus(run)
  // A clean tree has no selectable paths. For dirty trees and all applicable
  // write reviews, fingerprint the complete index exactly as before.
  const index = status ? (await run(['ls-files', '--stage', '-z'], { readOnly: true })).text : ''
  const staged: GitFile[] = []
  const unstaged: GitFile[] = []
  let limited = false
  for (const row of status.split('\0')) {
    if (!row) continue
    const entry = candidatePath(row.slice(3))
    if (!entry || staged.length + unstaged.length >= maxChanges) { limited = true; continue }
    const code = row.slice(0, 2)
    if (code === '??') unstaged.push({ path: entry, status: 'A', untracked: true })
    else if (conflictCodes.has(code)) unstaged.push({ path: entry, status: 'U' })
    else {
      if (code[0] !== ' ') staged.push(statusEntry(entry, code[0]))
      if (code[1] !== ' ') unstaged.push(statusEntry(entry, code[1]))
    }
  }
  return { staged, unstaged, limited, version: versionOf(head, status, index) }
}

async function headOf(run: Run) {
  const head = await run(['rev-parse', '--verify', 'HEAD^{commit}'], { allowFailure: true, readOnly: true })
  return head.text.trim()
}

export async function gitBranch(root: string) {
  const repo = await repository(root, 'branch')
  if (repo.kind !== 'repository') return null
  return (repo.refs?.branch ?? await symbolicBranch(repo.run)) || 'Detached HEAD'
}

async function listBranches(run: Run): Promise<GitBranchList> {
  const format = ['refname', 'objectname', 'symref', 'upstream', 'objecttype', '*objectname', '*objecttype',
    'authorname', 'subject', 'authordate:relative', '*authorname', '*subject', '*authordate:relative'].map(field => '%(' + field + ')').join('%00')
  const [refs, remotes, current, head] = await Promise.all([
    run(['for-each-ref', '--sort=refname', '--format=' + format, 'refs/heads', 'refs/remotes', 'refs/tags'], { readOnly: true }),
    run(['remote'], { readOnly: true }),
    run(['symbolic-ref', '--quiet', 'HEAD'], { allowFailure: true, readOnly: true }),
    headOf(run),
  ])
  const remoteNames = remotes.text.trim().split(/\r?\n/).filter(Boolean).sort((a, b) => b.length - a.length)
  const branches: GitBranchChoice[] = []
  for (const line of refs.text.split(/\r?\n/)) {
    const [ref, object, symbolic, upstream, type, peeled, peeledType, author, subject, relativeTime,
      peeledAuthor, peeledSubject, peeledTime] = line.split('\0')
    const annotated = type === 'tag' && peeledType === 'commit'
    const commit = annotated ? peeled : object
    if (!ref || !objectId.test(commit ?? '') || symbolic || (!annotated && type !== 'commit')) continue
    const metadata = { commit, author: (annotated ? peeledAuthor : author).slice(0, 200),
      subject: (annotated ? peeledSubject : subject).slice(0, 300), relativeTime: annotated ? peeledTime : relativeTime }
    if (ref.startsWith('refs/heads/')) {
      const name = ref.slice('refs/heads/'.length)
      branches.push({ ref, name, localName: name, ...metadata, ...(upstream ? { upstream } : {}) })
      continue
    }
    if (ref.startsWith('refs/tags/')) {
      const name = ref.slice('refs/tags/'.length)
      branches.push({ ref, name, localName: name, tag: true, ...metadata })
      continue
    }
    if (!ref.startsWith('refs/remotes/')) continue
    const name = ref.slice('refs/remotes/'.length)
    const remote = remoteNames.find(candidate => name.startsWith(candidate + '/'))
    if (remote) branches.push({ ref, name, localName: name.slice(remote.length + 1), remote, ...metadata })
  }
  return { current: current.text.trim(), head, branches }
}

export async function gitBranches(root: string): Promise<GitBranchList> {
  return listBranches(await requireRepository(root))
}

async function switchBranch(run: Run, action: GitBranchOperation): Promise<GitActionResult> {
  const listed = await listBranches(run)
  if (action.current !== listed.current || action.head !== listed.head) fail('The current branch changed. Reopen the branch picker.')
  const currentHead = action.ref === 'HEAD' && action.commit === listed.head
  const target = listed.branches.find(branch => branch.ref === action.ref && branch.commit === action.commit)
  // Git itself checks index/worktree conflicts and other worktrees. Never force,
  // merge, overwrite ignored files, guess a remote, or recursively switch submodules.
  const options = ['switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules', '--no-merge']
  if (action.kind === 'create-branch') {
    if (!target && !currentHead) fail('The selected starting ref changed. Reopen the branch picker.')
    if (typeof action.name !== 'string' || !action.name || action.name.startsWith('-') || action.name.includes('\0') ||
        !(await run(['check-ref-format', 'refs/heads/' + action.name], { readOnly: true, allowFailure: true })).ok ||
        (await run(['check-ref-format', '--branch', action.name], { readOnly: true, allowFailure: true })).text.trimEnd() !== action.name) {
      fail('Choose a valid Git branch name.')
    }
    if (!listed.head && !target) fail('Create the first commit before creating another branch.')
    await run([...options, '--no-track', '-c', action.name, '--', action.commit], { timeout: 60_000 })
    return { message: 'Created and switched to ' + action.name + '.', branch: action.name }
  }
  if (action.kind === 'detach-head') {
    if ((!target && !currentHead) || !objectId.test(action.commit)) fail('The selected ref changed. Reopen the branch picker.')
    await run([...options, '--detach', '--', action.commit], { timeout: 60_000 })
    return { message: 'Checked out ' + action.commit.slice(0, 8) + ' in detached HEAD.', branch: 'Detached HEAD' }
  }
  if (!target || target.tag) return fail('The selected branch changed or is no longer available. Reopen the branch picker.')
  if (target.ref === listed.current) return { message: 'Already on ' + target.name + '.', branch: target.localName }
  if (target.remote) {
    const local = listed.branches.find(branch => branch.ref === 'refs/heads/' + target.localName)
    if (local) {
      if (local.upstream !== target.ref) fail('A local branch named ' + target.localName + ' already exists but does not track ' + target.name + '. Choose it directly or create a branch from this remote ref.')
      if (local.ref !== listed.current) await run([...options, '--', local.localName], { timeout: 60_000 })
    } else {
      await run([...options, '--track', '-c', target.localName, '--', target.ref], { timeout: 60_000 })
    }
  } else {
    await run([...options, '--', target.localName], { timeout: 60_000 })
  }
  return { message: 'Switched to ' + target.localName + '.', branch: target.localName }
}

async function history(run: Run, head: string): Promise<GitCommit[]> {
  if (!head) return []
  const { text } = await run(['log', '-z', '--max-count=60', '--topo-order', '--format=%H%x00%P%x00%an%x00%aI%x00%s%x00%b', head, '--'], { readOnly: true })
  const pieces = text.split('\0')
  const commits: GitCommit[] = []
  for (let i = 0; i + 5 < pieces.length; i += 6) {
    const [id, parents, author, authoredAt, subject, body] = pieces.slice(i, i + 6)
    if (!objectId.test(id)) break
    commits.push({ id, parents: parents.split(' ').filter(parent => objectId.test(parent)), author, authoredAt,
      subject: subject.slice(0, 300), body: body.slice(0, 1200) })
  }
  return commits
}

function safeRef(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,180}$/.test(value) &&
    !value.includes('..') && !value.includes('//') &&
    !value.split('/').some(part => part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))
}

function githubRepository(value: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?\/?$/.exec(value)
  if (!match || [match[1], match[2]].some(part => part === '.' || part === '..')) return undefined
  return 'https://github.com/' + match[1] + '/' + match[2]
}

async function symbolicBranch(run: Run) {
  return (await run(['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true, readOnly: true })).text.trim()
}

async function branchInfo(run: Run, knownBranch?: string) {
  const [branch, remotesResult] = await Promise.all([
    knownBranch ?? symbolicBranch(run),
    run(['remote'], { readOnly: true }),
  ])
  const remotes = remotesResult.text.trim().split(/\r?\n/).filter(safeRef)
  if (!remotes.length) return { branch, remotes, remote: '', upstreamBranch: '', github: undefined }
  const config = async (key: string) => (await run(['config', '--get', key], { allowFailure: true, readOnly: true })).text.trim()
  const configured = branch && safeRef(branch) ? await config('branch.' + branch + '.remote') : ''
  const merge = branch && safeRef(branch) ? await config('branch.' + branch + '.merge') : ''
  const remote = remotes.includes(configured) ? configured : remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : ''
  const upstreamBranch = remote === configured && merge.startsWith('refs/heads/') && safeRef(merge.slice(11)) ? merge.slice(11) : ''
  const github = remote ? githubRepository((await run(['remote', 'get-url', '--push', remote], { allowFailure: true, readOnly: true })).text.trim()) : undefined
  return { branch, remote, upstreamBranch, remotes, github }
}

async function divergence(run: Run, local: string, remote: string) {
  const result = await run(['rev-list', '--left-right', '--count', local + '...' + remote, '--'], { allowFailure: true, readOnly: true })
  const match = /^(\d+)\s+(\d+)$/.exec(result.text.trim())
  if (!result.ok || !match) return undefined
  const [ahead, behind] = match.slice(1).map(Number)
  return Number.isSafeInteger(ahead) && Number.isSafeInteger(behind) ? { ahead, behind } : undefined
}

export async function gitSnapshot(root: string, knownHistory?: unknown): Promise<GitSnapshot<GitCommit[] | null>> {
  const repo = await repository(root, 'history')
  if (repo.kind !== 'repository') return repo
  const { run } = repo
  const head = repo.refs?.head ?? await headOf(run)
  // A normal log is wholly determined by its immutable tip. Replacement refs,
  // grafts, shallow boundaries and linked worktrees must not use that shortcut.
  const ordinary = repo.refs?.ordinaryHistory && await lstat(path.join(root, '.git', 'info', 'grafts')).then(() => false,
    error => (error as NodeJS.ErrnoException).code === 'ENOENT')
  const historyKey = ordinary ? head : undefined
  const [info, current, commits] = await Promise.all([branchInfo(run, repo.refs?.branch), changes(run, head),
    historyKey && historyKey === knownHistory ? null : history(run, head)])
  const counts = head && info.upstreamBranch ? await divergence(run, 'HEAD', '@{upstream}') : undefined
  return { kind: 'repository', ...current, ...(counts ?? { ahead: 0, behind: 0 }), branch: info.branch, head, hasRemote: !!info.remotes.length,
    upstream: info.upstreamBranch ? info.remote + '/' + info.upstreamBranch : '',
    canPush: safeRef(info.branch) && !!info.remote, canOpenPullRequest: !!info.github, historyKey, history: commits }
}

async function commitParents(run: Run, id: unknown) {
  if (typeof id !== 'string' || !objectId.test(id)) return fail('Choose a valid commit from History.')
  const commit = await run(['rev-list', '--parents', '-n', '1', id, '--'], { allowFailure: true, readOnly: true })
  const [actual, parent] = commit.text.trim().split(' ')
  if (!commit.ok || actual !== id) fail('This commit is no longer available.')
  return { id, parent: objectId.test(parent ?? '') ? parent : '' }
}

export async function gitCommitFiles(root: string, commit: unknown) {
  const run = await requireRepository(root)
  const { id, parent } = await commitParents(run, commit)
  const flags = ['--name-status', '-z', '-M', '--no-ext-diff', '--no-textconv']
  const result = await run(parent ? ['diff', ...flags, parent, id, '--']
    : ['diff-tree', '--root', '--no-commit-id', '-r', ...flags, id, '--'], { readOnly: true })
  const pieces = result.text.split('\0')
  const files: GitFile[] = []
  for (let i = 0; i + 1 < pieces.length && files.length < maxChanges;) {
    const status = pieces[i++]
    const first = pieces[i++]
    const renamed = status.startsWith('R') || status.startsWith('C')
    const parsed = candidatePath(renamed ? pieces[i++] ?? '' : first)
    if (parsed) files.push({ ...statusEntry(parsed, renamed ? 'R' : status[0]), previousPath: renamed ? candidatePath(first) : undefined })
  }
  return files
}

async function blob(run: Run, ref: string) {
  const size = await run(['cat-file', '-s', ref], { allowFailure: true, readOnly: true })
  if (!size.ok) return ''
  if (Number(size.text.trim()) > maxBlob) fail('This file exceeds the 2 MiB diff limit.')
  const contents = (await run(['cat-file', 'blob', ref], { maxBuffer: maxBlob, readOnly: true })).text
  if (contents.includes('\0') || contents.includes('\uFFFD')) fail('Binary or non-UTF-8 files do not have a text diff.')
  return contents
}

async function worktreeBytes(root: string, entry: string) {
  try { return (await readProjectBytes(root, entry, maxBlob)).bytes }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const parent = path.posix.dirname(entry)
      if (parent !== '.') {
        // A vanished parent is fine, but an existing link or special file is not.
        try { await inspectProjectTarget(root, filePath(parent).split('/')) }
        catch (parentError) { if ((parentError as NodeJS.ErrnoException).code !== 'ENOENT') throw parentError }
      }
      return undefined
    }
    throw error
  }
}

export async function gitDiff(root: string, request: unknown) {
  const run = await requireRepository(root)
  if (!request || typeof request !== 'object') fail('Select a file to compare.')
  const input = request as GitDiffRequest
  const entry = filePath(input.path)
  if (input.kind === 'commit') {
    const { id, parent } = await commitParents(run, input.commit)
    const file = (await gitCommitFiles(root, id)).find(file => file.path === entry)
    if (!file) fail('This file is not part of the selected commit.')
    const [before, after] = await Promise.all([parent ? blob(run, parent + ':' + (file.previousPath ?? entry)) : '',
      blob(run, id + ':' + entry)])
    return { before, after }
  }
  if (input.kind !== 'staged' && input.kind !== 'unstaged') fail('Select a valid diff.')
  const head = await headOf(run)
  const current = await changes(run, head)
  if (!current[input.kind].some(file => file.path === entry)) fail('This change is no longer present.')
  if (input.kind === 'staged') {
    const [before, after] = await Promise.all([head ? blob(run, head + ':' + entry) : '', blob(run, ':' + entry)])
    return { before, after }
  }
  const [before, bytes] = await Promise.all([blob(run, ':' + entry), worktreeBytes(root, entry)])
  return { before, after: bytes ? decodeProjectText(bytes) : '' }
}

function selectedPaths(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > maxBatch) fail('Choose up to 500 files.')
  const paths = [...new Set(input.map(filePath))]
  if (paths.reduce((length, entry) => length + entry.length + 3, 0) > 16_000) fail('Select a smaller group of files.')
  return paths
}

async function discardReview(run: Run, root: string, paths: string[]) {
  const current = await changes(run, await headOf(run))
  const parts = [current.version]
  const files: GitFile[] = []
  for (const entry of paths) {
    const file = current.unstaged.find(file => file.path === entry)
    if (!file || file.status === 'U') fail('Only current, non-conflicting working changes can be discarded.')
    const bytes = await worktreeBytes(root, entry)
    parts.push(entry, bytes === undefined ? 'missing' : versionOf(bytes))
    files.push(file)
  }
  return { version: versionOf(...parts), files }
}

export async function prepareGitDiscard(root: string, input: unknown) {
  const paths = selectedPaths(input)
  const review = await discardReview(await requireRepository(root), root, paths)
  return { version: review.version, paths }
}

/** Read exactly the staged patch for the reviewed status; never read unstaged file contents. */
export async function readStagedCommitDiff(root: string, version: string, branch: string, signal:AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(version) || typeof branch !== 'string' || branch.length > 1024) fail('Invalid staged change review.')
  const run = await requireRepository(root)
  const inspect = async () => {
    signal.throwIfAborted()
    const head = await headOf(run)
    const ref = await run(['symbolic-ref', '--quiet', '--short', 'HEAD'], { readOnly: true, allowFailure: true })
    const status = await changes(run, head)
    if (status.version !== version || ref.text.trim() !== branch) fail('The repository changed. Review the staged changes before committing.')
    if (status.limited || !status.staged.length || status.unstaged.some(file => file.status === 'U')) fail('Review all staged files and resolve conflicts before committing.')
    return status.staged
  }
  const staged=await inspect()
  const args=['diff','--cached','--no-ext-diff','--no-textconv','--no-color','--no-renames','--submodule=short']
  const numstat=await run([...args,'--numstat','-z','--'],{readOnly:true})
  const collector=stagedDiffCollector()
  await run.stream([...args,'--'],collector.append,signal)
  await inspect()
  const evidence=collector.finish(stagedFilesFromNumstat(numstat.text,staged))
  if(!evidence.diffBytes)fail('No staged diff is available.')
  return evidence
}

async function push(run: Run, publish = false) {
  const info = await branchInfo(run)
  if (!safeRef(info.branch) || !info.remote) fail('Select a branch and configure a Git remote before pushing.')
  const target = publish ? info.branch : info.upstreamBranch || info.branch
  await run(['push', '--no-force', '--no-follow-tags', '--recurse-submodules=no', ...(!info.upstreamBranch || publish ? ['--set-upstream'] : []),
    info.remote, 'HEAD:refs/heads/' + target],
  { timeout: 60_000, opaqueError: 'Push failed. Check authentication and remote history. No force push was attempted.' })
  return { ...info, target }
}

async function syncBranch(run: Run, action: Extract<import('../../src/shared/projectGit').GitAction, { kind: 'sync' }>, signal?: AbortSignal): Promise<GitActionResult> {
  const head = await headOf(run)
  const inspect = async () => {
    const [info, current, currentHead] = await Promise.all([branchInfo(run), changes(run, head), headOf(run)])
    if (!head || !safeRef(info.branch) || !info.upstreamBranch) fail('Configure an upstream branch before synchronizing.')
    if (action.branch !== info.branch || action.upstream !== info.remote + '/' + info.upstreamBranch || currentHead !== head || action.version !== current.version)
      fail('The repository changed. Refresh Source Control and review the branch before synchronizing.')
    if (current.staged.length || current.unstaged.length || current.limited) fail('Commit or stash working changes before synchronizing.')
    return info
  }
  const info = await inspect()
  const details = { branch: info.branch, upstream: info.remote + '/' + info.upstreamBranch, pulled: 0, pushed: 0, stopped: false }
  const stopped = (): GitActionResult => ({ message: 'Synchronization stopped before the next Git step. Completed steps were kept.', syncDetails: { ...details, stopped: true } })
  if (signal?.aborted) return stopped()
  // Refresh the exact configured upstream on demand, not through a background
  // network request. Use the actual fetched commit, never a stale remote ref.
  await run(['fetch', '--no-tags', '--no-recurse-submodules', info.remote, 'refs/heads/' + info.upstreamBranch], {
    timeout: 60_000, opaqueError: 'Fetch failed. Check remote access and authentication.',
  })
  if (signal?.aborted) return stopped()
  await inspect()
  const fetched = (await run(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], { readOnly: true })).text.trim()
  if (!objectId.test(fetched)) fail('The upstream commit could not be resolved.')
  const counts = await divergence(run, head, fetched)
  if (!counts) return fail('Could not compare the current branch with its upstream.')
  if (counts.ahead && counts.behind) fail('Local and remote histories have diverged. Resolve the branches outside TideCode before synchronizing.')
  if (signal?.aborted) return stopped()
  // No implicit merge commit, rebase, auto-stash or force push. The fetch may
  // have made the branch current, in which case no remote write is necessary.
  await inspect()
  if (signal?.aborted) return stopped()
  if (counts.behind) {
    await run(['-c', 'merge.autostash=false', '-c', 'submodule.recurse=false', 'merge', '--ff-only', '--no-edit', '--no-overwrite-ignore', fetched], {
      timeout: 60_000, opaqueError: 'Fast-forward failed. Check local working changes. No merge commit or rebase was attempted.',
    })
    details.pulled = counts.behind
  } else if (counts.ahead) {
    await run(['push', '--no-force', '--no-follow-tags', '--recurse-submodules=no', info.remote, head + ':refs/heads/' + info.upstreamBranch], {
      timeout: 60_000, opaqueError: 'Push failed. Check authentication and remote history. No force push was attempted.',
    })
    details.pushed = counts.ahead
  }
  return { message: 'Synchronized ' + details.upstream + '.', syncDetails: details }
}

export async function performGitAction(root: string, request: unknown, trash: (target: string) => Promise<void>, syncSignal?: AbortSignal): Promise<GitActionResult> {
  if (!request || typeof request !== 'object' || typeof (request as { kind?: unknown }).kind !== 'string') fail('Invalid Source Control action.')
  const run = await requireRepository(root)
  const action = request as import('../../src/shared/projectGit').GitAction
  if (action.kind === 'sync') return syncBranch(run, action, syncSignal)
  if (action.kind === 'switch-branch' || action.kind === 'create-branch' || action.kind === 'detach-head') return switchBranch(run, action)
  if (action.kind === 'fetch') {
    await run(['fetch', '--all', '--no-recurse-submodules'], { timeout: 60_000, opaqueError: 'Fetch failed. Check remote access and authentication.' })
    return { message: 'Fetched configured remotes.' }
  }
  if (action.kind === 'push') {
    const target = await push(run)
    return { message: 'Pushed to ' + target.remote + '/' + target.target + '.' }
  }
  const head = await headOf(run)
  if (action.kind === 'pull') {
    const [info, current] = await Promise.all([branchInfo(run), changes(run, head)])
    if (!info.upstreamBranch) fail('Configure an upstream branch before pulling.')
    if (current.staged.length || current.unstaged.length || current.limited) fail('Commit or stash working changes before pulling.')
    await run(['-c', 'merge.autostash=false', 'pull', '--ff-only', '--no-rebase', '--no-recurse-submodules',
      info.remote, 'refs/heads/' + info.upstreamBranch], {
      timeout: 60_000, opaqueError: 'Pull failed. Check remote access or resolve diverged history outside TideCode.',
    })
    return { message: 'Pulled with fast-forward only.' }
  }
  if (action.kind === 'discard') {
    const paths = selectedPaths(action.paths)
    const review = await discardReview(run, root, paths)
    if (review.version !== action.version) fail('The files changed after review. Review the current changes before discarding.')
    const tracked = review.files.filter(file => !file.untracked).map(file => file.path)
    const untracked = await Promise.all(review.files.filter(file => file.untracked).map(file => captureProjectFile(root, file.path)))
    if (tracked.length) await run(['restore', '--worktree', '--', ...tracked])
    for (const item of untracked) await recycleProjectFile(root, item, trash)
    return { message: 'Discarded reviewed working changes. Staged changes were kept.' }
  }
  if (action.kind !== 'stage' && action.kind !== 'unstage' && action.kind !== 'commit') fail('Invalid Source Control action.')
  const current = await changes(run, head)
  if (current.version !== action.version) fail('The repository changed. Refresh Source Control and try again.')
  if (action.kind === 'stage' || action.kind === 'unstage') {
    const entries = selectedPaths(action.paths)
    const candidates = action.kind === 'stage' ? current.unstaged : current.staged
    if (entries.some(entry => !candidates.some(file => file.path === entry))) fail('A selected change is no longer available.')
    if (action.kind === 'stage') {
      for (const entry of entries) {
        try {
          const target = await inspectProjectTarget(root, entry.split('/'))
          if (!target.info.isFile()) fail('Only regular files can be staged here.')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !current.unstaged.some(file => file.path === entry && file.status === 'D')) throw error
        }
      }
      await run(['add', '-A', '--', ...entries])
    }
    else if (head) await run(['restore', '--staged', '--', ...entries])
    else await run(['rm', '--cached', '-f', '--ignore-unmatch', '--', ...entries])
    return { message: action.kind === 'stage' ? 'Staged selected files.' : 'Unstaged selected files.' }
  }
  if (action.kind !== 'commit') return fail('Invalid Source Control action.')
  const { step, branch, message } = action
  if (typeof message !== 'string' || !message.trim() || message.length > 15000 || message.includes('\0')) fail('Enter a commit message of at most 15,000 characters.')
  if (typeof branch !== 'string' || (branch && !safeRef(branch)) || !['commit', 'push', 'pull-request'].includes(step)) fail('Choose a valid branch name and next step.')
  if (current.limited || !current.staged.length || current.unstaged.some(file => file.status === 'U')) fail('Review all staged files and resolve conflicts before committing.')
  const info = await branchInfo(run)
  if (action.expectedBranch !== undefined && (typeof action.expectedBranch !== 'string' || action.expectedBranch !== info.branch)) fail('The branch changed after the commit message was generated.')
  if (step !== 'commit' && (!info.remote || (!branch && !safeRef(info.branch)))) fail('Choose a branch with a Git remote first.')
  if (step === 'pull-request' && !info.github) fail('Opening pull requests in TideCode is available for GitHub remotes.')
  if (branch && branch !== info.branch) {
    if (!head) fail('Create the first commit on the current branch before using a branch override.')
    await run(['check-ref-format', '--branch', branch])
    await run(['switch', '-c', branch])
  }
  await run(['commit', '-m', message.trim()])
  // Once Git has committed, a failed receipt lookup must never turn that
  // successful mutation into a failure or cause the draft to be restored.
  const details: GitCommitDetails = {
    branch: branch || info.branch || 'Detached HEAD',
    stagedFiles: current.staged.length,
    message: message.trim(),
    pushStatus: 'local',
  }
  try {
    const { text } = await run(['log', '-1', '--format=%H%x00%B', 'HEAD', '--'], { readOnly: true })
    const separator = text.indexOf('\0')
    if (separator > 0 && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(text.slice(0, separator))) {
      details.id = text.slice(0, separator)
      details.message = text.slice(separator + 1).trim()
    }
  } catch { /* Git already committed; retain the known details. */ }
  if (step === 'commit') return { message: 'Committed staged changes locally.', committed: true, commitDetails: details }
  try {
    const updated = await push(run, Boolean(branch && branch !== info.branch))
    const pullRequest = step === 'pull-request' && updated.github
      ? updated.github + '/compare/' + encodeURIComponent(updated.target) + '?expand=1' : undefined
    return { message: 'Committed and pushed to ' + updated.remote + '/' + updated.target + '.', committed: true, pullRequest,
      commitDetails: { ...details, pushStatus: 'pushed', destination: updated.remote + '/' + updated.target } }
  } catch (error) {
    return { message: 'Commit saved locally. ' + (error instanceof WorkspaceAccessError ? error.message : 'Push failed.'), committed: true,
      commitDetails: { ...details, pushStatus: 'failed' } }
  }
}
