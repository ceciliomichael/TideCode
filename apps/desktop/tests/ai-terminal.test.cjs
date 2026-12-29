const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,realpath,writeFile,mkdir,rm}=require('node:fs/promises')
const path=require('node:path')
const {tmpdir}=require('node:os')
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}
}})
const {signal}=new AbortController()
const windows={skip:process.platform!=='win32'}
async function fixture(t){
  const parent=await realpath(tmpdir()),root=await mkdtemp(path.join(parent,'tidecode-ai-terminal-test-'))
  await mkdir(path.join(root,'nested'))
  await writeFile(path.join(root,'file.txt'),'fixture')
  t.after(async()=>{assert.equal(path.dirname(await realpath(root)),parent);assert.ok(path.basename(root).startsWith('tidecode-ai-terminal-test-'));await rm(root,{recursive:true,force:true})})
  return root
}
const text=result=>result.output.map(i=>i.text).join('')
test('native terminal approval, guarded cwd, cursor, cross-thread isolation and exit code',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {executeCodeMode}=await import('../electron/ai/codeMode/executor.ts')
  const {DeferredOperation}=await import('../electron/ai/codeMode/approval.ts')
  const manager=new AiTerminalProcesses()
  t.after(()=>manager.close())
  const scope={owner:{},threadId:'thread',projectId:'project',profileId:'profile',runId:'turn'}
  const receipts=[];let allowed=false,asked=0
  const policy={mode:'Manual',recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async preview=>{
    asked++;assert.equal(preview.kind,'command');assert.equal(preview.path,path.join(root,'nested'));assert.ok(preview.command.includes('FIRST'));return allowed
  }}
  const {dispatch}=createWorkspaceRegistry(async()=>root,async receipt=>{receipts.push(receipt)},policy,8192,undefined,{manager,scope})
  const code='return await tools.terminal({command:data.command,cwd:"@workspace/nested",waitMs:50})'
  const command='node -e "console.log(process.cwd());console.log(\'FIRST\');setTimeout(()=>{console.log(\'LAST\');process.exit(7)},500)"'
  for(const cwd of ['@workspace/../outside','file.txt','@attachments/x.png']){
    const invalid=await dispatch('terminal',{cwd,command},signal)
    assert.equal(invalid.status,'error')
  }
  assert.equal(asked,0)
  const denied=await executeCodeMode(code,dispatch,signal,{command})
  assert.ok(denied instanceof DeferredOperation);assert.equal(asked,0)
  assert.equal((await denied.complete(signal)).result.status,'denied')
  allowed=true
  const approved=await executeCodeMode(code,dispatch,signal,{command})
  assert.ok(approved instanceof DeferredOperation)
  let result=(await approved.complete(signal)).result
  assert.equal(asked,2)
  assert.ok(['running','exited'].includes(result.status))
  const other=createWorkspaceRegistry(async()=>root,undefined,policy,8192,undefined,{manager,scope:{...scope,threadId:'other'}})
  assert.equal((await other.dispatch('monitor',{id:result.id},signal)).status,'error')
  let combined=text(result)
  for(let i=0;i<20&&(result.status==='running'||result.hasMore);i++){
    const next=await dispatch('monitor',{id:result.id,cursor:result.nextCursor,waitMs:500},signal)
    combined+=text(next); result=next
  }
  assert.equal(result.status,'exited');assert.ok(result.exitCode!==0)
  assert.ok(combined.includes(path.join(root,'nested')))
  assert.equal((combined.match(/FIRST/g)||[]).length,1);assert.equal((combined.match(/LAST/g)||[]).length,1)
  assert.equal(asked,2)
  assert.ok(receipts.some(r=>r.kind==='terminal'&&r.command===command))
  assert.ok(!receipts.some(r=>r.kind==='mutation'))
})
test('Windows Job Object stops the entire child tree and process IDs stay scoped',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const {terminalEnvironment}=await import('../electron/ai/terminal/windowsLauncher.ts')
  const manager=new AiTerminalProcesses()
  t.after(()=>manager.close())
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  const command='node -e "const c=require(\'node:child_process\').spawn(process.execPath,[\'-e\',\'setInterval(()=>{},1000)\'],{stdio:\'ignore\',windowsHide:true});console.log(c.pid);setInterval(()=>{},1000)"'
  let r=await manager.start(scope,command,root,1000,signal)
  let combined=text(r)
  for(let i=0;i<10&&!/\d+/.test(combined);i++){
    r=await manager.monitor(scope,r.id,r.nextCursor,500,signal);combined+=text(r)
  }
  const pid=Number(combined.match(/\d+/)?.[0])
  assert.ok(pid>0,combined);assert.doesNotThrow(()=>process.kill(pid,0))
  await assert.rejects(manager.terminate({...scope,owner:{}},r.id))
  const stopped=await manager.terminate(scope,r.id,r.nextCursor)
  assert.equal(stopped.status,'stopped')
  for(let i=0;i<20;i++){
    try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')break;throw e}
    await new Promise(r=>setTimeout(r,25))
  }
  assert.throws(()=>process.kill(pid,0),/ESRCH/)
  assert.deepEqual(terminalEnvironment({PATH:'fixture',OPENAI_API_KEY:'not exposed',USERPROFILE:'fixture'}),{PATH:'fixture',USERPROFILE:'fixture'})
})
test('terminal output pages stay bounded and report discarded output',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  let result=await manager.start(scope,'node -e "console.log(\'x\'.repeat(400000))"',root,1500,signal)
  assert.equal(result.status,'exited')
  assert.equal(result.truncated,true)
  assert.ok(result.hasMore)
  let pages=0,bytes=Buffer.byteLength(text(result))
  while(result.hasMore&&pages++<50){
    const prior=result.nextCursor
    result=await manager.monitor(scope,result.id,prior,0,signal)
    assert.notEqual(result.nextCursor,prior)
    assert.ok(Buffer.byteLength(JSON.stringify(result))<16384)
    bytes+=Buffer.byteLength(text(result))
  }
  assert.ok(pages<50&&bytes<=256*1024)
})

