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
  const command='node -e "console.log(process.cwd());console.log(\'FIRST\');setTimeout(()=>{console.log(\'LAST\');process.exit(7)},500)"'
  const code='return await tools.terminal({command:'+JSON.stringify(command)+',cwd:"@workspace/nested",waitMs:50})'
  for(const cwd of ['@workspace/../outside','file.txt','@attachments/x.png']){
    const invalid=await dispatch('terminal',{cwd,command},signal)
    assert.equal(invalid.status,'error')
  }
  assert.equal(asked,0)
  const denied=await executeCodeMode(code,dispatch,signal)
  assert.ok(denied instanceof DeferredOperation);assert.equal(asked,0)
  assert.equal((await denied.complete(signal)).result.status,'denied')
  allowed=true
  const approved=await executeCodeMode(code,dispatch,signal)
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


async function waitFor(manager,scope,result,expected){
  let combined=text(result)
  for(let attempt=0;attempt<25;attempt++){
    if(expected.test(combined+'\n'+(result.screen??'')))return {result,combined}
    if(!['starting','running'].includes(result.status)&&!result.hasMore)break
    result=await manager.monitor(scope,result.id,result.nextCursor,300,signal)
    combined+=text(result)
  }
  assert.fail('Expected '+expected+' in '+JSON.stringify({state:result.status,combined,screen:result.screen}))
}

test('interactive ConPTY handles Y/N, Enter and Unicode text through QuickJS',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {executeCodeMode}=await import('../electron/ai/codeMode/executor.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'interactive',projectId:'p',profileId:'p',runId:'turn'}
  const receipts=[];const policy={mode:'Full access',recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async()=>assert.fail()}
  const {dispatch}=createWorkspaceRegistry(async()=>root,async receipt=>{receipts.push(receipt)},policy,8192,undefined,{manager,scope})
  await writeFile(path.join(root,'prompts.cjs'),`const readline=require('node:readline/promises');(async()=>{const rl=readline.createInterface({input:process.stdin,output:process.stdout});console.log('TTY:'+process.stdin.isTTY);const answer=await rl.question('Continue? (y/n) ');console.log('Answer:'+answer);await rl.question('Press Enter to continue ');const unicode=await rl.question('Your Unicode text: ');console.log('Unicode:'+unicode);rl.close()})()`)
  const call=(name,args)=>executeCodeMode('return await tools.'+name+'('+JSON.stringify(args)+')',dispatch,signal)
  let r=await call('terminal',{command:'node prompts.cjs',waitMs:50})
  let p=await waitFor(manager,scope,r,/Continue\? \(y\/n\)/);r=p.result
  assert.match(p.combined+'\n'+r.screen,/TTY:true/)
  r=await call('terminal_input',{id:r.id,text:'y',key:'Enter',cursor:r.nextCursor,waitMs:300})
  p=await waitFor(manager,scope,r,/Press Enter to continue/);r=p.result
  assert.match(p.combined+'\n'+r.screen,/Answer:y/)
  r=await call('terminal_input',{id:r.id,key:'Enter',cursor:r.nextCursor})
  p=await waitFor(manager,scope,r,/Your Unicode text:/);r=p.result
  r=await call('terminal_input',{id:r.id,text:'h\u00e9llo \u4e16\u754c',key:'Enter',cursor:r.nextCursor})
  p=await waitFor(manager,scope,r,/Unicode:h\u00e9llo \u4e16\u754c/);r=p.result
  for(let i=0;i<20&&r.status==='running';i++)r=await manager.monitor(scope,r.id,r.nextCursor,250,signal)
  assert.equal(r.status,'exited');assert.equal(r.exitCode,0)
  assert.equal(receipts.filter(r=>r.kind==='terminal'&&r.label==='Sent terminal input').length,3)
  assert.ok(receipts.filter(r=>r.label==='Sent terminal input').every(r=>!r.command))
})

