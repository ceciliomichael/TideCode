import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,unlink,realpath,rm,rmdir,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {registerHooks} from 'node:module'
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}}})
const {WorkspaceInstructionCache}=await import('../electron/ai/codeMode/workspaceInstructions.ts')
const {codeModeExample}=await import('../src/shared/codeModePrompt.ts')
const {preflightMessages}=await import('../electron/ai/codeMode/preflight.ts')
const signal=()=>new AbortController().signal
async function fixture(t){
  const parent=await realpath(tmpdir()),dir=await mkdtemp(path.join(parent,'tidecode-instructions-'))
  t.after(async()=>{assert.equal(path.dirname(await realpath(dir)),parent);assert.ok(path.basename(dir).startsWith('tidecode-instructions-'));await rm(dir,{recursive:true,force:true})})
  return dir
}

test('automatic read actually loads every root instruction, caches only unchanged per-thread reads, and tracks addition/removal',async t=>{
  const dir=await fixture(t)
  await writeFile(path.join(dir,'agents.md'),'FIRST\n  second\n')
  await mkdir(path.join(dir,'nested'));await writeFile(path.join(dir,'nested','AGENTS.md'),'NESTED PRIVATE')
  await writeFile(path.join(dir,'CLAUDE.md'),'CLAUDE RULE')
  const cache=new WorkspaceInstructionCache()
  const first=await cache.read('a',dir,signal())
  assert.deepEqual(first.map(r=>[r.result.kind,r.result.path]),[['file','agents.md']])
  assert.equal(first[0].result.text,'FIRST\n  second\n')
  assert.doesNotMatch(JSON.stringify(first),/NESTED PRIVATE|CLAUDE RULE|INSTRUCTIONS.md/)
  assert.equal((await cache.read('a',dir,signal()))[0],first[0],'Actual unchanged result reused')
  await writeFile(path.join(dir,'agents.md'),'UPDATED RULE with new size')
  await unlink(path.join(dir,'CLAUDE.md'))
  await writeFile(path.join(dir,'INSTRUCTIONS.md'),'NEW ROOT RULE')
  const changed=await cache.read('a',dir,signal())
  assert.equal(changed[0].result.text,'UPDATED RULE with new size')
  assert.doesNotMatch(JSON.stringify(changed),/CLAUDE RULE|FIRST|NEW ROOT RULE/)
  assert.notEqual(changed[0],first[0])
  assert.deepEqual(await cache.read('b',dir,signal()),changed)
  assert.notEqual((await cache.read('b',dir,signal()))[0],changed[0],'Each chat owns its cached read')
  assert.deepEqual(await cache.read('b',null,signal()),[],'Unbound chat never gets workspace contents')
})
test('preflight respects actual files and aborts; matched hidden read results never enter the primer',async t=>{
  const dir=await fixture(t),root=path.join(dir,'root')
  await mkdir(root);await mkdir(path.join(root,'AGENTS.md'))
  await writeFile(path.join(dir,'outside.md'),'OUTSIDE PRIVATE')
  try{await symlink(path.join(dir,'outside.md'),path.join(root,'CLAUDE.md'),'file')}catch(error){if(!['EPERM','EACCES'].includes(error.code))throw error}
  const cache=new WorkspaceInstructionCache()
  assert.deepEqual(await cache.read('a',root,signal()),[])
  const controller=new AbortController();controller.abort()
  await assert.rejects(cache.read('a',root,controller.signal))
  await writeFile(path.join(root,'INSTRUCTIONS.md'),'IGNORED RULE')
  await rmdir(path.join(root,'AGENTS.md'))
  await writeFile(path.join(root,'AGENTS.md'),'CURRENT RULE')
  const calls=await cache.read('a',root,signal())
  const paired=preflightMessages(calls)
  assert.equal(paired[0].role,'assistant')
  assert.equal(paired[1].role,'tool')
  assert.equal(paired[0].content[0].toolCallId,paired[1].content[0].toolCallId)
  assert.match(paired[1].content[0].output.value,/CURRENT RULE/)
  assert.doesNotMatch(JSON.stringify(paired),/OUTSIDE PRIVATE|IGNORED RULE/)
  assert.doesNotMatch(JSON.stringify(codeModeExample),/CURRENT RULE|INSTRUCTIONS.md/)
})

test('static preview Describe contracts equal real guarded registry results',async()=>{
  const {describePreflight,previewDescribePreflight}=await import('../electron/ai/codeMode/preflight.ts')
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const registry=createWorkspaceRegistry(async()=>null,undefined,{mode:'Manual',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()})
  assert.deepEqual(previewDescribePreflight(false),await describePreflight(registry.dispatch,false,signal()))
})
