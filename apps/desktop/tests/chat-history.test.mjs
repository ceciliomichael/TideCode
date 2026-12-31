import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, rm, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { ChatStore } from '../electron/chat/chatStore.ts'
import { advanceAssistantText, finalAssistantText } from '../src/shared/reasoningTimeline.ts'

const request = (id, threadId = 'thread-1', projectId = 'project-1') => ({ id,threadId,projectId,title:'Fixture chat',profileId:'account-1',model:'gpt-6.1-sol',text:'Hello' })

test('branch atomically copies only the completed prefix, preserving mentions and independent identities', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-branch-'))
  let store = new ChatStore(home)
  try {
    const draft={text:'@main.ts',mentions:[{start:0,end:8,label:'@main.ts',path:'src/main.ts',kind:'file'}]}
    await store.begin({...request('source-1'),text:'@src/main.ts',draft},undefined,'@C:\\fixture\\src\\main.ts')
    await store.checkpoint('source-1','First reply','Summary',2,1,{id:'source-1',type:'completed',usage:{inputTokens:4,outputTokens:6}})
    await store.begin({...request('source-2'),text:'Second question'})
    await store.checkpoint('source-2','Second reply','',3,null,{id:'source-2',type:'completed'})
    await store.begin({...request('source-3'),text:'Running question'})
    const before=await store.read('thread-1')
    await assert.rejects(store.branch('thread-1','source-3'),/completed/)
    await assert.rejects(store.branch('other','source-1'),/completed/)
    const branch=await store.branch('thread-1','source-1')
    assert.equal(branch.title,'Branch · Fixture chat'); assert.equal(branch.projectId,'project-1'); assert.equal(branch.providerProfileId,'account-1'); assert.equal(branch.pinned,false); assert.equal(branch.archived,false)
    const copied=await store.read(branch.id)
    assert.equal(copied.length,2); assert.deepEqual(copied[0].draft,draft)
    assert.notEqual(copied[0].turnId,before[0].turnId); assert.equal(copied[0].turnId,copied[1].live.id)
    assert.deepEqual({...copied[0],turnId:before[0].turnId},before[0]); assert.deepEqual({...copied[1],live:{...copied[1].live,id:before[1].live.id}},before[1])
    assert.deepEqual(await store.read('thread-1'),before)
    const context=await store.begin({...request('branch-next',branch.id),text:'Continue branch'})
    assert.deepEqual(context,[{role:'user',content:'@C:\\fixture\\src\\main.ts'},{role:'assistant',content:'First reply'},{role:'user',content:'Continue branch'}])
    await store.checkpoint('branch-next','Branch reply','',4,null,{id:'branch-next',type:'completed'})
    assert.deepEqual(await store.read('thread-1'),before)
    await store.close(); store=new ChatStore(home)
    assert.equal((await store.read(branch.id)).at(-1).text,'Branch reply')
    assert.equal((await store.read('thread-1')).at(-1).live.id,'source-3')
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('chat history durably saves messages and metadata, isolates projects, and deletes only archived inactive threads', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-'))
  let store = new ChatStore(home)
  try {
    assert.deepEqual(await store.begin(request('run-1')),[{role:'user',content:'Hello'}])
    await assert.rejects(store.begin(request('run-duplicate')), /UNIQUE/i)
    await store.checkpoint('run-1','Partial','Thinking',10,9)
    assert.equal((await store.read('thread-1'))[1].text,'Partial')
    await store.checkpoint('run-1','Finished','Thinking',10,9,{ id:'run-1',type:'completed',usage:{inputTokens:2,outputTokens:3} })
    await store.update('thread-1',{ title:'Renamed' }); await store.update('thread-1',{ pinned:true })
    await store.close(); store = new ChatStore(home)
    const metadata = await store.list()
    assert.equal(metadata[0].title,'Renamed'); assert.equal(metadata[0].pinned,true); assert.ok(!('messages' in metadata[0]))
    assert.deepEqual((await store.read('thread-1'))[1].live.usage,{inputTokens:2,outputTokens:3})
    await assert.rejects(store.begin(request('wrong-project','thread-1','project-2')), /another account or project/)
    await assert.rejects(store.deleteArchived('thread-1'), /Only inactive archived/)
    await store.update('thread-1',{ archived:true }); assert.equal((await store.list())[0].archived,true); assert.equal((await store.list())[0].pinned,false)
    await store.close(); store = new ChatStore(home)
    assert.equal((await store.list())[0].archived,true)
    await store.update('thread-1',{ archived:false })
    assert.deepEqual(await store.begin({...request('run-2'),text:'Continue'}),[{role:'user',content:'Hello'},{role:'assistant',content:'Finished'},{role:'user',content:'Continue'}])
    await store.update('thread-1',{ archived:true }); await assert.rejects(store.deleteArchived('thread-1'))
    await store.checkpoint('run-2','Stopped','',12,null,{id:'run-2',type:'cancelled'})
    await store.deleteArchived('thread-1'); await store.close(); store = new ChatStore(home)
    assert.deepEqual(await store.list(),[]); await assert.rejects(store.read('thread-1'), /not found/)
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('stable reverted chats can be archived, restored and deleted without altering peer journals', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-archive-revert-'))
  let store=new ChatStore(home)
  try {
    for(const [id,thread] of [['turn-a','thread-a'],['turn-b','thread-b']]){
      await store.begin(request(id,thread))
      await store.checkpoint(id,'Done','',1,null,{id,type:'completed'})
      await store.createRollback({id:'revert-'+thread,threadId:thread,turnId:id,tailId:id,projectId:'project-1',root:null,changes:[],state:'preview',inflight:null,ownerPid:process.pid,draft:{text:thread,mentions:[]}})
    }
    const first=await store.revertById('revert-thread-a')
    const peer=await store.revertById('revert-thread-b')
    await store.update('thread-a',{archived:true})
    await store.close();store=new ChatStore(home)
    assert.equal((await store.list()).find(t=>t.id==='thread-a').archived,true)
    assert.deepEqual(await store.revertById(first.id),first)
    await assert.rejects(store.prepareRedo(first,[]),/preview changed/)
    await store.update('thread-a',{archived:false})
    assert.deepEqual(await store.revertById(first.id),first)
    await store.markRollback(first.id,'blocked',null)
    await assert.rejects(store.update('thread-a',{archived:true}),/pending workspace revert/)
    await store.markRollback(first.id,'preview',null)
    await store.update('thread-a',{archived:true})
    await store.markRollback(first.id,'redoing','file.txt')
    await assert.rejects(store.deleteArchived('thread-a'),/pending workspace revert/)
    await store.markRollback(first.id,'preview',null)
    await store.deleteArchived('thread-a')
    assert.equal(await store.revertById(first.id),undefined)
    assert.deepEqual(await store.revertById(peer.id),peer)
    await assert.rejects(store.read('thread-a'),/not found/)
    await store.close();store=new ChatStore(home)
    assert.deepEqual((await store.list()).map(t=>t.id),['thread-b'])
    assert.deepEqual(await store.revertStatuses(),[{id:peer.id,threadId:peer.threadId,turnId:peer.turnId,tailId:peer.tailId,projectId:peer.projectId,root:peer.root,state:peer.state,inflight:peer.inflight,ownerPid:peer.ownerPid}])
  } finally {await store.close();await rm(home,{recursive:true,force:true})}
})

test('a process exit without a clean shutdown preserves the latest checkpoint and recovers the interrupted run', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-crash-'))
  const module = new URL('../electron/chat/chatStore.ts',import.meta.url).href
  const child = spawnSync(process.execPath,['--input-type=module','-e',`import {ChatStore} from ${JSON.stringify(module)}; const store = new ChatStore(${JSON.stringify(home)}); await store.begin(${JSON.stringify(request('abrupt'))}); await store.checkpoint('abrupt','Checkpointed','Summary',10,9); process.exit(0)`],{encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const store = new ChatStore(home)
  try {
    const messages = await store.read('thread-1'); assert.equal(messages[0].text,'Hello'); assert.equal(messages[1].text,'Checkpointed'); assert.equal(messages[1].live.status,'cancelled')
    assert.deepEqual(await store.begin({...request('next'),text:'Next'}),[{role:'user',content:'Hello'},{role:'user',content:'Next'}])
    await store.checkpoint('next','','',null,null,{id:'next',type:'cancelled'})
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('schema v1 upgrades without guessing old mentions; v2 restores exact selected ranges', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-migration-'))
  const directory = path.join(home,'.tidecode')
  await mkdir(directory,{recursive:true})
  const db = new DatabaseSync(path.join(directory,'chats.sqlite'))
  db.exec(`CREATE TABLE threads(id TEXT PRIMARY KEY,title TEXT NOT NULL,project_id TEXT NOT NULL,profile_id TEXT NOT NULL,updated_at INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE turns(seq INTEGER PRIMARY KEY,run_id TEXT UNIQUE NOT NULL,thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,user_text TEXT NOT NULL,assistant_text TEXT NOT NULL DEFAULT '',reasoning TEXT NOT NULL DEFAULT '',model TEXT NOT NULL,status TEXT NOT NULL,owner_pid INTEGER NOT NULL,started_at INTEGER NOT NULL,thinking_at INTEGER,text_at INTEGER,finished_at INTEGER,error TEXT,input_tokens INTEGER,output_tokens INTEGER);
    INSERT INTO threads(id,title,project_id,profile_id,updated_at) VALUES('thread-1','Old','project-1','account-1',1);
    INSERT INTO turns(run_id,thread_id,user_text,assistant_text,model,status,owner_pid,started_at) VALUES('old','thread-1','Old @src/main.ts','Old reply','gpt-6.1-sol','completed',0,1);
    PRAGMA user_version=1;`)
  db.close()
  let store = new ChatStore(home)
  try {
    const old = (await store.read('thread-1'))[0]
    assert.equal(old.turnId,'old'); assert.equal(old.text,'Old @src/main.ts'); assert.equal(old.draft,undefined)
    const draft = {text:'😀 @main.ts @main.ts @lib ',mentions:[{start:3,end:11,label:'@main.ts',path:'src/main.ts',kind:'file'},{start:21,end:25,label:'@lib',path:'packages/lib',kind:'directory'}]}
    // Correct offsets derive from actual UTF-16 indices, rather than unicode codepoint counts.
    draft.mentions[1].start = draft.text.indexOf('@lib'); draft.mentions[1].end = draft.mentions[1].start + 4
    const text = '😀 @src/main.ts @main.ts @packages/lib'
    const before = await store.read('thread-1')
    for (const bad of [{...draft,mentions:[{...draft.mentions[0],path:'../main.ts'}]},{...draft,mentions:[{...draft.mentions[0],start:0}]},{...draft,mentions:[...draft.mentions,...draft.mentions]}]) {
      await assert.rejects(store.begin({...request('bad'),text,draft:bad}), /Invalid chat draft/)
    }
    assert.deepEqual(await store.read('thread-1'),before)
    const absoluteText = '😀 @C:\\fixture\\Old Root\\src\\main.ts @main.ts @C:\\fixture\\Old Root\\packages\\lib'
    assert.deepEqual((await store.begin({...request('bound'),text,draft},undefined,absoluteText)).at(-1),{role:'user',content:absoluteText})
    await store.checkpoint('bound','Reply','',1,null,{id:'bound',type:'completed'})
    await store.close(); store = new ChatStore(home)
    const messages = await store.read('thread-1')
    assert.deepEqual(messages[0],old); assert.deepEqual(messages[2].draft,draft); assert.equal(messages[2].text,absoluteText)
    const moved = '😀 @D:\\New Root\\src\\main.ts @main.ts @D:\\New Root\\packages\\lib'
    const history = await store.begin({...request('moved'),text,draft},undefined,moved)
    assert.deepEqual(history.filter(message=>message.role==='user').map(message=>message.content),['Old @src/main.ts',absoluteText,moved])
    const reopened = await store.read('thread-1')
    assert.equal(reopened[2].text, absoluteText); assert.deepEqual(reopened[2].draft,draft)
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('confirmed replacement is guarded and atomic; stale, archived, running and invalid input preserve history', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-edit-')); const store = new ChatStore(home)
  try {
    for (const id of ['one','two','three']) {
      await store.begin({...request(id),text:id}); await store.checkpoint(id,id+' reply','',1,null,{id,type:'completed'})
    }
    const before = await store.read('thread-1')
    const edit = {...request('replacement'),text:'Edited',replace:{turnId:'two',expectedTailId:'three'}}
    await assert.rejects(store.begin({...edit,replace:{...edit.replace,expectedTailId:'two'}}),/Conversation changed/)
    await assert.rejects(store.begin({...edit,replace:{...edit.replace,turnId:'missing'}}),/Conversation changed/)
    await assert.rejects(store.begin({...edit,id:'three'}),/Invalid replacement/)
    await assert.rejects(store.begin({...edit,text:'x'.repeat(2_000_000)}),/too large/)
    await store.update('thread-1',{archived:true}); await assert.rejects(store.begin(edit),/archived/); await store.update('thread-1',{archived:false})
    assert.deepEqual(await store.read('thread-1'),before)
    await store.begin({...request('other','other-thread'),text:'Other account'}); await store.checkpoint('other','','',null,null,{id:'other',type:'completed'})
    // Reusing any existing run identity must fail before truncation.
    await assert.rejects(store.begin({...edit,id:'other'}),/Invalid replacement/)
    await assert.rejects(store.begin(edit,AbortSignal.abort()),/abort/i)
    // Force an actual insert failure after deletion: all removed turns roll back.
    const fixtureDb = new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
    try {
      fixtureDb.exec("CREATE TRIGGER fail_edit BEFORE INSERT ON turns WHEN NEW.run_id='forced-failure' BEGIN SELECT RAISE(ABORT,'forced insert failure'); END;")
      await assert.rejects(store.begin({...edit,id:'forced-failure'}),/forced insert failure/)
    } finally { fixtureDb.close() }
    assert.deepEqual(await store.read('thread-1'),before)
    assert.deepEqual(await store.begin(edit),[{role:'user',content:'one'},{role:'assistant',content:'one reply'},{role:'user',content:'Edited'}])
    assert.deepEqual((await store.read('thread-1')).map(message=>message.text),['one','one reply','Edited',''])
    await assert.rejects(store.begin({...edit,id:'again',replace:{turnId:'one',expectedTailId:'replacement'}}),/inactive/)
    assert.deepEqual(await store.checkpoint('replacement','','Thinking',null,1,{id:'replacement',type:'cancelled'},true),{removed:false,threadRemoved:false})
    assert.equal((await store.read('thread-1')).at(-1).live.status,'cancelled')
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('explicit early Revert withdraws only the new unanswered tail even with reasoning; partial and implicit cancellations stay saved', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-withdraw-')); const store = new ChatStore(home)
  try {
    await store.begin(request('first'))
    await store.checkpoint('first','','Thinking but unanswered',null,1)
    assert.deepEqual(await store.checkpoint('first','','Thinking but unanswered',null,1,{id:'first',type:'cancelled'},true),{removed:true,threadRemoved:true})
    assert.equal((await store.list()).length,0)
    await store.begin(request('saved')); await store.checkpoint('saved','Answer','',1,null,{id:'saved',type:'completed'})
    const saved = await store.read('thread-1')
    const updatedAt = (await store.list())[0].updatedAt
    await store.begin(request('pending'))
    assert.deepEqual(await store.checkpoint('pending','','A summary',null,1,{id:'pending',type:'cancelled'},true),{removed:true,threadRemoved:false})
    assert.deepEqual(await store.read('thread-1'),saved); assert.equal((await store.list())[0].updatedAt,updatedAt)
    await store.begin(request('partial')); await store.checkpoint('partial','Part','',1,null)
    assert.deepEqual(await store.checkpoint('partial','','',null,null,{id:'partial',type:'cancelled'},true),{removed:false,threadRemoved:false})
    assert.equal((await store.read('thread-1')).at(-1).text,'Part')
    await store.begin(request('implicit')); assert.deepEqual(await store.checkpoint('implicit','','',null,null,{id:'implicit',type:'cancelled'}),{removed:false,threadRemoved:false})
    await assert.rejects(store.checkpoint('saved','','',null,null,{id:'saved',type:'cancelled'},true),/no longer exists/)
    assert.equal((await store.read('thread-1')).length,6)
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('early Stop withdraws only zero-output turns, preserving prior history', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-early-stop-')); const store = new ChatStore(home)
  try {
    await store.begin(request('empty'))
    assert.deepEqual(await store.checkpoint('empty','','',null,null,{id:'empty',type:'cancelled'},'before-output'),{removed:true,threadRemoved:true})
    assert.equal((await store.list()).length,0)
    await store.begin(request('saved'))
    await store.checkpoint('saved','Answer','',1,null,{id:'saved',type:'completed'})
    const previous = await store.read('thread-1')
    await store.begin(request('silent'))
    assert.deepEqual(await store.checkpoint('silent','','',null,null,{id:'silent',type:'cancelled'},'before-output'),{removed:true,threadRemoved:false})
    assert.deepEqual(await store.read('thread-1'),previous)
    await store.begin(request('thinking'))
    assert.deepEqual(await store.checkpoint('thinking','','Thinking',null,1,{id:'thinking',type:'cancelled'},'before-output'),{removed:false,threadRemoved:false})
    await store.begin(request('receipt'))
    await store.appendToolReceipt('receipt',{id:'read',kind:'read',label:'Read file.ts',path:'file.ts',text:'content',startLine:1,endLine:1})
    assert.deepEqual(await store.checkpoint('receipt','','',null,null,{id:'receipt',type:'cancelled'},'before-output'),{removed:false,threadRemoved:false})
    assert.equal((await store.read('thread-1')).at(-1).live.toolReceipts[0].id,'read')
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('Stop preserves an unanswered turn including reasoning and real read receipts', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-history-stop-')); const store = new ChatStore(home)
  try {
    await store.begin(request('stopped'))
    await store.appendToolReceipt('stopped',{id:'read-stop',kind:'read',label:'Read file.ts',path:'file.ts',text:'content',startLine:1,endLine:1})
    assert.deepEqual(await store.checkpoint('stopped','','Thinking',null,1,{id:'stopped',type:'cancelled'},false),{removed:false,threadRemoved:false})
    const messages=await store.read('thread-1')
    assert.equal(messages.length,2)
    assert.equal(messages[1].live.status,'cancelled')
    assert.equal(messages[1].live.reasoning,'Thinking')
    assert.equal(messages[1].live.toolReceipts[0].id,'read-stop')
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('provider transfer is explicit, atomic and preserves conversation history', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-transfer-'))
  const store = new ChatStore(home)
  try {
    await store.begin(request('original'))
    await store.checkpoint('original','First answer','',1,null,{id:'original',type:'completed'})
    const next = {...request('next'),profileId:'account-2',text:'Continue'}
    await assert.rejects(store.begin(next),/Confirm switching/)
    await assert.rejects(store.begin({...next,switchFromProfileId:'stale'}),/provider changed/)
    assert.equal((await store.list())[0].providerProfileId,'account-1')
    assert.equal((await store.read('thread-1')).length,2)
    const messages = await store.begin({...next,switchFromProfileId:'account-1'})
    assert.deepEqual(messages,[{role:'user',content:'Hello'},{role:'assistant',content:'First answer'},{role:'user',content:'Continue'}])
    await store.checkpoint('next','Second answer','',2,null,{id:'next',type:'completed'})
    assert.equal((await store.list())[0].providerProfileId,'account-2')
    await store.begin({...request('another'),profileId:'account-2'})
    assert.equal((await store.read('thread-1')).length,6)
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})


test('Code Mode receipts and matched provider history survive restart, branching and provider switch', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-code-history-'))
  let store=new ChatStore(home)
  try {
    const initial=request('code-source')
    await store.begin(initial)
    const receipt={id:'read-1',kind:'read',label:'Read theme.ts',path:'theme.ts',startLine:1,endLine:1,text:'const theme = "blue";'}
    const trace=[{role:'assistant',content:[{type:'tool-call',toolCallId:'call-1',toolName:'exec',input:{code:'return await tools.read({path:"theme.ts"})'}}]},
      {role:'tool',content:[{type:'tool-result',toolCallId:'call-1',toolName:'exec',output:{type:'text',value:'blue'}}]},
      {role:'assistant',content:[{type:'text',text:'Blue.'}]}]
    await store.appendToolReceipt(initial.id,receipt)
    await store.saveProviderHistory(initial.id,initial.profileId,trace)
    await store.checkpoint(initial.id,'Blue.','',3,null,{id:initial.id,type:'completed'},false,{usedTokens:300,conversationTokens:100,systemTokens:200})
    await store.close();store=new ChatStore(home)
    assert.deepEqual((await store.read(initial.threadId))[1].live.toolReceipts,[receipt])
    const branch=await store.branch(initial.threadId,initial.id)
    const context=[]
    await store.begin({...request('branch-code',branch.id),text:'Continue'},undefined,undefined,context)
    assert.deepEqual(context,[{role:'user',content:'Hello'},...trace,{role:'user',content:'Continue'}])
    await store.checkpoint('branch-code','Follow-up','',4,null,{id:'branch-code',type:'completed'})
    const transferred=[]
    await store.begin({...request('switch-code',branch.id),profileId:'other',switchFromProfileId:initial.profileId,text:'Continue elsewhere'},undefined,undefined,transferred)
    assert.ok(transferred.some(message=>message.role==='tool' && message.content[0].toolCallId==='call-1'))
    assert.deepEqual((await store.read(initial.threadId))[1].live.toolReceipts,[receipt])
  } finally {await store.close();await rm(home,{recursive:true,force:true})}
})


test('mutation journal persists historical diff, branch copies it, and early Revert cannot withdraw applied work', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-mutation-history-'))
  const store=new ChatStore(home)
  try{
    const run=request('mutation-source')
    await store.begin(run)
    const diff={filename:'file.ts',oldContent:'one',newContent:'two',status:'modified'}
    const file={path:'file.ts',addedLines:1,removedLines:1}
    const preview={id:'operation-1',kind:'edit',path:'file.ts',summary:'Edit file.ts',files:[file],diffs:[diff]}
    const receipt={id:preview.id,kind:'mutation',label:'Edited file.ts',action:'edit',path:'file.ts',files:[file],addedLines:1,removedLines:1}
    await store.beginMutation(run.id,home,preview,'old','new',receipt)
    await store.finishMutation(run.id,preview.id,'applied',receipt)
    assert.deepEqual(await store.readToolDiff(run.id,preview.id,'file.ts'),diff)
    const stopped=await store.checkpoint(run.id,'','',null,null,{id:run.id,type:'cancelled'},true)
    assert.equal(stopped.removed,false)
    const context=[]
    await store.begin({...request('after-mutation'),text:'Continue'},undefined,undefined,context)
    assert.ok(context.some(message=>message.role==='assistant'&&String(message.content).includes('do not replay')))
    await store.checkpoint('after-mutation','Done.','',1,null,{id:'after-mutation',type:'completed'})
    const branch=await store.branch(run.threadId,'after-mutation')
    const copied=await store.read(branch.id)
    assert.deepEqual(await store.readToolDiff(copied[1].live.id,preview.id,'file.ts'),diff)
    // A read-only receipt does not prevent recovering an explicitly reverted draft.
    await store.begin(request('read-only','read-thread'))
    await store.appendToolReceipt('read-only',{id:'read-receipt',kind:'read',label:'Read file.ts',path:'file.ts',text:'two',startLine:1,endLine:1})
    assert.equal((await store.checkpoint('read-only','','',null,null,{id:'read-only',type:'cancelled'},true)).removed,true)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('abrupt mutation interruption reconciles disk bytes and never replays a saved operation', async () => {
  const home=await mkdtemp(path.join(await realpath(tmpdir()),'tidecode-mutation-recovery-'))
  const project=path.join(home,'project');await mkdir(project)
  const file=path.join(project,'file.txt');await writeFile(file,'before')
  const hash=value=>createHash('sha256').update(value).digest('hex')
  const preview={id:'interrupted',kind:'edit',path:'file.txt',summary:'Edit file.txt',files:[{path:'file.txt',addedLines:1,removedLines:1}],diffs:[{filename:'file.txt',oldContent:'before',newContent:'after',status:'modified'}]}
  const receipt={id:'interrupted',kind:'mutation',label:'Edited file.txt',action:'edit',path:'file.txt',files:preview.files,addedLines:1,removedLines:1}
  const moduleUrl=pathToFileURL(path.resolve('electron/chat/chatStore.ts')).href
  const source='import {ChatStore} from '+JSON.stringify(moduleUrl)+'; import {writeFile} from "node:fs/promises"; const s=new ChatStore('+JSON.stringify(home)+');await s.begin('+JSON.stringify(request('interrupted-run'))+');await s.beginMutation("interrupted-run",'+JSON.stringify(project)+','+JSON.stringify(preview)+','+JSON.stringify(hash('before'))+','+JSON.stringify(hash('after'))+','+JSON.stringify(receipt)+');await writeFile('+JSON.stringify(file)+',"after");process.exit(0)'
  const child=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const store=new ChatStore(home,async()=>project)
  try{
    const messages=await store.read('thread-1')
    assert.equal(messages[1].live.status,'cancelled')
    assert.match(messages[1].live.toolReceipts[0].message,/matches the proposed bytes/)
    assert.equal(await readFile(file,'utf8'),'after')
    await assert.rejects(store.readToolDiff('interrupted-run','interrupted','file.txt'),/not available/)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})


test('distinct reasoning spans and discovery receipts retain chronology after reopen and branch', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-reasoning-spans-'))
  let store=new ChatStore(home)
  try {
    await store.begin(request('spans'))
    await store.appendToolReceipt('spans',{id:'discovery',kind:'discovery',label:'Listed tools',entries:[{name:'read',description:'Read files'}]})
    const reasoning='First thoughtSecond thought'
    const spans=[{start:0,end:13,receiptIndex:0,startedAt:1,finishedAt:2},{start:13,end:27,receiptIndex:1,startedAt:3,finishedAt:4}]
    await store.checkpoint('spans','Answer',reasoning,5,1,{id:'spans',type:'completed'},false,undefined,spans)
    await store.close();store=new ChatStore(home)
    const restored=(await store.read('thread-1'))[1].live
    assert.deepEqual(restored.reasoningSegments,spans)
    assert.deepEqual(restored.reasoningSegments.map(span=>restored.reasoning.slice(span.start,span.end)),['First thought','Second thought'])
    assert.equal(restored.toolReceipts[0].kind,'discovery')
    const branch=await store.branch('thread-1','spans')
    assert.deepEqual((await store.read(branch.id))[1].live.reasoningSegments,spans)
  } finally { await store.close();await rm(home,{recursive:true,force:true}) }
})

test('intermediate assistant text remains distinct from a stopped partial reply and survives reload', async () => {
  const home = await mkdtemp(path.join(tmpdir(),'tidecode-timeline-'))
  let store = new ChatStore(home)
  let text = '', segments = []
  const emit = (type, delta, receiptCount = 0, reasoningCount = 0) => {
    segments = advanceAssistantText(segments,{id:'timeline',type,delta},text.length,receiptCount,reasoningCount)
    if (type === 'text') text += delta
  }
  try {
    await store.begin(request('timeline'))
    emit('text','Checking ')
    emit('text','the project.')
    assert.equal(finalAssistantText(text,segments),'Checking the project.')
    emit('working')
    assert.equal(finalAssistantText(text,segments),'')
    emit('reasoning','Checking paths',0,0)
    emit('text','I found the file.',0,1)
    emit('tool',undefined,0,1)
    emit('text','Partial answer',1,1)
    emit('cancelled',undefined,1,1)
    assert.equal(finalAssistantText(text,segments),'Partial answer')
    assert.deepEqual(segments.map(s=>[text.slice(s.start,s.end),s.receiptIndex,s.reasoningIndex,!!s.intermediate]),[
      ['Checking the project.',0,0,true],
      ['I found the file.',0,1,true],
      ['Partial answer',1,1,false],
    ])
    await store.checkpoint('timeline',text,'Checking paths',1,2,{id:'timeline',type:'cancelled'},false,undefined,undefined,segments)
    await store.close()
    store=new ChatStore(home)
    const saved=(await store.read('thread-1'))[1]
    assert.equal(saved.live.status,'cancelled')
    assert.deepEqual(saved.live.textSegments,segments)
    assert.equal(finalAssistantText(saved.text,saved.live.textSegments),'Partial answer')
    assert.equal(finalAssistantText('Legacy text'),'Legacy text')
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('pending follow-ups survive reopen, prioritize steering, and consume only on the actual next turn', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-followups-store-'))
  let store=new ChatStore(home)
  const abort=new AbortController().signal
  const make=(id,behavior)=>({id,runId:'followup-original',threadId:'thread-1',projectId:'project-1',text:id,draft:{text:id,mentions:[]},behavior,profileId:'account-1',model:'gpt-6.1-sol',approvalMode:'Manual'})
  try{
    await store.begin(request('followup-original'))
    const queue=make('queued','queue'),steer=make('steering','steer'),other=make('queued-second','queue')
    await store.enqueueFollowUp(queue,queue.text)
    await store.enqueueFollowUp(steer,steer.text)
    await store.enqueueFollowUp(other,other.text)
    await store.moveFollowUp(other.id,queue.id)
    assert.deepEqual((await store.followUps()).map(entry=>entry.id),[other.id,queue.id,steer.id])
    assert.equal(await store.prioritizeSteering('followup-original',abort),true)
    assert.deepEqual((await store.followUps()).map(entry=>entry.id),[steer.id,other.id,queue.id])
    const providerTrace=[{role:'assistant',content:[{type:'tool-call',toolCallId:'list-1',toolName:'list',input:{}}]},{role:'tool',content:[{type:'tool-result',toolCallId:'list-1',toolName:'list',output:{type:'text',value:'{}'}}]}]
    await store.saveProviderHistory('followup-original','account-1',providerTrace)
    await store.checkpoint('followup-original','','',null,null,{id:'followup-original',type:'completed',steered:true})
    await store.close();store=new ChatStore(home)
    assert.deepEqual((await store.followUps()).map(entry=>entry.id),[steer.id,other.id,queue.id])
    await assert.rejects(store.begin({...request('stale-first'),text:queue.text,draft:queue.draft,approvalMode:queue.approvalMode,followUpId:queue.id}),/order changed/)
    assert.equal((await store.followUps()).length,3)
    const canonical=[]
    await store.begin({...request('steer-turn'),text:steer.text,draft:steer.draft,approvalMode:steer.approvalMode,followUpId:steer.id},undefined,undefined,canonical)
    assert.deepEqual(canonical,[{role:'user',content:'Hello'},...providerTrace,{role:'user',content:steer.text}])
    assert.deepEqual((await store.followUps()).map(entry=>entry.id),[other.id,queue.id])
    await store.checkpoint('steer-turn','Steered answer','',1,null,{id:'steer-turn',type:'completed'})
    const messages=await store.read('thread-1')
    assert.equal(messages[2].turnId,'steer-turn')
    assert.equal(messages[2].text,steer.text)
    assert.equal(messages[3].live.id,'steer-turn')
    const branch=await store.branch('thread-1','steer-turn')
    assert.equal((await store.read(branch.id))[2].text,steer.text)
    assert.equal((await store.followUps()).length,2,'Branch never sends or copies pending queue')
    await store.removeFollowUp(other.id)
    await store.removeFollowUp(queue.id)
    assert.deepEqual(await store.followUps(),[])
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('optional confirmation guidance appears only on capability transitions, persists through reopening and branching, and is not stored in visible text', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-approval-options-'))
  let store=new ChatStore(home)
  try {
    let previous=[]
    for(const [index,mode] of ['Full access','Manual','Approve for me','Approve for me','Full access','Manual','Approve for me'].entries()){
      const id='option-'+index, text='Message '+index, context=[]
      const visible=await store.begin({...request(id),text,approvalMode:mode},undefined,undefined,context)
      assert.equal(visible.at(-1).content,text)
      const current=context.at(-1).content
      if(index===2||index===6){assert.match(current,/<tool_options>.*"requireApproval": True/);assert.match(current,/Judge the effect, not just the function name/);assert.match(current,/paths outside the workspace/)}
      else if(index===4)assert.match(current,/<tool_options>Omit the optional second argument/)
      else assert.equal(current,text)
      assert.deepEqual(context.slice(0,previous.length),previous)
      assert.doesNotMatch(JSON.stringify(context),/approvalMode|Full access|Approve for me|Manual/)
      await store.checkpoint(id,'Done.','',3,null,{id,type:'completed'})
      previous=[...context,{role:'assistant',content:'Done.'}]
      if(index===2){await store.close();store=new ChatStore(home)}
    }
    const branch=await store.branch('thread-1','option-6')
    const context=[]
    await store.begin({...request('option-branch',branch.id),text:'Continue',approvalMode:'Approve for me'},undefined,undefined,context)
    assert.equal(context.at(-1).content,'Continue')
    assert.deepEqual(context.slice(0,previous.length),previous)
    assert.equal((await store.read(branch.id)).filter(message=>message.role==='user').some(message=>message.text.includes('<tool_options>')),false)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('Revert metadata and display paths never hydrate unrelated snapshot bodies', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-revert-projection-'))
  let store=new ChatStore(home)
  try {
    await store.list()
    await store.close()
    const db=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
    const bytes=Buffer.alloc(1024*1024,19).toString('base64')
    const change={path:'file.txt',original:[{path:'file.txt',kind:'file',bytes,mode:420,mtime:0,atime:0}],reverted:[]}
    const external={...change,path:'other.txt',root:path.parse(home).root}
    const add=db.prepare("INSERT INTO code_reverts(id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid) VALUES(?,?,?,?,?,NULL,?,'preview',NULL,?)")
    add.run('revert-a','chat-a','project-a','turn-a','tail-a',JSON.stringify([change,external]),process.pid)
    add.run('revert-b','chat-b','project-b','turn-b','tail-b',JSON.stringify([change]),process.pid)
    // Recreate the v7 unique-project journal to exercise a real migration.
    db.exec(`CREATE TABLE code_reverts_v7(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL UNIQUE,target_id TEXT NOT NULL,tail_id TEXT NOT NULL,root TEXT,changes_json TEXT NOT NULL,state TEXT NOT NULL,inflight TEXT,owner_pid INTEGER NOT NULL DEFAULT 0,draft_json TEXT);
      INSERT INTO code_reverts_v7 SELECT id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid,draft_json FROM code_reverts;
      DROP TABLE code_reverts; ALTER TABLE code_reverts_v7 RENAME TO code_reverts; PRAGMA user_version=7;`)
    db.close()
    store=new ChatStore(home)
    const meta=await store.projectRevertStatus('project-a')
    const migrated=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
    migrated.prepare("INSERT INTO code_reverts(id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid) VALUES(?,?,?,?,?,NULL,?,'preview',NULL,?)").run('revert-peer','chat-peer','project-a','turn-peer','tail-peer',JSON.stringify([change]),process.pid)
    migrated.close()
    assert.deepEqual((await store.projectRevertStatuses('project-a')).map(item=>item.id).sort(),['revert-a','revert-peer'])
    await store.clearRollback('revert-peer')
    assert.equal(meta.turnId,'turn-a');assert.equal(meta.tailId,'tail-a')
    assert.ok(!('changes' in meta)&&!('draft' in meta))
    const summary=await store.revertSummary('revert-a')
    assert.deepEqual(summary.paths,[{path:'file.txt'},{path:'other.txt',root:external.root}])
    assert.ok(!('changes' in summary))
    assert.equal((await store.revertSummaries()).length,2)
    assert.equal((await store.revertById('revert-a')).changes[0].original[0].bytes,bytes)
    // A damaged unrelated file body cannot prevent scoped metadata or reads.
    const damaged=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
    damaged.prepare("UPDATE code_reverts SET changes_json='not valid JSON' WHERE id='revert-b'").run()
    damaged.close()
    assert.equal((await store.revertStatuses()).length,2)
    assert.equal((await store.projectRevertStatus('project-a')).id,'revert-a')
    assert.deepEqual((await store.revertSummary('revert-a')).paths,summary.paths)
    assert.equal((await store.revertById('revert-a')).changes[0].original[0].bytes,bytes)
    await assert.rejects(store.revertById('revert-b'))
  } finally { await store.close(); await rm(home,{recursive:true,force:true}) }
})

test('settled bulky collapsed activity is lazy, exact, scoped, and does not alter replay or branches', async () => {
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-lazy-activity-'))
  const store=new ChatStore(home)
  try {
    const reasoning='Summary of a long operation.\n'.repeat(600)
    const receipt={id:'read-lazy',kind:'read',label:'Read file.ts',path:'file.ts',text:'source text\n'.repeat(500),startLine:1,endLine:500}
    const reasoningSegments=[{start:0,end:reasoning.length,receiptIndex:0,startedAt:9,finishedAt:10}]
    await store.begin(request('lazy-1'))
    await store.appendToolReceipt('lazy-1',receipt)
    await store.checkpoint('lazy-1','Exact answer',reasoning,10,9,{id:'lazy-1',type:'completed'},false,undefined,reasoningSegments)
    await store.begin(request('lazy-small'))
    await store.checkpoint('lazy-small','Short answer','Short thought',20,19,{id:'lazy-small',type:'completed'})
    await store.begin(request('lazy-running'))
    await store.checkpoint('lazy-running','Partial answer',reasoning,30,29)
    const full=await store.read('thread-1')
    const lazy=await store.read('thread-1',true)
    assert.equal(lazy[1].live.activityDeferred,true)
    assert.equal(lazy[1].live.reasoning,'')
    assert.deepEqual(await store.readActivity('thread-1','lazy-1'),{reasoning,reasoningSegments,toolReceipts:[receipt]})
    assert.deepEqual(lazy[3],full[3]);assert.deepEqual(lazy[5],full[5])
    assert.equal(lazy[1].text,full[1].text)
    assert.deepEqual(await store.read('thread-1'),full)
    await assert.rejects(store.readActivity('other','lazy-1'),/unavailable/)
    const branch=await store.branch('thread-1','lazy-1')
    const copied=(await store.read(branch.id,true))[1]
    assert.equal(copied.live.activityDeferred,true)
    assert.equal((await store.readActivity(branch.id,copied.live.id)).reasoning,reasoning)
  }finally{await store.close();await rm(home,{recursive:true,force:true})}
})

test('hidden discovery receipts project onto visible thinking slots without changing history',async()=>{
  const {projectVisibleActivity,groupReasoningForDisplay}=await import('../src/shared/reasoningTimeline.ts')
  const receipts=[
    {id:'list',label:'Listed tools',kind:'discovery',entries:[]},
    {id:'describe',label:'Described tool',kind:'discovery',entries:[]},
    {id:'failed',label:'Describe failed',kind:'error',message:'not found',internalDiscovery:true},
    {id:'actual',label:'Called tool',kind:'mcp',server:'fixture',tool:'weather',status:'ok',output:'done'}
  ]
  const reasoning=[0,1,2,3,4].map(index=>({start:index,end:index+1,receiptIndex:index,startedAt:index*10,finishedAt:index*10+5}))
  const intermediate=[{start:0,end:1,receiptIndex:2,reasoningIndex:2,intermediate:true}]
  const copy=structuredClone({receipts,reasoning,intermediate})
  const visible=projectVisibleActivity(receipts,reasoning,intermediate)
  assert.deepEqual(visible.receipts.map(receipt=>receipt.id),['actual'])
  assert.deepEqual(visible.reasoning.map(segment=>segment.receiptIndex),[0,0,0,0,1])
  assert.equal(visible.text[0].receiptIndex,0)
  const groups=groupReasoningForDisplay(visible.reasoning,'abcde',visible.text,visible.receipts.length)
  assert.deepEqual(groups.get(0).map(group=>[group.firstIndex,group.lastIndex]),[[0,1],[2,3]])
  assert.deepEqual(groups.get(1).map(group=>[group.firstIndex,group.lastIndex]),[[4,4]])
  assert.deepEqual({receipts,reasoning,intermediate},copy)
  const joined=groupReasoningForDisplay(visible.reasoning,'abcde',[],visible.receipts.length)
  assert.deepEqual(joined.get(0).map(group=>[group.firstIndex,group.lastIndex]),[[0,3]])
})
