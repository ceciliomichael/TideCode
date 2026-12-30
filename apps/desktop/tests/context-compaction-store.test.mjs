import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ChatStore } from '../electron/chat/chatStore.ts'
import { defaultContextCompaction } from '../src/shared/contextCompaction.ts'

const request=(id,threadId='thread',text=id,profileId='profile')=>({id,threadId,projectId:'project',title:'Fixture',profileId,model:'test',text,approvalMode:'Full access'})
const marker=(id,summary='Condensed previous work.')=>({id,label:'Context compacted',kind:'compaction',summary,beforeTokens:12000,afterTokens:3500,model:'summary-model',at:Date.now()})
const done=(store,id,text=id)=>store.checkpoint(id,text,'',2,null,{id,type:'completed'})
const openRaw=home=>new DatabaseSync(path.join(home,'.tidecode','v2','chats.sqlite'))
const fixture=async t=>{
 const parent=await realpath(tmpdir()),home=await mkdtemp(path.join(parent,'tidecode-compact-store-'))
 t.after(async()=>{assert.equal(path.dirname(await realpath(home)),parent);assert.ok(path.basename(home).startsWith('tidecode-compact-store-'));await rm(home,{recursive:true,force:true})})
 return home
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLVsAAAAASUVORK5CYII=','base64')
const call={role:'assistant',content:[{type:'reasoning',text:'provider reasoning',providerOptions:{openai:{opaque:'private-provider-payload'}}},{type:'tool-call',toolCallId:'image-call',toolName:'exec',input:{code:'return await tools.read({path:"photo.png"})'},providerOptions:{openai:{itemId:'provider-specific'}}}]}

test('Compaction atomically checkpoints exact active history, survives reopen and branch, and is reversible by turn replacement',async t=>{
 const home=await fixture(t);let store=new ChatStore(home)
 try {
   await store.begin(request('old'))
   // Genuine raw history exceeds both former full-tail limits. It is kept,
   // never sent after a surviving summary owns the prefix.
   const longRaw=[{role:'assistant',content:'x'.repeat(2_050_000)},...Array.from({length:505},(_,i)=>({role:'assistant',content:'Original '+i}))]
   await store.saveProviderHistory('old','profile',longRaw)
   await done(store,'old','Original visible answer')
   const rawBefore=[]
   await store.begin({...request('owner'),approvalMode:'Approve for me'},undefined,undefined,rawBefore)
   assert.ok(rawBefore.length>500);assert.equal(rawBefore[1].content,longRaw[0].content)
   assert.match(rawBefore.at(-1).content,/<tool_options>/)
   const snapshot=await store.saveReadImage('thread',png,'image/png')
   const image={role:'tool',content:[{type:'tool-result',toolCallId:'image-call',toolName:'exec',output:{type:'text',value:'Image metadata'},providerOptions:{openai:{id:'strip on switch'},tidecode:{readImages:[{id:snapshot,path:'photo.png',mediaType:'image/png',width:1,height:1,byteLength:png.length}]}}}]}
   const first=[call,image]
   const projection=[{role:'user',content:'<context_summary>Condensed previous work.</context_summary>'},rawBefore.at(-1),...first]
   await store.saveProviderHistory('owner','profile',first)
   await assert.rejects(store.saveCompaction('owner','profile',1,projection,marker('bad')),/saved provider step/)
   await assert.rejects(store.saveCompaction('owner','other',2,projection,marker('bad')),/checkpoint/)
   const receipt=marker('compacted')
   const estimate={usedTokens:400,conversationTokens:300,systemTokens:100,contextWindowTokens:1024}
   await store.saveCompaction('owner','profile',2,projection,receipt,estimate)
   assert.deepEqual((await store.read('thread')).at(-1).live.contextEstimate,estimate)
   assert.deepEqual((await store.read('thread')).at(-1).live.toolReceipts,[receipt])
   await assert.rejects(store.saveProviderHistory('owner','profile',[{role:'assistant',content:'altered'},image]),/checkpoint changed/)
   const suffix={role:'assistant',content:[{type:'text',text:'Finished after compaction',providerOptions:{openai:{itemId:'keep'}}}]}
   await store.saveProviderHistory('owner','profile',[...first,suffix]);await done(store,'owner','Finished after compaction')
   const raw=openRaw(home)
   assert.deepEqual(JSON.parse(raw.prepare('SELECT provider_json FROM turns WHERE run_id=?').get('old').provider_json).messages,longRaw)
   assert.deepEqual(JSON.parse(raw.prepare('SELECT provider_json FROM turns WHERE run_id=?').get('owner').provider_json).messages,[...first,suffix]);raw.close()
   assert.equal((await store.read('thread'))[1].text,'Original visible answer')
   await store.close();store=new ChatStore(home)
   assert.deepEqual((await store.readActivity('thread','owner')).toolReceipts,[receipt])
   assert.deepEqual((await store.read('thread')).at(-1).live.contextEstimate,estimate)
   const after=[];await store.begin({...request('next'),approvalMode:'Approve for me'},undefined,undefined,after)
   assert.deepEqual(after,[...projection,suffix,{role:'user',content:'next'}]);await done(store,'next','next reply')
   // A branch before compaction keeps its full genuine history; a later
   // branch reuses the exact checkpoint and image snapshot from its prefix.
   const oldBranch=await store.branch('thread','old')
   const full=[];await store.begin(request('old-branch-next',oldBranch.id),undefined,undefined,full)
   assert.deepEqual(full,[{role:'user',content:'old'},...longRaw,{role:'user',content:'old-branch-next'}]);await done(store,'old-branch-next')
   const branch=await store.branch('thread','owner')
   assert.deepEqual((await store.read(branch.id)).at(-1).live.contextEstimate,estimate)
   assert.deepEqual(await store.readReadImage(branch.id,snapshot),{bytes:png,mediaType:'image/png'})
   const copied=[];await store.begin({...request('branch-next',branch.id),approvalMode:'Approve for me'},undefined,undefined,copied)
   assert.deepEqual(copied,[...projection,suffix,{role:'user',content:'branch-next'}]);await done(store,'branch-next')
   // Cross-profile replay preserves only generic matched calls/results, and
   // keeps host-owned image references while stripping provider internals.
   const changed=[];await store.begin({...request('switched','thread','switch','other'),switchFromProfileId:'profile'},undefined,undefined,changed)
   const serialized=JSON.stringify(changed)
   assert.doesNotMatch(serialized,/private-provider-payload|provider-specific|strip on switch|provider reasoning/)
   assert.match(serialized,/image-call/);assert.match(serialized,new RegExp(snapshot.replace('.','\\.')))
   await done(store,'switched')
   // Replacing the owning turn removes its summary and later turns, waking
   // the original complete raw prefix. The separate branch is untouched.
   const replacement=[];await store.begin({...request('replacement','thread','replace','other'),replace:{turnId:'owner',expectedTailId:'switched'}},undefined,undefined,replacement)
   assert.equal(replacement[0].content,'old');assert.ok(replacement.length>500)
   assert.doesNotMatch(JSON.stringify(replacement),/Condensed previous work|image-call/)
   assert.equal((await store.read('thread')).length,4);assert.equal((await store.read(branch.id)).length,6)
 }finally{await store.close()}
})

test('Compaction checkpoint and marker commit atomically, and its migration preserves old rows',async t=>{
 const home=await fixture(t);let store=new ChatStore(home)
 try{
   await store.begin(request('migrated'));await done(store,'migrated');await store.close()
   const old=openRaw(home);old.exec('ALTER TABLE turns DROP COLUMN compaction_json; PRAGMA user_version=9;');old.close()
   store=new ChatStore(home);assert.equal((await store.read('thread')).length,2)
   await store.begin(request('new'))
   const estimate={usedTokens:400,conversationTokens:300,systemTokens:100}
   await store.saveCompaction('new','profile',0,[{role:'user',content:'First summary'},{role:'user',content:'new'}],marker('first'),estimate)
   // Filling the receipt budget causes the entire next save to roll back,
   // preserving the last valid projection instead of an invisible checkpoint.
   for(let i=0;i<63;i++)await store.appendToolReceipt('new',{id:'ordinary'+i,label:'Inspected',kind:'list',path:'',entries:[]})
   await assert.rejects(store.saveCompaction('new','profile',0,[{role:'user',content:'Should not be committed'}],marker('second'),{...estimate,usedTokens:900}),/activity limit/i)
   const raw=openRaw(home);const saved=raw.prepare('SELECT compaction_json,tool_receipts_json,provider_json,context_json FROM turns WHERE run_id=?').get('new')
   assert.equal(raw.prepare('PRAGMA user_version').get().user_version,10)
   assert.match(saved.compaction_json,/First summary/);assert.doesNotMatch(saved.compaction_json,/Should not be committed/)
   assert.equal(JSON.parse(saved.tool_receipts_json).filter(r=>r.kind==='compaction').length,1);assert.equal(saved.provider_json,null);assert.deepEqual(JSON.parse(saved.context_json),estimate);raw.close()
   await done(store,'new')
   await store.close();store=new ChatStore(home)
   const trace=[];await store.begin(request('following'),undefined,undefined,trace)
   assert.deepEqual(trace,[{role:'user',content:'First summary'},{role:'user',content:'new'},{role:'user',content:'following'}]);await done(store,'following')
   // Corrupt checkpoints fail rather than falling back to a different history.
   const tamper=openRaw(home);const row=tamper.prepare('SELECT compaction_json FROM turns WHERE run_id=?').get('new');const altered=JSON.parse(row.compaction_json);altered.history[0].content='modified';tamper.prepare('UPDATE turns SET compaction_json=? WHERE run_id=?').run(JSON.stringify(altered),'new');tamper.close()
   await assert.rejects(store.branch('thread','following'),/checkpoint changed/)
   await assert.rejects(store.begin(request('broken'),undefined,undefined,[]),/checkpoint changed/)
   await store.update('thread',{archived:true});await store.deleteArchived('thread')
   const deleted=openRaw(home);assert.equal(deleted.prepare('SELECT count(*) AS count FROM turns').get().count,0);deleted.close()
 }finally{await store.close()}
})

test('Queued compaction settings are durable and pinned when consumed; legacy queue stays compatible',async t=>{
 const home=await fixture(t);const store=new ChatStore(home)
 try {
   await store.begin(request('one'))
   const base={id:'queued',threadId:'thread',runId:'one',projectId:'project',text:'queued text',draft:{text:'queued text',mentions:[]},behavior:'queue',profileId:'profile',model:'test',approvalMode:'Full access'}
   const settings={...defaultContextCompaction,enabled:false}
   await store.enqueueFollowUp({...base,contextCompaction:settings},base.text)
   assert.deepEqual((await store.followUps())[0].contextCompaction,settings)
   await done(store,'one')
   const follow={...request('two','thread',base.text),followUpId:base.id}
   await assert.rejects(store.begin({...follow,contextCompaction:defaultContextCompaction}),/pending message changed/)
   await store.begin({...follow,contextCompaction:settings});await done(store,'two')
   await store.enqueueFollowUp({...base,id:'legacy',runId:'two'},base.text)
   await store.begin({...request('three','thread',base.text),followUpId:'legacy',contextCompaction:settings});await done(store,'three')
   assert.deepEqual(await store.followUps(),[])
 }finally{await store.close()}
})


test('Repeated compactions in one turn retain every marker and replay only the newest step boundary; Revert preview is non-destructive',async t=>{
 const home=await fixture(t);const store=new ChatStore(home)
 try{
   await store.begin(request('one'))
   const first=marker('first'),second=marker('second','New summary')
   const step1={role:'assistant',content:'step 1'},step2={role:'assistant',content:'step 2'}
   await store.saveProviderHistory('one','profile',[step1])
   await store.saveCompaction('one','profile',1,[{role:'user',content:'first summary'},step1],first)
   await store.saveProviderHistory('one','profile',[step1,step2])
   const latest=[{role:'user',content:'second summary'},{role:'user',content:'one'},step2]
   await store.saveCompaction('one','profile',2,latest,second)
   await store.saveProviderHistory('one','profile',[step1,step2,{role:'assistant',content:'final'}]);await done(store,'one','final')
   const preview={id:'preview',threadId:'thread',turnId:'one',tailId:'one',projectId:'project',root:null,changes:[],state:'preview',inflight:null,ownerPid:process.pid}
   await store.createRollback(preview)
   assert.deepEqual((await store.readActivity('thread','one')).toolReceipts,[first,second])
   await assert.rejects(store.begin(request('blocked'),undefined,undefined,[]),/pending workspace revert/)
   await store.clearRollback('preview')
   const resumed=[];await store.begin(request('resumed'),undefined,undefined,resumed)
   assert.deepEqual(resumed,[...latest,{role:'assistant',content:'final'},{role:'user',content:'resumed'}]);await done(store,'resumed')
 }finally{await store.close()}
})
