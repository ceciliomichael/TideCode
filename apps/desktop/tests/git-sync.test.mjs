import test from 'node:test'
import assert from 'node:assert/strict'
import child from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { registerHooks, syncBuiltinESMExports } from 'node:module'

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (!specifier.startsWith('.') || path.extname(specifier)) throw error
    return next(specifier + '.ts', context)
  }
} })

const { gitSnapshot, performGitAction } = await import('../electron/projects/projectGit.ts')

test('Sync Changes only integrates fast-forwards or publishes reviewed commits, preserves work, and stops before the next step', async t => {
  const temp = await mkdtemp(path.join(await realpath(tmpdir()), 'tidecode-git-sync-'))
  const canonicalTemp = await realpath(temp)
  const savedHome = [process.env.HOME, process.env.USERPROFILE, process.env.XDG_CONFIG_HOME]
  const home = path.join(temp, 'home'), remote = path.join(temp, 'remote.git'), local = path.join(temp, 'local'), other = path.join(temp, 'other')
  await mkdir(home)
  process.env.HOME = home; process.env.USERPROFILE = home; process.env.XDG_CONFIG_HOME = home
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
  const git = (dir, ...args) => child.execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8', windowsHide: true, stdio: ['ignore','pipe','pipe'] }).trim()
  const config = dir => { git(dir, 'config', 'user.name', 'TideCode fixture'); git(dir, 'config', 'user.email', 'fixture@example.invalid'); git(dir, 'config', 'commit.gpgsign', 'false') }
  const commit = async (dir, file, value) => { await writeFile(path.join(dir,file), value); git(dir,'add',file); git(dir,'commit','-qm',value) }
  const action = snapshot => ({kind:'sync', id:'fixture', branch:snapshot.branch, upstream:snapshot.upstream, version:snapshot.version})
  const run = (snapshot, signal) => performGitAction(local, action(snapshot), () => assert.fail('No discard'), signal)
  const tip = dir => git(dir, 'rev-parse', 'HEAD')
  const remoteTip = () => git(remote, 'rev-parse', 'refs/heads/main')
  const counts = snapshot => [snapshot.ahead, snapshot.behind]
  t.after(async () => {
    for (const [i, key] of ['HOME','USERPROFILE','XDG_CONFIG_HOME'].entries()) { if (savedHome[i] === undefined) delete process.env[key]; else process.env[key] = savedHome[i] }
    assert.equal(path.dirname(await realpath(temp)),path.dirname(canonicalTemp)); assert.ok(path.basename(canonicalTemp).startsWith('tidecode-git-sync-'))
    await rm(canonicalTemp,{recursive:true,force:true,maxRetries:3})
  })
  git(temp,'init','--bare','-q','-b','main',remote)
  git(temp,'clone','-q',remote,local); config(local)
  await commit(local,'base.txt','base'); git(local,'push','-qu','origin','main')
  git(temp,'clone','-q',remote,other); config(other)
  assert.deepEqual(counts(await gitSnapshot(local)),[0,0])
  await commit(local,'local.txt','outgoing')
  let snapshot=await gitSnapshot(local)
  assert.deepEqual(counts(snapshot),[1,0])
  assert.equal((await run(snapshot)).syncDetails.pushed,1)
  assert.equal(remoteTip(),tip(local)); assert.deepEqual(counts(await gitSnapshot(local)),[0,0])
  git(other,'pull','--ff-only','-q'); await commit(other,'incoming.txt','incoming'); git(other,'push','-q')
  git(local,'fetch','-q')
  snapshot=await gitSnapshot(local); assert.deepEqual(counts(snapshot),[0,1])
  assert.equal((await run(snapshot)).syncDetails.pulled,1)
  assert.equal(tip(local),remoteTip()); assert.equal(await readFile(path.join(local,'incoming.txt'),'utf8'),'incoming')
  await commit(local,'next.txt','local-diverged'); await commit(other,'other.txt','remote-diverged'); git(other,'push','-q')
  snapshot=await gitSnapshot(local); assert.deepEqual(counts(snapshot),[1,0],'Locally cached upstream can lag the real remote')
  const divergedLocal=tip(local), divergedRemote=remoteTip()
  await assert.rejects(run(snapshot),/diverged/); assert.equal(tip(local),divergedLocal); assert.equal(remoteTip(),divergedRemote)
  snapshot=await gitSnapshot(local); assert.deepEqual(counts(snapshot),[1,1],'Sync fetches the actual upstream before deciding what to do')
  await writeFile(path.join(local,'base.txt'),'dirty'); snapshot=await gitSnapshot(local)
  await assert.rejects(run(snapshot),/Commit or stash/); assert.equal(await readFile(path.join(local,'base.txt'),'utf8'),'dirty')
  git(local,'restore','base.txt'); snapshot=await gitSnapshot(local)
  git(local,'switch','-qc','without-upstream'); const noUpstream=await gitSnapshot(local)
  assert.equal(noUpstream.upstream,''); assert.deepEqual(counts(noUpstream),[0,0])
  await assert.rejects(run(noUpstream),/Configure an upstream/)
  git(local,'switch','-q','main')
  await assert.rejects(run({...snapshot, branch:'without-upstream'}),/repository changed/)
  git(local,'remote','set-url','origin',path.join(temp,'missing.git'))
  await assert.rejects(run(await gitSnapshot(local)),/Fetch failed/)
  assert.equal(tip(local),divergedLocal); assert.equal(remoteTip(),divergedRemote)
  await writeFile(path.join(local,'base.txt'),'dirty during failed remote')
  await assert.rejects(run(await gitSnapshot(local)),/Commit or stash/)
  assert.equal(await readFile(path.join(local,'base.txt'),'utf8'),'dirty during failed remote')
  git(local,'restore','base.txt')
  git(local,'remote','set-url','origin',remote)
  const controller=new AbortController(); controller.abort()
  assert.equal((await run(await gitSnapshot(local),controller.signal)).syncDetails.stopped,true)
  // Stop during a real fetch is cooperative: allow that operation to finish,
  // then refuse to integrate/push. Observe the command boundary only.
  const duringFetch=new AbortController(), original=child.execFile
  child.execFile=function(exe,args,options,callback){
    return original.call(this,exe,args,options,(err,stdout,stderr)=>{
      if(args.includes('fetch')) duringFetch.abort()
      callback(err,stdout,stderr)
    })
  }
  syncBuiltinESMExports()
  try { assert.equal((await run(await gitSnapshot(local),duringFetch.signal)).syncDetails.stopped,true) }
  finally { child.execFile=original; syncBuiltinESMExports() }
  assert.equal(tip(local),divergedLocal); assert.equal(remoteTip(),divergedRemote)
  // Commit flow stays separate: a local staged commit does not sync until
  // the explicit Sync action is clicked.
  await writeFile(path.join(local,'commit-only.txt'),'stage'); git(local,'add','commit-only.txt'); snapshot=await gitSnapshot(local)
  const result=await performGitAction(local,{kind:'commit',message:'commit only',branch:'',step:'commit',version:snapshot.version},()=>assert.fail())
  assert.equal(result.committed,true); assert.equal(result.commitDetails.pushStatus,'local'); assert.equal(remoteTip(),divergedRemote)
})