test('real alternate terminal screen follows arrow menu redraw and Ctrl+C interrupts',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'menu',projectId:'p',profileId:'p',runId:'turn'}
  const script="process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write('\\x1b[?1049h\\x1b[2J\\x1b[HMenu: first');process.stdin.on('data',b=>{if(b.toString().includes('\\x1b[B'))process.stdout.write('\\x1b[H\\x1b[KMenu: second');if(b.includes(3)){process.stdout.write('\\x1b[?1049lInterrupted\\r\\n');process.exit(0)}})"
  await writeFile(path.join(root,'menu.cjs'),script)
  let r=await manager.start(scope,'node menu.cjs',root,50,signal)
  r=(await waitFor(manager,scope,r,/Menu: first/)).result
  assert.match(r.screen,/Menu: first/)
  r=await manager.input(scope,r.id,undefined,'ArrowDown',r.nextCursor,500,signal)
  r=(await waitFor(manager,scope,r,/Menu: second/)).result
  assert.match(r.screen,/Menu: second/);assert.doesNotMatch(r.screen,/Menu: first/)
  r=await manager.input(scope,r.id,undefined,'Ctrl+C',r.nextCursor,500,signal)
  r=(await waitFor(manager,scope,r,/Interrupted/)).result
  for(let i=0;i<20&&r.status==='running';i++)r=await manager.monitor(scope,r.id,r.nextCursor,250,signal)
  assert.equal(r.status,'exited')
})

test('interactive input enforces scope, cancellation, cursor, named key and approval parity',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {executeCodeMode}=await import('../electron/ai/codeMode/executor.ts')
  const {DeferredOperation}=await import('../electron/ai/codeMode/approval.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'thread',projectId:'p',profileId:'p',runId:'turn'}
  await writeFile(path.join(root,'lines.cjs'),"const rl=require('node:readline').createInterface({input:process.stdin,output:process.stdout});console.log('Ready');rl.on('line',line=>console.log('Received:'+line))")
  let r=await manager.start(scope,'node lines.cjs',root,50,signal)
  r=(await waitFor(manager,scope,r,/Ready/)).result
  for(const other of [{owner:{}},{threadId:'other'},{projectId:'other'},{profileId:'other'}])await assert.rejects(manager.input({...scope,...other},r.id,'x','Enter',r.nextCursor,0,signal),/unavailable/)
  await assert.rejects(manager.input(scope,r.id,'x','Enter','bad cursor',0,signal),/cursor/)
  const abort=new AbortController();abort.abort()
  await assert.rejects(manager.input(scope,r.id,'x','Enter',r.nextCursor,0,abort.signal),{name:'AbortError'})
  for(const args of [[undefined,undefined],['\x1b',undefined],['line\n',undefined],['a'.repeat(4097),undefined],['x','Unknown']])await assert.rejects(manager.input(scope,r.id,...args,r.nextCursor,0,signal))
  for(const [mode,approval,review] of [['Manual',false,true],['Approve for me',true,true],['Approve for me',false,false],['Full access',true,false]]){
    let asks=0,allow=false
    const policy={mode,recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async preview=>{
      asks++;assert.equal(preview.summary,'Send terminal input');assert.match(preview.command,/Press Enter/);return allow
    }}
    const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,policy,8192,undefined,{manager,scope})
    const value=mode.replace(/ /g,'-')+'-'+approval
    const code='return await tools.terminal_input('+JSON.stringify({id:r.id,text:value,key:'Enter',cursor:r.nextCursor,waitMs:100})+','+JSON.stringify({requireApproval:approval})+')'
    if(review){const denied=await executeCodeMode(code,dispatch,signal);assert.ok(denied instanceof DeferredOperation);assert.equal((await denied.complete(signal)).result.status,'denied')}
    allow=true
    const result=await executeCodeMode(code,dispatch,signal)
    assert.equal(result instanceof DeferredOperation,review)
    r=review?(await result.complete(signal)).result:result
    assert.equal(asks,review?2:0)
    const seen=await waitFor(manager,scope,r,new RegExp('Received:'+value));r=seen.result
    assert.equal((seen.combined.match(new RegExp('Received:'+value,'g'))||[]).length,1)
  }
  const stopped=await manager.terminate(scope,r.id,r.nextCursor)
  assert.equal(stopped.status,'stopped')
  await assert.rejects(manager.input(scope,r.id,'again','Enter',undefined,0,signal),/not accepting/)
})

