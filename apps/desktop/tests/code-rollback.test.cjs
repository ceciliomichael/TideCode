const {addPatch,updatePatch}=require('./patch-fixtures.cjs')
const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,mkdir,writeFile,readFile,rename,rm,realpath,lstat,readdir}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {pathToFileURL}=require('node:url')
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}})
const rollback=import('../electron/ai/codeMode/rollback.ts')
const storeModule=import('../electron/chat/chatStore.ts')
const reverts = async store => { const rows = await store.revertStatuses(); return Promise.all(rows.map(row => store.revertById(row.id))) }
async function fixture(t){
 const parent=await realpath(tmpdir()), temp=await mkdtemp(path.join(parent,'tidecode-rollback-')), root=path.join(temp,'project'), bin=path.join(temp,'bin')
 await mkdir(root);await mkdir(bin)
 t.after(async()=>{assert.equal(path.dirname(await realpath(temp)),parent);assert.ok(path.basename(temp).startsWith('tidecode-rollback-'));await rm(temp,{recursive:true,force:true})})
 return {root,temp,bin,recycle:target=>rename(target,path.join(bin,randomUUID()))}
}
const request=(id,threadId='thread')=>({id,threadId,projectId:'project',title:'Rollback fixture',profileId:'profile',model:'test',text:'Edit'})
const existence=async target=>lstat(target).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e})
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function session(root,changes){return {id:'revert',threadId:'thread',turnId:'one',tailId:'two',projectId:'project',root,changes,state:'undoing',inflight:null}}
function mark(s){return async(state,inflight)=>{s.state=state;s.inflight=inflight}}
test('net rollback and redo preserve raw mixed-EOL BOM bytes, binary data, and empty directories',async t=>{
 const {root,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback,verifyRollback}=await rollback
 const file=path.join(root,'mixed.txt'), original=Buffer.from('\ufeffalpha\r\nbeta\rgamma\n')
 await writeFile(file,original)
 const first=await captureSnapshot(root,'mixed.txt')
 await writeFile(file,'\ufeffchanged\r\nbeta\rgamma\n')
 const second=await captureSnapshot(root,'mixed.txt')
 await writeFile(file,'\ufeffchanged twice\r\nbeta\rgamma\n')
 const third=await captureSnapshot(root,'mixed.txt')
 await mkdir(path.join(root,'folder','empty'),{recursive:true})
 await writeFile(path.join(root,'folder','binary.bin'),Buffer.from([0,255,7,128]))
 const folder=await captureSnapshot(root,'folder')
 await recycle(path.join(root,'folder'))
 await writeFile(path.join(root,'created.txt'),'created')
 const created=await captureSnapshot(root,'created.txt')
 const changes=await planRollback(root,[{path:'mixed.txt',before:first,after:second},{path:'mixed.txt',before:second,after:third},{path:'folder',before:folder,after:[]},{path:'created.txt',before:[],after:created}])
 const s=session(root,changes)
 await executeRollback(s,false,false,mark(s),recycle)
 assert.equal(s.state,'preview')
 assert.deepEqual(await readFile(file),original)
 assert.deepEqual(await readFile(path.join(root,'folder','binary.bin')),Buffer.from([0,255,7,128]))
 assert.ok((await lstat(path.join(root,'folder','empty'))).isDirectory())
 assert.equal(await existence(path.join(root,'created.txt')),false)
 await verifyRollback(root,changes,true)
 await executeRollback(s,true,false,mark(s),recycle)
 await verifyRollback(root,changes,false)
 assert.equal(await existence(path.join(root,'folder')),false)
 assert.equal(await readFile(path.join(root,'created.txt'),'utf8'),'created')
 assert.match(await readFile(file,'utf8'),/changed twice/)
})
test('undoing creation and redoing deletion use the snapshot journal, not Recycle Bin',async t=>{
 const {root,bin,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback}=await rollback
 await writeFile(path.join(root,'created.txt'),'created contents')
 const created=await captureSnapshot(root,'created.txt')
 await mkdir(path.join(root,'deletedFolder','empty'),{recursive:true})
 await writeFile(path.join(root,'deletedFolder','binary.bin'),Buffer.from([0,255,7]))
 const deleted=await captureSnapshot(root,'deletedFolder')
 await recycle(path.join(root,'deletedFolder'))
 const initialBin=await readdir(bin)
 const s=session(root,await planRollback(root,[{path:'created.txt',before:[],after:created},{path:'deletedFolder',before:deleted,after:[]}]))
 const noRecycle=async()=>{throw Error('Ordinary rollback must not recycle a journaled entry')}
 await executeRollback(s,false,false,mark(s),noRecycle)
 assert.equal(await existence(path.join(root,'created.txt')),false)
 assert.deepEqual(await readFile(path.join(root,'deletedFolder','binary.bin')),Buffer.from([0,255,7]))
 await executeRollback(s,true,false,mark(s),noRecycle)
 assert.equal(await readFile(path.join(root,'created.txt'),'utf8'),'created contents')
 assert.equal(await existence(path.join(root,'deletedFolder')),false)
 assert.deepEqual(await readdir(bin),initialBin)
 assert.deepEqual(await readdir(root),['created.txt'])
})
test('explicit Revert recycles newer external bytes, preserves unrelated files, and still refuses a post-plan race',async t=>{
 const {root,bin,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback,planRedo}=await rollback
 await writeFile(path.join(root,'a.txt'),'old a');await writeFile(path.join(root,'b.txt'),'old b')
 const a=await captureSnapshot(root,'a.txt'),b=await captureSnapshot(root,'b.txt')
 await writeFile(path.join(root,'a.txt'),'new a');await writeFile(path.join(root,'b.txt'),'new b')
 const aa=await captureSnapshot(root,'a.txt'),bb=await captureSnapshot(root,'b.txt')
 const ops=[{path:'a.txt',before:a,after:aa},{path:'b.txt',before:b,after:bb}]
 await writeFile(path.join(root,'b.txt'),'manual b')
 await writeFile(path.join(root,'unrelated.txt'),'preserve this')
 const stale=session(root,await planRollback(root,ops))
 assert.equal(stale.changes.find(c=>c.path==='b.txt').undoDisplace,true)
 await writeFile(path.join(root,'b.txt'),'racing b')
 await assert.rejects(executeRollback(stale,false,false,mark(stale),recycle),/Rollback conflict: b.txt/)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'new a')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'racing b')
 const s=session(root,await planRollback(root,ops))
 await executeRollback(s,false,false,mark(s),recycle)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'old a')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'old b')
 assert.equal(await readFile(path.join(root,'unrelated.txt'),'utf8'),'preserve this')
 assert.ok((await Promise.all((await readdir(bin)).map(name=>readFile(path.join(bin,name),'utf8')))).includes('racing b'))
 s.changes=await planRedo(s)
 await executeRollback(s,true,false,mark(s),recycle)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'new a')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new b')
})
test('journaled partial rollback recovers verified original/reverted states without overwriting conflicts',async t=>{
 const {root,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback,verifyRollback}=await rollback
 const ops=[]
 for(const name of ['a.txt','b.txt']){
   await writeFile(path.join(root,name),'old');const before=await captureSnapshot(root,name)
   await writeFile(path.join(root,name),'new');ops.push({path:name,before,after:await captureSnapshot(root,name)})
 }
 const s=session(root,await planRollback(root,ops))
 let completed=0
 await assert.rejects(executeRollback(s,false,false,async(state,inflight)=>{
   if(inflight===null&&++completed===1)throw new Error('simulated process exit after disk effect')
   s.state=state;s.inflight=inflight
 },recycle),/simulated process exit/)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'old')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new')
 await executeRollback(s,true,true,mark(s),recycle)
 await verifyRollback(root,s.changes,false)
})
test('durable backup and rollback session guard replacement, inherited branch, and restart',async t=>{
 const {root,temp,bin,recycle}=await fixture(t)
 const {ChatStore}=await storeModule
 const {captureSnapshot,planRollback,executeRollback}=await rollback
 const home=path.join(temp,'home');await mkdir(home)
 let store=new ChatStore(home,async()=>root)
 try{
   await store.begin(request('one'))
   await writeFile(path.join(root,'file.txt'),'initial')
   const before=await captureSnapshot(root,'file.txt')
   const preview={id:'operation',kind:'edit',path:'file.txt',summary:'Edit',files:[{path:'file.txt',addedLines:1,removedLines:1}],diffs:[{filename:'file.txt',oldContent:'initial',newContent:'changed',status:'modified'}]}
   const receipt={id:'operation',kind:'mutation',action:'edit',path:'file.txt',label:'Edited file.txt',files:preview.files,addedLines:1,removedLines:1}
   await store.beginMutation('one',root,preview,hash('initial'),hash('changed'),receipt,before)
   await writeFile(path.join(root,'file.txt'),'changed')
   const after=await captureSnapshot(root,'file.txt')
   await store.finishMutation('one','operation','applied',receipt,after)
   await store.checkpoint('one','done','',1,null,{id:'one',type:'completed'})
   await assert.rejects(store.begin({...request('replacement'),replace:{turnId:'one',expectedTailId:'one'}}),/Preview the workspace rollback/)
   const branch=await store.branch('thread','one')
   const branchTurn=(await store.read(branch.id))[0].turnId
   await assert.rejects(store.rollbackSource(branch.id,branchTurn,branchTurn),/historical, inherited, or interrupted/)
   const source=await store.rollbackSource('thread','one','one')
   const s={...session(root,await planRollback(root,source.operations)),tailId:'one'}
   await store.createRollback(s)
   await executeRollback(s,false,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   assert.equal((await store.read('thread')).length,2,'preview does not truncate chat')
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'initial')
   await store.close();store=new ChatStore(home,async()=>root)
   const pending=(await reverts(store))[0];assert.equal(pending.state,'preview')
   // Stable previews no longer lock the project. The owning thread still
   // requires finalization, and another thread may create files independently.
   await assert.rejects(store.begin(request('owner-extra')),/pending workspace revert/)
   // An ordinary edit in B must never consume A's pending revert journal.
   await store.begin(request('plain','other'))
   await store.checkpoint('plain','original plain reply','',1,null,{id:'plain',type:'completed'})
   await store.begin({...request('plain-edited','other'),text:'Edited plain message',replace:{turnId:'plain',expectedTailId:'plain'}})
   await store.checkpoint('plain-edited','replacement reply','',1,null,{id:'plain-edited',type:'completed'})
   assert.equal((await store.read('other'))[0].text,'Edited plain message')
   assert.equal((await reverts(store))[0].id,s.id)
   assert.equal((await store.read('thread')).length,2)
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'initial')
   await assert.rejects(store.begin({...request('wrong-preview','other'),replace:{turnId:'plain-edited',expectedTailId:'plain-edited',revertId:s.id}}),/preview is no longer active/)
   await store.begin(request('unrelated','other'))
   const unrelatedPreview={id:'independent',kind:'create',path:'independent.txt',summary:'Independent file',files:[],diffs:[]}
   const unrelatedReceipt={id:'independent',kind:'mutation',action:'create',path:'independent.txt',label:'Created independent.txt',files:[],addedLines:1,removedLines:0}
   await store.beginMutation('unrelated',root,unrelatedPreview,null,hash('keep me'),unrelatedReceipt,[])
   await writeFile(path.join(root,'independent.txt'),'keep me')
   await store.finishMutation('unrelated','independent','applied',unrelatedReceipt,await captureSnapshot(root,'independent.txt'))
   await store.checkpoint('unrelated','done','',1,null,{id:'unrelated',type:'completed'})
   await assert.rejects(store.begin({...request('unsafe-edit','other'),replace:{turnId:'unrelated',expectedTailId:'unrelated'}}),/Preview the workspace rollback/)
   await assert.rejects(store.begin({...request('unsafe-earlier-edit','other'),replace:{turnId:'plain-edited',expectedTailId:'unrelated'}}),/Preview the workspace rollback/)
   assert.equal((await reverts(store))[0].id,s.id)
   assert.equal((await store.read('other')).length,4)
   assert.equal(await readFile(path.join(root,'independent.txt'),'utf8'),'keep me')
   const {planRedo}=await rollback
   // B may have its own durable preview without replacing A's journal.
   const peerSource=await store.rollbackSource('other','unrelated','unrelated')
   const peer={...session(root,await planRollback(root,peerSource.operations)),id:'peer-revert',threadId:'other',turnId:'unrelated',tailId:'unrelated'}
   await store.createRollback(peer)
   await executeRollback(peer,false,false,(state,inflight)=>store.markRollback(peer.id,state,inflight),recycle)
   assert.equal(await existence(path.join(root,'independent.txt')),false)
   assert.deepEqual((await reverts(store)).map(r=>r.id).sort(),[peer.id,s.id].sort())
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'initial')
   const peerPending=await store.revertById(peer.id)
   await store.prepareRedo(peerPending,await planRedo(peerPending))
   await executeRollback(await store.revertById(peer.id),true,false,(state,inflight)=>store.markRollback(peer.id,state,inflight),recycle)
   await store.clearRollback(peer.id)
   assert.equal(await readFile(path.join(root,'independent.txt'),'utf8'),'keep me')
   assert.deepEqual((await reverts(store)).map(r=>r.id),[s.id])
   await writeFile(path.join(root,'file.txt'),'later conflicting work')
   await store.prepareRedo(pending,await planRedo(pending))
   await store.close();store=new ChatStore(home,async()=>root)
   const redrawing=(await reverts(store))[0]
   assert.equal(redrawing.state,'redoing')
   assert.equal(Buffer.from(redrawing.changes[0].redoSource[0].bytes,'base64').toString(),'later conflicting work')
   await assert.rejects(store.begin(request('blocked-during-redo','third')),/pending workspace revert/)
   await executeRollback(redrawing,true,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   await store.clearRollback(s.id)
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'changed')
   assert.equal(await readFile(path.join(root,'independent.txt'),'utf8'),'keep me')
   assert.ok((await Promise.all((await readdir(bin)).map(name=>readFile(path.join(bin,name),'utf8')))).includes('later conflicting work'))
   assert.equal((await store.read('thread')).length,2)
   // An independent AI chat changed the original thread's path after its turn.
   // Revert restores the earlier owned snapshot and redo restores the actual newer work.
   await store.begin(request('later-overlap','other'))
   const laterBefore=await captureSnapshot(root,'file.txt')
   const laterPreview={...preview,id:'other-overlap'}
   const laterReceipt={...receipt,id:'other-overlap'}
   await store.beginMutation('later-overlap',root,laterPreview,hash('changed'),hash('later chat'),laterReceipt,laterBefore)
   await writeFile(path.join(root,'file.txt'),'later chat')
   await store.finishMutation('later-overlap','other-overlap','applied',laterReceipt,await captureSnapshot(root,'file.txt'))
   await store.checkpoint('later-overlap','done','',1,null,{id:'later-overlap',type:'completed'})
   const laterSource=await store.rollbackSource('thread','one','one')
   const overlap={...session(root,await planRollback(root,laterSource.operations)),tailId:'one'}
   await store.createRollback(overlap)
   await executeRollback(overlap,false,false,(state,inflight)=>store.markRollback(overlap.id,state,inflight),recycle)
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'initial')
   const pendingOverlap=(await reverts(store))[0]
   await store.prepareRedo(pendingOverlap,await planRedo(pendingOverlap))
   const redoOverlap=(await reverts(store))[0]
   await executeRollback(redoOverlap,true,false,(state,inflight)=>store.markRollback(overlap.id,state,inflight),recycle)
   await store.clearRollback(overlap.id)
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'changed','Redo restores the original chat after-snapshot')
   assert.ok((await Promise.all((await readdir(bin)).map(name=>readFile(path.join(bin,name),'utf8')))).includes('later chat'))
   const again=await store.rollbackSource('thread','one','one')
   const final={...session(root,await planRollback(root,again.operations)),tailId:'one'}
   await store.createRollback(final);await executeRollback(final,false,false,(state,inflight)=>store.markRollback(final.id,state,inflight),recycle)
   await writeFile(path.join(root,'file.txt'),'new user work after preview')
   await store.begin({...request('replacement'),text:'Revised',replace:{turnId:'one',expectedTailId:'one',revertId:final.id}})
   assert.deepEqual(await reverts(store),[])
   assert.equal((await store.read('thread'))[0].text,'Revised')
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'new user work after preview')
 }finally{await store.close()}
})

