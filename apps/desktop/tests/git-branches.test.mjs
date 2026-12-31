import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm, realpath } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { registerHooks } from 'node:module'

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (!specifier.startsWith('.') || path.extname(specifier)) throw error
    return next(specifier + '.ts', context)
  }
} })
const { gitBranches, performGitAction } = await import('../electron/projects/projectGit.ts')

test('branch picker lists exact refs, switches safely, tracks remote-only branches and rejects stale listings', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'tidecode-branch-')))
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding:'utf8', windowsHide:true, stdio:['ignore','pipe','pipe'] }).trim()
  const put = (file, content) => writeFile(path.join(root,file),content)
  const get = file => readFile(path.join(root,file),'utf8')
  const request = (listed, name) => {
    const target = listed.branches.find(branch => branch.name === name)
    assert.ok(target, name)
    return {kind:'switch-branch',ref:target.ref,commit:target.commit,current:listed.current,head:listed.head}
  }
  const run = action => performGitAction(root, action, () => assert.fail('No trash'))
  try {
    git('init','-qb','main'); git('config','user.name','Fixture'); git('config','user.email','fixture@example.invalid')
    git('config','commit.gpgsign','false')
    await put('.gitignore','ignored.txt\n'); await put('base.txt','main'); await put('shared.txt','shared')
    git('add','.');git('commit','-qm','main')
    const main = git('rev-parse','HEAD')
    git('switch','-qc','feature/ui'); await put('base.txt','feature'); await put('ignored.txt','tracked feature')
    git('add','base.txt');git('add','-f','ignored.txt');git('commit','-qm','feature')
    const feature = git('rev-parse','HEAD')
    git('switch','-q','main')
    git('remote','add','origin','https://example.invalid/unused')
    git('update-ref','refs/remotes/origin/remote-only',feature)
    git('update-ref','refs/remotes/origin/main',main)
    git('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main')
    git('tag','release',main);git('tag','-a','annotated','-m','tag message',feature)
    let listed=await gitBranches(root)
    assert.equal(listed.current,'refs/heads/main')
    assert.deepEqual(listed.branches.map(branch=>branch.name),['feature/ui','main','origin/main','origin/remote-only','annotated','release'])
    assert.equal(listed.branches.find(branch=>branch.name==='annotated').commit,feature)
    assert.equal(listed.branches.find(branch=>branch.name==='annotated').subject,'feature')
    assert.equal(listed.branches.find(branch=>branch.name==='main').author,'Fixture')
    assert.ok(listed.branches.every(branch=>branch.relativeTime))
    await assert.rejects(run(request(listed,'origin/main')),/does not track/)
    assert.equal((await run(request(listed,'main'))).branch,'main')
    await put('ignored.txt','my ignored data')
    await assert.rejects(run(request(listed,'feature/ui')))
    assert.equal(await get('ignored.txt'),'my ignored data');assert.equal(git('branch','--show-current'),'main')
    await rm(path.join(root,'ignored.txt'))
    await put('base.txt','dirty')
    await assert.rejects(run(request(listed,'feature/ui')))
    assert.equal(await get('base.txt'),'dirty'); assert.equal(git('branch','--show-current'),'main')
    git('restore','base.txt')
    await put('shared.txt','non-conflicting edit')
    assert.equal((await run(request(listed,'feature/ui'))).branch,'feature/ui')
    assert.equal(await get('shared.txt'),'non-conflicting edit'); assert.equal(await get('base.txt'),'feature')
    await assert.rejects(run(request(listed,'origin/remote-only')),/current branch changed/)
    git('restore','shared.txt')
    listed=await gitBranches(root)
    const stale=request(listed,'origin/remote-only')
    git('update-ref','refs/remotes/origin/remote-only',main)
    await assert.rejects(run(stale),/selected branch changed/)
    git('update-ref','refs/remotes/origin/remote-only',feature)
    listed=await gitBranches(root)
    assert.equal((await run(request(listed,'origin/remote-only'))).branch,'remote-only')
    assert.equal(git('rev-parse','--abbrev-ref','@{upstream}'),'origin/remote-only')
    assert.equal(git('rev-parse','HEAD'),feature)
    listed=await gitBranches(root)
    assert.ok(listed.branches.some(branch=>branch.name==='origin/remote-only'))
    assert.equal(listed.branches.find(branch=>branch.name==='remote-only').upstream,'refs/remotes/origin/remote-only')
    assert.equal((await run(request(listed,'origin/remote-only'))).branch,'remote-only')
    git('branch','--set-upstream-to=origin/main','main')
    listed=await gitBranches(root)
    assert.equal((await run(request(listed,'origin/main'))).branch,'main')
    listed=await gitBranches(root)
    const createFromHead=name=>({kind:'create-branch',name,ref:'HEAD',commit:listed.head,current:listed.current,head:listed.head})
    for (const name of ['-bad','@{-1}','bad..name','main','bad name']) await assert.rejects(run(createFromHead(name)))
    assert.equal((await run(createFromHead('new/café'))).branch,'new/café')
    assert.equal(git('rev-parse','HEAD'),main)
    listed=await gitBranches(root)
    assert.equal((await run({...request(listed,'annotated'),kind:'create-branch',name:'from-tag'})).branch,'from-tag')
    assert.equal(git('rev-parse','HEAD'),feature)
    listed=await gitBranches(root)
    await assert.rejects(run(request(listed,'release')),/selected branch changed/)
    assert.equal((await run({...request(listed,'release'),kind:'detach-head'})).branch,'Detached HEAD')
    assert.equal(git('branch','--show-current'),'');assert.equal(git('rev-parse','HEAD'),main)
    listed=await gitBranches(root)
    assert.equal((await run(request(listed,'remote-only'))).branch,'remote-only')
    await assert.rejects(run({kind:'switch-branch',current:'refs/heads/remote-only',head:feature,ref:'--force',commit:main}),/selected branch changed/)
  } finally {
    await rm(root,{recursive:true,force:true,maxRetries:3})
  }
})
