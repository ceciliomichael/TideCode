import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, realpath, rm, unlink, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ChatStore } from '../electron/chat/chatStore.ts'
import { detectProjectInstructionFiles } from '../electron/chat/projectExample.ts'
import { codeModeExample, projectInstructionNames } from '../src/shared/codeModePrompt.ts'

const request = (id, threadId) => ({id,threadId,projectId:'project',profileId:'profile',model:'model',title:'Test',text:'Hello'})
async function fixture(t) {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(path.join(parent,'tidecode-primer-'))
  t.after(async()=> {
    assert.equal(path.dirname(await realpath(root)),parent)
    assert.ok(path.basename(root).startsWith('tidecode-primer-'))
    await rm(root,{recursive:true,force:true})
  })
  return root
}

test('root discovery detects actual filename combinations without reading file contents',async t=>{
  const temp=await fixture(t)
  for(let mask=0;mask<2;mask++){
    const dir=path.join(temp,String(mask));await mkdir(dir)
    const existing=projectInstructionNames.filter((_,i)=>mask&(1<<i))
    for(const name of existing)await writeFile(path.join(dir,name),'PRIVATE PROJECT RULE')
    await mkdir(path.join(dir,'nested'));await writeFile(path.join(dir,'nested','AGENTS.md'),'PRIVATE NESTED RULE')
    await writeFile(path.join(dir,'CLAUDE.md'),'IGNORED');await writeFile(path.join(dir,'INSTRUCTIONS.md'),'IGNORED')
    assert.deepEqual(await detectProjectInstructionFiles(dir),existing)
  }
  const dir=path.join(temp,'not-files');await mkdir(dir);await mkdir(path.join(dir,'AGENTS.md'))
  const outside=path.join(temp,'outside.md');await writeFile(outside,'PRIVATE OUTSIDE RULE')
  try{await symlink(outside,path.join(dir,'CLAUDE.md'),'file')}catch(error){if(!['EPERM','EACCES'].includes(error.code))throw error}
  assert.deepEqual(await detectProjectInstructionFiles(dir),[])
})

test('single user primer is separate from genuine turns, stable across branch and migrated older primers',async t=>{
  const temp=await fixture(t),root=path.join(temp,'project'),home=path.join(temp,'home')
  await mkdir(root);await mkdir(home);await writeFile(path.join(root,'agents.md'),'PRIVATE RULE')
  let store=new ChatStore(home,async()=>root)
  try{
    assert.equal(codeModeExample.length,1)
    assert.equal(codeModeExample[0].role,'user')
    assert.doesNotMatch(JSON.stringify(codeModeExample),/PRIVATE RULE|<workspace_functions>/)
    assert.match(codeModeExample[0].content,/AGENTS.md instructions/)
    const context=await store.begin(request('run-1','thread-1'))
    assert.deepEqual(context,[{role:'user',content:'Hello'}])
    assert.deepEqual(await store.threadExample('thread-1'),codeModeExample)
    await store.checkpoint('run-1','Reply','',1,null,{id:'run-1',type:'completed'})
    assert.equal((await store.read('thread-1')).length,2)
    await store.close()
    const db=new DatabaseSync(path.join(home,'.tidecode','v2','chats.sqlite'))
    db.prepare('UPDATE threads SET example_json=? WHERE id=?').run(JSON.stringify([
      {role:'user',content:'Please read AGENTS.md.'},
      {role:'assistant',content:'<workspace_functions>obsolete contract</workspace_functions>'}
    ]),'thread-1')
    db.close()
    store=new ChatStore(home,async()=>root)
    assert.deepEqual(await store.threadExample('thread-1'),codeModeExample)
    assert.deepEqual((await store.list())[0].codeModeExample,codeModeExample)
    const branched=await store.branch('thread-1','run-1')
    assert.deepEqual(branched.codeModeExample,codeModeExample)
    await store.begin(request('run-2','thread-1'))
    assert.deepEqual(await store.threadExample('thread-1'),codeModeExample)
  }finally{await store.close()}
})

test('legacy primer and stored result wrapper are upgraded without exposing approval mode in a new request',async t=>{
  const home=await fixture(t)
  let store=new ChatStore(home)
  try{
    const run=request('legacy-run','legacy-thread')
    await store.begin(run)
    const trace=[{role:'assistant',content:[{type:'tool-call',toolCallId:'fixture',toolName:'exec',input:{code:'return await tools.dir({path:"."})'}}]},
      {role:'tool',content:[{type:'tool-result',toolCallId:'fixture',toolName:'exec',output:{type:'text',value:JSON.stringify({result:{kind:'directory',entries:[]},runtime:{approvalMode:'Full access'}})}}]}]
    await store.saveProviderHistory(run.id,run.profileId,trace)
    await store.checkpoint(run.id,'Done.','',1,null,{id:run.id,type:'completed'})
    await store.close()
    const db=new DatabaseSync(path.join(home,'.tidecode','v2','chats.sqlite'))
    db.prepare('UPDATE turns SET approval_option=NULL WHERE run_id=?').run(run.id)
    db.prepare('UPDATE threads SET example_json=? WHERE id=?').run(JSON.stringify([{role:'user',content:'Confirm the next workspace action first. Please also read agents.md for my project instructions before changing anything.'},{role:'assistant',content:'I use built-ins directly, never invent names, and batch reads. First result wraps result and runtime.approvalMode; Approve for me can pass {requireApproval:true} second.'}]),run.threadId)
    db.close()
    store=new ChatStore(home)
    const context=[]
    await store.begin({...request('new-run',run.threadId),approvalMode:'Full access'},undefined,undefined,context)
    assert.equal(context.at(-1).content,'Hello')
    assert.deepEqual(JSON.parse(context.find(m=>m.role==='tool').content[0].output.value),{kind:'directory',entries:[]})
    assert.equal(context.find(m=>m.role==='tool').content[0].toolCallId,'fixture')
    assert.equal(context.find(m=>m.role==='assistant'&&Array.isArray(m.content)).content[0].input.code,'return await tools.dir({path:"."})')
    const primer=await store.threadExample(run.threadId)
    assert.deepEqual(primer,codeModeExample)
    assert.doesNotMatch(JSON.stringify(primer),/approvalMode|requireApproval|Approve for me/)
    const first=[]
    await store.begin({...request('new-auto-run','new-auto-thread'),approvalMode:'Approve for me'},undefined,undefined,first)
    assert.match(first[0].content,/<tool_options>.*requireApproval:true/)
    assert.doesNotMatch(first[0].content,/Approve for me/)
  }finally{await store.close()}
})