test('stop under heavy native output and input cancellation stay bounded',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'flood',projectId:'p',profileId:'p',runId:'turn'}
  await writeFile(path.join(root,'flood.cjs'),"console.log('Ready');setInterval(()=>process.stdout.write('x'.repeat(30000)),5)")
  let r=await manager.start(scope,'node flood.cjs',root,100,signal)
  r=(await waitFor(manager,scope,r,/Ready/)).result
  const start=Date.now()
  assert.equal((await manager.terminate(scope,r.id,r.nextCursor)).status,'stopped')
  assert.ok(Date.now()-start<4500,'Heavy output cannot block process termination')
  await writeFile(path.join(root,'silent.cjs'),"process.stdin.setRawMode(true);process.stdin.resume();console.log('Ready');process.stdin.on('data',()=>{});setInterval(()=>{},1000)")
  r=await manager.start(scope,'node silent.cjs',root,100,signal)
  r=(await waitFor(manager,scope,r,/Ready/)).result
  const abort=new AbortController()
  const pending=manager.input(scope,r.id,'x',undefined,r.nextCursor,5000,abort.signal)
  setTimeout(()=>abort.abort(),100)
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(manager.statusOwned(scope.owner,scope.threadId,r.id).status,'running')
  const queued=manager.input(scope,r.id,'y',undefined,r.nextCursor,5000,signal)
  await new Promise(resolve=>setTimeout(resolve,50))
  const stopped=await manager.terminate(scope,r.id,r.nextCursor)
  assert.equal(stopped.status,'stopped')
  assert.equal((await queued).status,'stopped')
})

test('managed native shell preserves Unicode through a native pipeline',windows,async t=>{
  const root=await fixture(t)
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const manager=new AiTerminalProcesses();t.after(()=>manager.close())
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  const command='node -e "console.log(String.fromCodePoint(0x2713,0x20,0x4e16,0x754c))" | node -e "process.stdin.pipe(process.stdout)"'
  let r=await manager.start(scope,command,root,1000,signal)
  let combined=text(r)
  for(let i=0;i<20&&(r.status==='running'||r.hasMore);i++){
    r=await manager.monitor(scope,r.id,r.nextCursor,500,signal);combined+=text(r)
  }
  assert.equal(r.status,'exited')
  assert.equal(r.exitCode,0)
  assert.ok(combined.includes(String.fromCodePoint(0x2713,0x20,0x4e16,0x754c)),JSON.stringify(combined))
})

test('terminal waits clamp positive integers without changing process lifetime or approvals',windows,async t=>{
  const root=await fixture(t)
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const waits=[]
  const scope={owner:{},threadId:'a',projectId:'p',profileId:'p',runId:'r'}
  const result={id:'fixture',status:'running',exitCode:null,shell:'powershell.exe',cwd:root,output:[],nextCursor:'cursor',hasMore:false,truncated:false}
  const manager={
    start:async(_scope,_command,_cwd,wait)=>{waits.push(wait);return result},
    monitor:async(_scope,_id,_cursor,wait)=>{waits.push(wait);return result},
    inputTarget:()=>root,
    input:async(_scope,_id,_text,_key,_cursor,wait)=>{waits.push(wait);return result}
  }
  const policy={mode:'Full access',recycle:async()=>assert.fail(),apply:async()=>assert.fail(),ask:async()=>assert.fail()}
  const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,policy,8192,undefined,{manager,scope})
  for(const [name,args,defaultWait] of [['terminal',{command:'echo test'},1000],['monitor',{id:'fixture'},2000],['terminal_input',{id:'fixture',key:'Enter'},1000]]){
    for(const [waitMs,expected] of [[undefined,defaultWait],[0,0],[5000,5000],[120000,5000]]){
      const response=await dispatch(name,{...args,...(waitMs===undefined?{}:{waitMs})},signal)
      assert.equal(response.status,'running')
      assert.equal(waits.pop(),expected)
    }
    for(const waitMs of [-1,1.5,'1000',Infinity]){
      const response=await dispatch(name,{...args,waitMs},signal)
      assert.equal(response.status,'error')
      assert.match(response.message,/nonnegative integer/)
    }
    const response=await dispatch(name,{...args,timeoutMs:120000},signal)
    assert.equal(response.status,'error')
    assert.match(response.message,/Use waitMs instead of timeoutMs/)
    assert.equal(waits.length,0)
  }
})

