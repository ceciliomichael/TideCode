const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,mkdir,writeFile,readFile,rename,rm,realpath,lstat}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {pathToFileURL}=require('node:url')
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}})
const rollback=import('../electron/ai/codeMode/rollback.ts')
const storeModule=import('../electron/chat/chatStore.ts')
async function fixture(t){
 const parent=await realpath(tmpdir()), temp=await mkdtemp(path.join(parent,'tidecode-rollback-')), root=path.join(temp,'project'), bin=path.join(temp,'bin')
 await mkdir(root);await mkdir(bin)
 t.after(async()=>{assert.equal(path.dirname(await realpath(temp)),parent);assert.ok(path.basename(temp).startsWith('tidecode-rollback-'));await rm(temp,{recursive:true,force:true})})
 return {root,temp,recycle:target=>rename(target,path.join(bin,randomUUID()))}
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
test('rollback refuses conflicting external bytes before touching any other file; blocked redo can retry',async t=>{
 const {root,recycle}=await fixture(t)
 const {captureSnapshot,planRollback,executeRollback}=await rollback
 await writeFile(path.join(root,'a.txt'),'old a');await writeFile(path.join(root,'b.txt'),'old b')
 const a=await captureSnapshot(root,'a.txt'),b=await captureSnapshot(root,'b.txt')
 await writeFile(path.join(root,'a.txt'),'new a');await writeFile(path.join(root,'b.txt'),'new b')
 const aa=await captureSnapshot(root,'a.txt'),bb=await captureSnapshot(root,'b.txt')
 const ops=[{path:'a.txt',before:a,after:aa},{path:'b.txt',before:b,after:bb}]
 await writeFile(path.join(root,'b.txt'),'manual b')
 await assert.rejects(planRollback(root,ops),/Rollback conflict: b.txt/)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'new a')
 await writeFile(path.join(root,'b.txt'),'new b')
 // Read the new exact revision to construct an independent valid fixture.
 ops[1].after=await captureSnapshot(root,'b.txt')
 const s=session(root,await planRollback(root,ops))
 await executeRollback(s,false,false,mark(s),recycle)
 await writeFile(path.join(root,'b.txt'),'manual after preview')
 await assert.rejects(executeRollback(s,true,false,mark(s),recycle),/Rollback conflict: b.txt/)
 assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'old a')
 assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'manual after preview')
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
 const {root,temp,recycle}=await fixture(t)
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
   const pending=(await store.reverts())[0];assert.equal(pending.state,'preview')
   await assert.rejects(store.begin(request('unrelated','other')),/pending workspace revert/)
   await executeRollback(pending,true,true,(state,inflight)=>store.markRollback(s.id,state,inflight),recycle)
   await store.clearRollback(s.id)
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'changed')
   assert.equal((await store.read('thread')).length,2)
   const again=await store.rollbackSource('thread','one','one')
   const final={...session(root,await planRollback(root,again.operations)),tailId:'one'}
   await store.createRollback(final);await executeRollback(final,false,false,(state,inflight)=>store.markRollback(final.id,state,inflight),recycle)
   await store.begin({...request('replacement'),text:'Revised',replace:{turnId:'one',expectedTailId:'one',revertId:final.id}})
   assert.deepEqual(await store.reverts(),[])
   assert.equal((await store.read('thread'))[0].text,'Revised')
   assert.equal(await readFile(path.join(root,'file.txt'),'utf8'),'initial')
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
   const pending=(await store.reverts())[0];assert.equal(pending.state,'undoing');assert.ok(pending.inflight)
   assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'old')
   assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new')
   await executeRollback(pending,true,true,(state,inflight)=>store.markRollback(pending.id,state,inflight),recycle)
   await store.clearRollback(pending.id)
   assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'new')
   assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'new')
   assert.deepEqual(await store.reverts(),[])
   assert.equal((await store.read('thread')).length,2)
 }finally{await store.close()}
})