test('abrupt process exit during undo leaves durable session and safely restores original workspace on reopen',async t=>{
 const {root,temp,recycle}=await fixture(t)
 const {ChatStore}=await storeModule
 const {captureSnapshot,executeRollback}=await rollback
 const home=path.join(temp,'home');await mkdir(home)
 let store=new ChatStore(home,async()=>root)
 try{
   await store.begin(request('one'))
   for(const name of ['a.txt','b.txt']){
     await writeFile(path.join(root,name),'old');const before=await captureSnapshot(root,name)
     const preview={id:name,kind:'edit',path:name,summary:name,files:[],diffs:[]}
     const receipt={id:name,kind:'mutation',action:'edit',path:name,label:name,files:[],addedLines:1,removedLines:1}
     await store.beginMutation('one',root,preview,hash('old'),hash('new'),receipt,before)
     await writeFile(path.join(root,name),'new')
     await store.finishMutation('one',name,'applied',receipt,await captureSnapshot(root,name))
   }
   await store.checkpoint('one','done','',1,null,{id:'one',type:'completed'})
   await store.close()
   const storeUrl=pathToFileURL(path.resolve(__dirname,'../electron/chat/chatStore.ts')).href
   const rollbackUrl=pathToFileURL(path.resolve(__dirname,'../electron/ai/codeMode/rollback.ts')).href
   const child=spawnSync(process.execPath,['--input-type=module','-e',`
     import {registerHooks} from 'node:module';import path from 'node:path';
     registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}});
     const {ChatStore}=await import(${JSON.stringify(storeUrl)});const {planRollback,executeRollback}=await import(${JSON.stringify(rollbackUrl)});
     const root=${JSON.stringify(root)},store=new ChatStore(${JSON.stringify(home)},async()=>root);
     const source=await store.rollbackSource('thread','one','one'),session={id:'crash',threadId:'thread',turnId:'one',tailId:'one',projectId:'project',root,changes:await planRollback(root,source.operations),state:'undoing',inflight:null};
     await store.createRollback(session);
     await executeRollback(session,false,false,async(state,inflight)=>{if(inflight===null)process.exit(0);await store.markRollback(session.id,state,inflight)},async()=>{throw new Error('Unexpected recycle')});
     process.exit(3);
   `],{encoding:'utf8'})
   assert.equal(child.status,0,child.stderr)
   store=new ChatStore(home,async()=>root)
   const pending=(await reverts(store))[0];assert.equal(pending.state,'undoing');assert.ok(pending.inflight)
   assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'old')
   assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new')
   await executeRollback(pending,true,true,(state,inflight)=>store.markRollback(pending.id,state,inflight),recycle)
   await store.clearRollback(pending.id)
   assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'new')
   assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new')
   assert.deepEqual(await reverts(store),[])
   assert.equal((await store.read('thread')).length,2)
 }finally{await store.close()}
})


