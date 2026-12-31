import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtemp,realpath,writeFile,rm} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {tmpdir} from 'node:os'
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}
}})
const {gitSnapshot,readStagedCommitDiff}=await import('../electron/projects/projectGit.ts')
const {findGit}=await import('../electron/projects/projectGitRunner.ts')
const executable=findGit()
test('staged Git evidence streams beyond one MiB, includes late changes and excludes unstaged text',{skip:!executable},async t=>{
  const parent=await realpath(tmpdir()),root=await mkdtemp(path.join(parent,'tidecode-git-evidence-'))
  t.after(async()=>{assert.equal(path.dirname(await realpath(root)),parent);assert.ok(path.basename(root).startsWith('tidecode-git-evidence-'));await rm(root,{recursive:true,force:true})})
  const git=(...args)=>execFileSync(executable,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim()
  git('init','-b','main');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture')
  await writeFile(path.join(root,'baseline.txt'),'base\n');git('add','baseline.txt');git('commit','-m','chore: baseline')
  await writeFile(path.join(root,'a-generated.txt'),'x'.repeat(1_300_000))
  await writeFile(path.join(root,'zz-late.txt'),'important late behavior\n')
  await writeFile(path.join(root,'binary.bin'),Buffer.from([0,1,2,3]))
  git('add','--','a-generated.txt','zz-late.txt','binary.bin')
  await writeFile(path.join(root,'zz-late.txt'),'UNSTAGED_SECRET\n')
  const before=await gitSnapshot(root)
  assert.equal(before.kind,'repository')
  const evidence=await readStagedCommitDiff(root,before.version,before.branch,new AbortController().signal)
  assert.equal(evidence.fullDiff,undefined)
  assert.ok(evidence.diffBytes>1024*1024)
  assert.deepEqual(evidence.files.map(file=>file.path),['a-generated.txt','binary.bin','zz-late.txt'])
  assert.equal(evidence.files[1].added,null)
  assert.ok(evidence.excerpts.some(x=>x.includes('important late behavior')))
  assert.ok(!JSON.stringify(evidence).includes('UNSTAGED_SECRET'))
  assert.equal((await gitSnapshot(root)).version,before.version,'Evidence never changes index or worktree')
  const abort=new AbortController();abort.abort()
  await assert.rejects(readStagedCommitDiff(root,before.version,before.branch,abort.signal),{name:'AbortError'})
  git('add','zz-late.txt')
  await assert.rejects(readStagedCommitDiff(root,before.version,before.branch,new AbortController().signal),/repository changed/)
})