test('recognizes registered PowerShell MSIX paths without accepting unrelated WindowsApps launchers',async()=>{
  const {packagedPowerShellPath}=await import('../electron/ai/terminal/windowsLauncher.ts')
  const local='C:\\Users\\Fixture\\AppData\\Local'
  const aliases=path.win32.join(local,'Microsoft','WindowsApps')
  assert.equal(packagedPowerShellPath(path.win32.join(aliases,'pwsh.exe'),local),'alias')
  assert.equal(packagedPowerShellPath(path.win32.join(aliases,'Microsoft.PowerShell_8wekyb3d8bbwe','pwsh.exe'),local),'alias')
  assert.equal(packagedPowerShellPath('C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe\\pwsh.exe',local),'file')
  assert.equal(packagedPowerShellPath('C:\\Program Files\\WindowsApps\\Unrelated_1_x64__publisher\\pwsh.exe',local),undefined)
  assert.equal(packagedPowerShellPath('C:\\Program Files\\PowerShell\\7\\pwsh.exe',local),undefined)
})
test('genuine PowerShell MSIX alias and executable retain process tree, monitor and exit code',windows,async t=>{
  const {execFileSync}=require('node:child_process')
  const {WindowsTerminalLauncher}=await import('../electron/ai/terminal/windowsLauncher.ts')
  const {AiTerminalProcesses}=await import('../electron/ai/terminal/processes.ts')
  const systemShell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
  const install=execFileSync(systemShell,['-NoLogo','-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name Microsoft.PowerShell).InstallLocation'],{encoding:'utf8',windowsHide:true,timeout:15000}).trim()
  if(!install){t.skip('Official PowerShell MSIX is not installed');return}
  const root=await fixture(t)
  const alias=path.join(process.env.LOCALAPPDATA,'Microsoft/WindowsApps/pwsh.exe')
  const candidates=[path.join(install,'pwsh.exe')]
  try{if(require('node:fs').lstatSync(alias).isSymbolicLink())candidates.push(alias)}catch{/* Disabled execution alias */}
  for(const executable of candidates){
    const manager=new AiTerminalProcesses(new WindowsTerminalLauncher(async()=>[{executable,args:['-NoLogo']}]))
    try{
      const scope={owner:{},threadId:'msix',projectId:'p',profileId:'p',runId:'r'}
      const command='Write-Output ("TIDE_VERSION:"+$PSVersionTable.PSVersion.ToString()); Write-Output (Get-Location).Path; Start-Sleep -Milliseconds 800; Write-Output "TIDE_FINISHED"; exit 7'
      let result=await manager.start(scope,command,root,50,signal)
      assert.equal(result.shell,'pwsh.exe');assert.equal(result.shellNotice,undefined)
      let output=text(result)
      for(let i=0;i<20&&(result.status==='running'||result.hasMore);i++){
        result=await manager.monitor(scope,result.id,result.nextCursor,300,signal);output+=text(result)
      }
      assert.equal(result.status,'exited',output);assert.equal(result.exitCode,7,output)
      assert.match(output,/TIDE_VERSION:7\./);assert.ok(output.includes(root));assert.ok(output.includes('TIDE_FINISHED'))
      const childCommand='$child=Start-Process -FilePath "$env:SystemRoot\\System32\\ping.exe" -ArgumentList "-n 8 127.0.0.1" -PassThru -WindowStyle Hidden; Write-Output ("TIDE_PIDS:"+$PID+":"+$child.Id); Start-Sleep -Seconds 9'
      result=await manager.start(scope,childCommand,root,1000,signal);output=text(result)
      for(let i=0;i<10&&!/TIDE_PIDS:\d+:\d+/.test(output);i++){
        result=await manager.monitor(scope,result.id,result.nextCursor,200,signal);output+=text(result)
      }
      const match=output.match(/TIDE_PIDS:(\d+):(\d+)/);assert.ok(match,output)
      const pids=match.slice(1).map(Number)
      assert.equal(result.status,'running');for(const pid of pids)assert.doesNotThrow(()=>process.kill(pid,0))
      const stopped=await manager.terminate(scope,result.id,result.nextCursor)
      assert.equal(stopped.status,'stopped')
      for(let i=0;i<20;i++){
        if(pids.every(pid=>{try{process.kill(pid,0);return false}catch(error){return error.code==='ESRCH'}}))break
        await new Promise(r=>setTimeout(r,25))
      }
      for(const pid of pids)assert.throws(()=>process.kill(pid,0),/ESRCH/,'MSIX descendant escaped the private Job')
    }finally{await manager.close()}
  }
})
