// Reproduce scoped allocation/latency measurements in a fresh Node process.
// Usage: node --expose-gc tests/allocation-benchmark.cjs search|history|revert|activity-full|activity-lazy|diff
const {mkdtemp,mkdir,writeFile,realpath,rm}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {registerHooks}=require('node:module')
const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}})
const mode=process.argv[2]
assert.ok(['search','history','revert','activity-full','activity-lazy','diff'].includes(mode)&&global.gc,'Select benchmark and use --expose-gc')
const pause=()=>new Promise(resolve=>setImmediate(resolve))
async function collect(){for(let i=0;i<3;i++){global.gc();await pause()}return process.memoryUsage()}
const mib=n=>Math.round(n/1048576*100)/100
const difference=(after,before)=>Object.fromEntries(['heapUsed','external','rss'].map(key=>[key,mib(after[key]-before[key])]))
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]
async function main(){
  const parent=await realpath(tmpdir()), root=await mkdtemp(path.join(parent,'tidecode-alloc-perf-'))
  let store
  try{
    if(mode==='diff'){
      const {ChatDiffSnapshot}=await import('../src/components/chat/chatDiffSnapshot.ts')
      const baseline=await collect(), snapshots=Array.from({length:16},(_,i)=>new ChatDiffSnapshot({filename:'file'+i+'.txt',
        oldContent:Buffer.from(('original '+i+'; unchanged line\n').repeat(28000)).toString(),
        newContent:Buffer.from(('modified '+i+'; unchanged line\n').repeat(28000)).toString()}))
      const before=await collect(), rawBytes=snapshots.reduce((sum,snapshot)=>sum+snapshot.storedBytes,0), started=performance.now()
      for(const snapshot of snapshots)await snapshot.compact()
      const elapsedMs=performance.now()-started,after=await collect()
      assert.ok(snapshots.every(snapshot=>!snapshot.current()))
      assert.equal((await snapshots[8].read()).newContent,('modified 8; unchanged line\n').repeat(28000))
      console.log(JSON.stringify({mode,elapsedMs,rawBytes,compressedBytes:snapshots.reduce((sum,snapshot)=>sum+snapshot.storedBytes,0),before:difference(before,baseline),after:difference(after,baseline)}))
      return
    }
    if(mode==='search'){
      const {searchProject}=await import('../electron/projects/projectSearch.ts')
      for(let i=0;i<32;i++)await writeFile(path.join(root,'file'+i+'.txt'),'x'.repeat(1024*1024-30)+'\n'+'a'.repeat(80)+' needle '+ 'b'.repeat(110))
      const before=await collect(),start=performance.now()
      const retained=await searchProject(root,'needle',{regex:false,wholeWord:false,matchCase:true},new AbortController().signal)
      const elapsed=performance.now()-start,after=await collect()
      assert.equal(retained.results.matches.length,32)
      const digest=createHash('sha256').update(JSON.stringify(retained.results.matches)).digest('hex')
      console.log(JSON.stringify({mode,elapsedMs:Math.round(elapsed),retainedMiB:difference(after,before),digest}))
      return
    }
    const {ChatStore}=await import('../electron/chat/chatStore.ts')
    store=new ChatStore(root)
    await store.list();await store.close();store=undefined
    const db=new DatabaseSync(path.join(root,'.tidecode','v2','chats.sqlite'))
    if(mode.startsWith('activity-')){
      db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at) VALUES(?,?,?,?,?)').run('chat','Fixture','project','profile',0)
      const insert=db.prepare("INSERT INTO turns(run_id,thread_id,user_text,assistant_text,model,status,owner_pid,started_at,finished_at,thinking_at,reasoning,tool_receipts_json) VALUES(?,?,?,?,?,'completed',0,0,1000,1,?,?)")
      const reasoning='Reasoning fixture\n'.repeat(4000), receipt=JSON.stringify([{id:'read',kind:'read',label:'Read fixture',path:'file.txt',text:'Source line\n'.repeat(4000),startLine:1,endLine:4000}])
      for(let i=0;i<100;i++)insert.run('run-'+i,'chat','Question '+i,'Answer '+i,'fixture',reasoning,receipt)
    }else if(mode==='history'){
      db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at) VALUES(?,?,?,?,?)').run('chat','Fixture','project','profile',0)
      const insert=db.prepare("INSERT INTO turns(run_id,thread_id,user_text,assistant_text,model,status,owner_pid,started_at,provider_json) VALUES(?,?,?,?,?,'completed',0,0,?)")
      const trace=JSON.stringify([{role:'assistant',content:'x'.repeat(65536)}])
      for(let i=0;i<50;i++)insert.run('run-'+i,'chat','Question '+i,'Answer '+i,'fixture',trace)
    }else{
      const insert=db.prepare("INSERT INTO code_reverts(id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid) VALUES(?,?,?,?,?,NULL,?,'preview',NULL,0)")
      for(let i=0;i<4;i++)insert.run('revert-'+i,'chat-'+i,'project-'+i,'turn','tail',JSON.stringify([{path:'file.txt',original:[{path:'file.txt',kind:'file',bytes:'A'.repeat(4*1024*1024),mode:420,mtime:0,atime:0}],reverted:[]}]))
    }
    db.close();store=new ChatStore(root);await store.list()
    const samples=[]
    for(let i=0;i<7;i++){
      const before=await collect(),started=performance.now()
      let result
      if(mode.startsWith('activity-'))result=await store.read('chat',mode==='activity-lazy')
      else if(mode==='history')result=await store.read('chat')
      else result=typeof store.revertById==='function'?await store.projectRevertStatus('absent-project'):(await store.reverts()).find(item=>item.projectId==='absent-project')
      const elapsed=performance.now()-started,after=process.memoryUsage()
      if(mode==='history')assert.equal(result.length,100);else if(mode.startsWith('activity-')){assert.equal(result.length,200);assert.equal(result[1].live.activityDeferred===true,mode==='activity-lazy')}else assert.equal(result,undefined)
      samples.push({ms:elapsed,allocation:difference(after,before)})
    }
    console.log(JSON.stringify({mode,medianMs:median(samples.map(x=>x.ms)),medianAllocationMiB:Object.fromEntries(['heapUsed','external','rss'].map(key=>[key,median(samples.map(s=>s.allocation[key]))])),samples}))
  }finally{
    await store?.close()
    const target=await realpath(root)
    assert.equal(path.dirname(target),parent);assert.ok(path.basename(target).startsWith('tidecode-alloc-perf-'))
    await rm(target,{recursive:true,force:true})
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})