test('detached children remain managed or terminate with the shell, never orphaned',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  const command='node -e "const c=require(\'node:child_process\').spawn(process.execPath,[\'-e\',\'setInterval(()=>{},1000)\'],{stdio:\'ignore\',windowsHide:true});console.log(c.pid);c.unref()"'
  let r=await manager.start(scope,command,root,1200,signal)
  let output=text(r)
  for(let i=0;i<10&&!/\d+/.test(output);i++){
    r=await manager.monitor(scope,r.id,r.nextCursor,300,signal);output+=text(r)
  }
  const pid=Number(output.match(/\d+/)?.[0])
  assert.ok(pid>0,output)
  if(r.status==='running'){
    assert.doesNotThrow(()=>process.kill(pid,0))
    const stopped=await manager.terminate(scope,r.id,r.nextCursor)
    assert.equal(stopped.status,'stopped')
  }else assert.equal(r.status,'exited')
  assert.throws(()=>process.kill(pid,0),/ESRCH/)
})

test('terminal launch obeys Manual, optional Approve for me, and Full access',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {executeCodeMode}=await import('../electron/ai/codeMode/executor.ts')
  const {DeferredOperation}=await import('../electron/ai/codeMode/approval.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  for(const [mode,signalApproval,expectsReview] of [
    ['Manual',undefined,true],['Manual',false,true],['Approve for me',undefined,false],
    ['Approve for me',false,false],['Approve for me',true,true],['Full access',undefined,false],['Full access',true,false],
  ]){
    let asked=0
    const policy={mode,recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async()=>{asked++;return true}}
    const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,policy,8192,undefined,{manager,scope})
    const code='return await tools.terminal({command:"node -e \\"console.log(123)\\"",waitMs:1000}'+(signalApproval===undefined?'':',{requireApproval:'+signalApproval+'}')+')'
    const outcome=await executeCodeMode(code,dispatch,signal)
    assert.equal(outcome instanceof DeferredOperation,expectsReview,mode+' '+signalApproval)
    const result=expectsReview?(await outcome.complete(signal)).result:outcome
    assert.equal(asked,expectsReview?1:0)
    assert.ok(['running','exited'].includes(result.status),JSON.stringify(result))
    const finished=result.status==='running'?await manager.monitor(scope,result.id,result.nextCursor,2000,signal):result
    if(finished.status==='running')await manager.terminate(scope,result.id,result.nextCursor)
  }
})

test('UI status tracks actual native exits and stops without exposing another chat',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses()
  t.after(()=>manager.close())
  const scope={owner:{},threadId:'owned',projectId:'project',profileId:'profile',runId:'turn'}
  const states=[]
  const unsubscribe=manager.onStatusChange((owner,id,state)=>states.push({owner,id,state}))
  t.after(unsubscribe)
  const launched=await manager.start(scope,'node -e "setTimeout(()=>process.exit(7),1500)"',root,50,signal)
  assert.equal(launched.status,'running')
  assert.deepEqual(manager.statusOwned(scope.owner,scope.threadId,launched.id),{status:'running',exitCode:null})
  for(const [owner,thread,id] of [[{},scope.threadId,launched.id],[scope.owner,'other',launched.id],[scope.owner,scope.threadId,'missing']])
    assert.deepEqual(manager.statusOwned(owner,thread,id),{status:'unavailable',exitCode:null})
  let result=launched
  while(result.status==='running')result=await manager.monitor(scope,result.id,result.nextCursor,2000,signal)
  assert.equal(result.status,'exited')
  assert.ok(result.exitCode!==0&&result.exitCode!==null)
  assert.deepEqual(manager.statusOwned(scope.owner,scope.threadId,result.id),{status:'exited',exitCode:result.exitCode})
  assert.deepEqual(states.filter(e=>e.id===result.id).map(e=>e.state.status),['running','exited'])
  assert.equal(launched.status,'running','Historical initial result remains untouched')
  const persistent=await manager.start(scope,'node -e "setInterval(()=>{},1000)"',root,50,signal)
  await manager.terminateOwned(scope.owner,scope.threadId,persistent.id)
  assert.deepEqual(states.filter(e=>e.id===persistent.id).map(e=>e.state.status),['running','stopped'])
  assert.equal(manager.statusOwned(scope.owner,scope.threadId,persistent.id).status,'stopped')
})

test('Full access runs with an external cwd and unbound Chat can supply an absolute cwd',windows,async t=>{
 const root=await fixture(t)
 const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
 const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
 const manager=new AiTerminalProcesses();t.after(()=>manager.close())
 const scope={owner:{},threadId:'thread',projectId:'project',profileId:'profile',runId:'turn'}
 const policy={mode:'Full access',recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async()=>assert.fail('No approval in Full access')}
 for(const workspace of [path.join(root,'nested'),null]){
   const {dispatch}=createWorkspaceRegistry(async()=>workspace,undefined,policy,8192,undefined,{manager,scope})
   let result=await dispatch('terminal',{command:'node -e "console.log(process.cwd())"',cwd:root,waitMs:5000},signal,{requireApproval:true})
   assert.equal(result.status,'exited');assert.equal(result.exitCode,0)
   assert.ok(text(result).includes(root),text(result))
 }
})