test('explicit redo displaces later text, recreated files and folders without touching unrelated entries; interrupted midpoint recovers',async t=>{
 const {root,bin,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback,planRedo,verifyRollback}=await rollback
 await writeFile(path.join(root,'text.txt'),'before')
 const before=await captureSnapshot(root,'text.txt')
 await writeFile(path.join(root,'text.txt'),'pre-revert')
 const text=await captureSnapshot(root,'text.txt')
 await writeFile(path.join(root,'created.txt'),'pre-revert creation')
 const created=await captureSnapshot(root,'created.txt')
 await mkdir(path.join(root,'removed'));await writeFile(path.join(root,'removed','original.txt'),'previous directory')
 const removed=await captureSnapshot(root,'removed')
 await recycle(path.join(root,'removed'))
 const s=session(root,await planRollback(root,[{path:'text.txt',before,after:text},{path:'created.txt',before:[],after:created},{path:'removed',before:removed,after:[]}]))
 await executeRollback(s,false,false,mark(s),recycle)
 await writeFile(path.join(root,'text.txt'),'newer text')
 await writeFile(path.join(root,'created.txt'),'newer recreated file')
 await writeFile(path.join(root,'removed','new.txt'),'newer directory file')
 await writeFile(path.join(root,'unrelated.txt'),'unchanged')
 // Simulate the durable journal's atomic prepare transition.
 s.changes=await planRedo(s);s.state='redoing'
 assert.ok(s.changes.every(change=>change.redoSource))
 let interrupted=false
 await assert.rejects(executeRollback(s,true,false,mark(s),async target=>{
   await recycle(target)
   if(!interrupted&&path.basename(target)==='created.txt'){interrupted=true;throw new Error('crash after recycle')}
 }),/could not move the file to the Recycle Bin/)
 assert.equal(s.inflight,'created.txt')
 assert.equal(await existence(path.join(root,'created.txt')),false)
 await executeRollback(s,true,true,mark(s),recycle)
 await verifyRollback(root,s.changes,false)
 assert.equal(await readFile(path.join(root,'text.txt'),'utf8'),'pre-revert')
 assert.equal(await readFile(path.join(root,'created.txt'),'utf8'),'pre-revert creation')
 assert.equal(await existence(path.join(root,'removed')),false)
 assert.equal(await readFile(path.join(root,'unrelated.txt'),'utf8'),'unchanged')
 const entries=await readdir(bin)
 const recycledText=[]
 for(const file of entries){
   const target=path.join(bin,file)
   if((await lstat(target)).isFile())recycledText.push(await readFile(target,'utf8'))
   else if(await existence(path.join(target,'new.txt')))recycledText.push(await readFile(path.join(target,'new.txt'),'utf8'))
 }
 assert.ok(recycledText.includes('newer text'))
 assert.ok(recycledText.includes('newer recreated file'))
 assert.ok(recycledText.includes('newer directory file'))
})

test('explicit redo refuses a change after its durable source snapshot before displacing anything',async t=>{
 const {root,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,planRedo,executeRollback}=await rollback
 await writeFile(path.join(root,'a.txt'),'original A')
 await writeFile(path.join(root,'b.txt'),'original B')
 const a=await captureSnapshot(root,'a.txt'),b=await captureSnapshot(root,'b.txt')
 const s=session(root,await planRollback(root,[{path:'a.txt',before:[],after:a},{path:'b.txt',before:[],after:b}]))
 await executeRollback(s,false,false,mark(s),recycle)
 await writeFile(path.join(root,'a.txt'),'later A')
 await writeFile(path.join(root,'b.txt'),'later B')
 s.changes=await planRedo(s);s.state='redoing'
 await writeFile(path.join(root,'a.txt'),'racing external A')
 await assert.rejects(executeRollback(s,true,false,mark(s),recycle),/Rollback conflict: a.txt/)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'racing external A')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'later B')
})


test('two chats create identical paths and alternate their own historical snapshots',async t=>{
 const {root,temp,bin,recycle}=await fixture(t)
 const {ChatStore}=await storeModule
 const {captureSnapshot,planRollback,executeRollback,planRedo}=await rollback
 const home=path.join(temp,'home');await mkdir(home)
 let store=new ChatStore(home,async()=>root)
 const names=['index.html','style.css','script.js']
 async function create(thread,run,content){
   await store.begin(request(run,thread))
   for(const file of names){
     const id=run+file,preview={id,kind:'create',path:file,summary:file,files:[],diffs:[]},receipt={id,kind:'mutation',action:'create',path:file,label:file,files:[],addedLines:1,removedLines:0}
     const bytes=content+' '+file
     await store.beginMutation(run,root,preview,null,hash(bytes),receipt,[])
     await writeFile(path.join(root,file),bytes)
     await store.finishMutation(run,id,'applied',receipt,await captureSnapshot(root,file))
   }
   await store.checkpoint(run,'done','',1,null,{id:run,type:'completed'})
 }
 async function undo(thread,run){
   const source=await store.rollbackSource(thread,run,run)
   const s={...session(root,await planRollback(root,source.operations)),id:randomUUID(),threadId:thread,turnId:run,tailId:run}
   await store.createRollback(s)
   await executeRollback(s,false,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   return (await reverts(store))[0]
 }
 async function redo(s){
   await store.prepareRedo(s,await planRedo(s))
   const prepared=(await reverts(store))[0]
   await executeRollback(prepared,true,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   await store.clearRollback(s.id)
 }
 async function expectFiles(content){
   for(const file of names){
     if(content===null)assert.equal(await existence(path.join(root,file)),false,file)
     else assert.equal(await readFile(path.join(root,file),'utf8'),content+' '+file)
   }
 }
 try{
   await create('tab1','a','A')
   const first=await undo('tab1','a');await expectFiles(null)
   assert.deepEqual(await readdir(bin),[],'Undoing A creation does not use Recycle Bin')
   await store.close();store=new ChatStore(home,async()=>root)
   assert.equal((await reverts(store))[0].id,first.id)
   await create('tab2','b','B');await expectFiles('B')
   await redo((await reverts(store))[0]);await expectFiles('A')
   const second=await undo('tab2','b');await expectFiles(null)
   await redo(second);await expectFiles('B')
   assert.equal((await store.read('tab1')).length,2)
   assert.equal((await store.read('tab2')).length,2)
   const saved=await Promise.all((await readdir(bin)).map(name=>readFile(path.join(bin,name),'utf8')))
   for(const file of names){assert.ok(saved.includes('A '+file));assert.ok(saved.includes('B '+file))}
 }finally{await store.close()}
})

test('external absolute mutations and workspace-relative mutations share a durable Revert/Redo preview',async t=>{
 const {root,temp,recycle}=await fixture(t)
 const {ChatStore}=await storeModule
 const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
 const {appliedReceipt}=await import('../electron/ai/codeMode/mutations.ts')
 const {captureSnapshot,planRollback,planRedo,executeRollback,rollbackDisplayPath}=await rollback
 const home=path.join(temp,'home');await mkdir(home)
 const external=path.join(temp,'outside.txt'),inside=path.join(root,'inside.txt')
 let store=new ChatStore(home,async()=>root)
 try{
   await store.begin(request('one'))
   const signal=new AbortController().signal
   const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,{mode:'Full access',recycle,ask:async()=>assert.fail(),apply:async prepared=>{
      const before=await captureSnapshot(prepared.root,prepared.relative),receipt=appliedReceipt(prepared.preview)
      await store.beginMutation('one',prepared.root,prepared.preview,prepared.beforeHash,prepared.afterHash,receipt,before)
      const applied=await prepared.apply(signal)
      const after=await captureSnapshot(prepared.root,prepared.relative)
      await store.finishMutation('one',prepared.preview.id,'applied',receipt,after)
      return {status:'applied',path:prepared.preview.path,revision:applied.revision}
   }})
   assert.equal((await dispatch('create_file',addPatch('inside.txt','inside'),signal)).status,'applied')
   assert.equal((await dispatch('create_file',addPatch(external,'outside'),signal)).status,'applied')
   const alias=process.platform==='win32'?external[0].toLowerCase()+external.slice(1):external
   assert.equal((await dispatch('edit_file',updatePatch(alias,'outside','outside updated'),signal)).status,'applied')
   await store.checkpoint('one','done','',1,null,{id:'one',type:'completed'})
   const source=await store.rollbackSource('thread','one','one')
   assert.deepEqual(source.roots,[root])
   const changes=await planRollback(root,source.operations)
   assert.deepEqual(changes.map(change=>rollbackDisplayPath(change)),['inside.txt',external])
   const s={...session(root,changes),tailId:'one'}
   await store.createRollback(s)
   await executeRollback(s,false,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   assert.equal(await existence(inside),false);assert.equal(await existence(external),false)
   await store.close();store=new ChatStore(home,async()=>root)
   const pending=(await reverts(store))[0]
   await writeFile(external,'newer')
   const redo=await planRedo(pending);await store.prepareRedo(pending,redo)
   await executeRollback({...pending,changes:redo,state:'redoing'},true,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   assert.equal(await readFile(inside,'utf8'),'inside');assert.equal(await readFile(external,'utf8'),'outside updated')
 }finally{await store.close()}
})


test('Nested create parent ownership survives reopen, empty-only revert and redo identity renewal',async t=>{
 const {root,temp,recycle}=await fixture(t)
 const {ChatStore}=await storeModule
 const {prepareMutation,appliedReceipt}=await import('../electron/ai/codeMode/mutations.ts')
 const {captureSnapshot,planRollback,executeRollback,planRedo}=await rollback
 const home=path.join(temp,'home');await mkdir(home);await mkdir(path.join(root,'existing'))
 let store=new ChatStore(home,async()=>root)
 const signal=new AbortController().signal
 async function create(relative,content){
   const prepared=await prepareMutation(root,'write',relative,{path:relative,content},signal,recycle)
   const receipt=appliedReceipt(prepared.preview)
   await store.beginMutation('one',root,prepared.preview,prepared.beforeHash,prepared.afterHash,receipt,await captureSnapshot(root,relative))
   const applied=await prepared.apply(signal)
   const after=await captureSnapshot(root,relative);after[0].createdParents=applied.createdParents
   await store.finishMutation('one',prepared.preview.id,'applied',receipt,after)
 }
 async function undo(){
   const source=await store.rollbackSource('thread','one','one')
   const s={...session(root,await planRollback(root,source.operations)),tailId:'one'}
   await store.createRollback(s)
   await executeRollback(s,false,false,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
 }
 async function redo(){
   const pending=await store.revertById('revert')
   await store.prepareRedo(pending,await planRedo(pending))
   await executeRollback(await store.revertById('revert'),true,false,(state,inflight)=>store.markRollback('revert',state,inflight),recycle,false,(root,previous,current)=>store.refreshRecreatedParent('revert',root,previous,current))
   await store.clearRollback('revert')
 }
 try{
   await store.begin(request('one'))
   await create('existing/new/inner/a.txt','A');await create('existing/new/inner/b.txt','B')
   await create('existing/preserved/other.txt','C')
   await store.checkpoint('one','done','',1,null,{id:'one',type:'completed'})
   await writeFile(path.join(root,'existing/preserved/unrelated.txt'),'peer')
   await store.close();store=new ChatStore(home,async()=>root)
   await undo()
   assert.equal(await existence(path.join(root,'existing/new')),false)
   assert.equal(await existence(path.join(root,'existing')),true)
   assert.equal(await readFile(path.join(root,'existing/preserved/unrelated.txt'),'utf8'),'peer')
   assert.equal(await existence(path.join(root,'existing/preserved/other.txt')),false)
   await store.close();store=new ChatStore(home,async()=>root)
   await redo()
   assert.equal(await readFile(path.join(root,'existing/new/inner/a.txt'),'utf8'),'A')
   assert.equal(await readFile(path.join(root,'existing/new/inner/b.txt'),'utf8'),'B')
   assert.equal(await readFile(path.join(root,'existing/preserved/other.txt'),'utf8'),'C')
   // A second undo safely recognizes the redo-created inode.
   await undo();assert.equal(await existence(path.join(root,'existing/new')),false)
   // A second chat may repopulate the same directories before explicit redo.
   await mkdir(path.join(root,'existing/new/inner'),{recursive:true})
   await writeFile(path.join(root,'existing/new/inner/peer.txt'),'new peer')
   await redo()
   assert.equal(await readFile(path.join(root,'existing/new/inner/peer.txt'),'utf8'),'new peer')
   assert.equal(await readFile(path.join(root,'existing/new/inner/a.txt'),'utf8'),'A')
   await undo();assert.equal(await readFile(path.join(root,'existing/new/inner/peer.txt'),'utf8'),'new peer')
   assert.equal(await existence(path.join(root,'existing/new/inner/a.txt')),false)
   await redo();assert.equal(await readFile(path.join(root,'existing/preserved/other.txt'),'utf8'),'C')
 }finally{await store.close()}
})


test('Redo never overwrites a racing file at an implicit parent and does not claim a recreated empty directory',async t=>{
 const {root,recycle}=await fixture(t)
 const {prepareMutation}=await import('../electron/ai/codeMode/mutations.ts')
 const {captureSnapshot,planRollback,executeRollback,planRedo}=await rollback
 const signal=new AbortController().signal
 const p=await prepareMutation(root,'write','new/sub/file.txt',{path:'new/sub/file.txt',content:'A'},signal,recycle)
 const result=await p.apply(signal),after=await captureSnapshot(root,'new/sub/file.txt')
 after[0].createdParents=result.createdParents
 const operations=[{path:'new/sub/file.txt',before:[],after}]
 const s=session(root,await planRollback(root,operations))
 await executeRollback(s,false,false,mark(s),recycle);assert.equal(await existence(path.join(root,'new')),false)
 await writeFile(path.join(root,'new'),'unrelated obstacle')
 await assert.rejects(planRedo(s),/Links|conflict/i)
 assert.equal(await readFile(path.join(root,'new'),'utf8'),'unrelated obstacle')
 await rename(path.join(root,'new'),path.join(root,'preserve.txt'))
 await mkdir(path.join(root,'new','sub'),{recursive:true}) // user-created replacement
 s.changes=await planRedo(s);s.state='redoing'
 let claimed=0
 await executeRollback(s,true,false,mark(s),recycle,false,async()=>{claimed++})
 assert.equal(claimed,0)
 const again=session(root,await planRollback(root,operations))
 await executeRollback(again,false,false,mark(again),recycle)
 assert.equal(await existence(path.join(root,'new','sub')),true,'Even empty directories of another owner remain')
 assert.equal(await existence(path.join(root,'new','sub','file.txt')),false)
})
