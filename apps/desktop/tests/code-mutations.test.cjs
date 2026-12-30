const {wrap,addSection,updateSection,addPatch,updatePatch,patchCall}=require('./patch-fixtures.cjs')
const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,realpath,writeFile,readFile,mkdir,rename,rm,stat,symlink,lstat}=require('node:fs/promises')
const path=require('node:path')
const {tmpdir}=require('node:os')
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}
}})
const patches=import('../electron/ai/codeMode/patch.ts')
const mutations=import('../electron/ai/codeMode/mutations.ts')
const registry=import('../electron/ai/codeMode/registry.ts')
const executor=import('../electron/ai/codeMode/executor.ts')
const approval=import('../electron/ai/codeMode/approval.ts')
const {signal}=new AbortController()
async function fixture(t){
  const parent=await realpath(tmpdir()),root=await mkdtemp(path.join(parent,'tidecode-mutations-'))
  t.after(async()=>{assert.equal(path.dirname(await realpath(root)),parent);assert.ok(path.basename(root).startsWith('tidecode-mutations-'));await rm(root,{recursive:true,force:true})})
  await mkdir(path.join(root,'src'))
  return {root,file:path.join(root,'src','file.ts')}
}
test('Patch normalizes CRLF/LF/CR, tabs/spaces and trailing whitespace without rewriting unrelated bytes',async()=>{
  const {applyTextEdits}=await patches
  const original='function greet(user) {\r\n    if (user) {\r        return "Hi";\r\n    }\n}\r\n'
  const actual=applyTextEdits(original,[{oldText:'if (user) {\n  return "Hi";\n}',newText:'if (user) {\n  console.log(user);\n  return "Hello";\n}'}],'file.ts')
  assert.match(actual,/    if \(user\) \{\r        console\.log\(user\);\r\n        return "Hello";/)
  assert.ok(actual.startsWith('function greet(user) {\r\n'));assert.ok(actual.endsWith('}\r\n'))
  assert.equal(applyTextEdits('\treturn value;  \r\n',[{oldText:'  return value;',newText:'  return result;'}],'file.ts'),'\treturn result;  \r\n')
  assert.equal(applyTextEdits('a\r\nb\rc\n',[{oldText:'a\nb',newText:'A\nB'}],'file.ts'),'A\r\nB\rc\n')
  assert.equal(applyTextEdits('value=1\r\nother=2\r',[{oldText:'value=1',newText:'value=3'},{oldText:'other=2',newText:'other=4'}],'file.ts'),'value=3\r\nother=4\r')
})
test('Patch rejects ambiguity, overlap, significant string whitespace, and unsafe indentation',async()=>{
  const {applyTextEdits}=await patches
  assert.throws(()=>applyTextEdits('x\nx\n',[{oldText:'x',newText:'y'}],'file.ts'),/ambiguous/)
  assert.throws(()=>applyTextEdits('abc',[{oldText:'ab',newText:'x'},{oldText:'bc',newText:'y'}],'file.ts'),/overlap/)
  assert.throws(()=>applyTextEdits('    return "hello world";\n',[{oldText:'  return "helloworld";',newText:'  return "goodbye";'}],'file.ts'),/does not match/)
  assert.equal(applyTextEdits('    return x\n',[{oldText:'  return x',newText:'  return y'}],'file.py'),'    return y\n')
  assert.throws(()=>applyTextEdits('const template = \x60\n\ttext\n\x60;',[{oldText:'  text',newText:'  other'}],'file.ts'),/does not match/)
})
test('guarded Patch and Write retain BOM, mixed endings, prevent stale replacements and exclusive creation',async t=>{
  const {root,file}=await fixture(t)
  const {prepareMutation}=await mutations
  const bom=Buffer.from([0xef,0xbb,0xbf])
  const original=Buffer.concat([bom,Buffer.from('\treturn value;  \r\nconst a = 1;\rconst b = 2;\n')])
  await writeFile(file,original)
  const patch=await prepareMutation(root,'edit','src/file.ts',{path:'src/file.ts',edits:[{oldText:'  return value;',newText:'  return result;'}]},signal,async()=>{})
  assert.deepEqual(await readFile(file),original)
  const outcome=await patch.apply(signal);assert.ok(outcome.changed)
  assert.deepEqual(await readFile(file),Buffer.concat([bom,Buffer.from('\treturn result;  \r\nconst a = 1;\rconst b = 2;\n')]))
  assert.equal(patch.preview.files[0].addedLines,1);assert.equal(patch.preview.files[0].removedLines,1)
  const stale=await prepareMutation(root,'edit','src/file.ts',{path:'src/file.ts',edits:[{oldText:'const a = 1;',newText:'const a = 9;'}]},signal,async()=>{})
  await writeFile(file,'external edit')
  await assert.rejects(stale.apply(signal),/changed/)
  assert.equal((await readFile(file,'utf8')),'external edit')
  await assert.rejects(prepareMutation(root,'write','src/file.ts',{path:'src/file.ts',content:'oops',revision:outcome.revision},signal,async()=>{}),/changed/)
  await assert.rejects(prepareMutation(root,'write','src/file.ts',{path:'src/file.ts',content:'oops'},signal,async()=>{}),/already exists/)
  await assert.rejects(prepareMutation(root,'write','src/file.ts',{path:'src/file.ts',content:'oops',revision:null},signal,async()=>{}),/already exists/)
  await assert.rejects(prepareMutation(root,'write','src/bad.txt',{path:'src/bad.txt',content:'oops',revision:false},signal,async()=>{}),/revision/)

  await writeFile(path.join(root,'.editorconfig'),'root = true\n[*.ts]\nend_of_line = crlf\n')
  const created=await prepareMutation(root,'write','src/new.ts',{path:'src/new.ts',content:'one\ntwo\n'},signal,async()=>{})
  await created.apply(signal);assert.equal(await readFile(path.join(root,'src','new.ts'),'utf8'),'one\r\ntwo\r\n')
  const race=await prepareMutation(root,'write','src/race.txt',{path:'src/race.txt',content:'new'},signal,async()=>{})
  await writeFile(path.join(root,'src','race.txt'),'external')
  await assert.rejects(race.apply(signal),/already exists|changed/)
  assert.equal(await readFile(path.join(root,'src','race.txt'),'utf8'),'external')
})
test('recursive Delete snapshots exact files, refuses stale target and recycles only after approval',async t=>{
  const {root,file}=await fixture(t)
  const {prepareMutation}=await mutations
  await writeFile(file,'before\n')
  const recycle=target=>rename(target,path.join(root,'recycled'))
  await assert.rejects(prepareMutation(root,'delete','src',{path:'src'},signal,recycle),/recursive/)
  const stale=await prepareMutation(root,'delete','src',{path:'src',recursive:true},signal,recycle)
  await writeFile(file,'after\n')
  await assert.rejects(stale.apply(signal),/changed/)
  assert.equal(await readFile(file,'utf8'),'after\n')
  const prepared=await prepareMutation(root,'delete','src',{path:'src',recursive:true},signal,recycle)
  assert.equal(prepared.preview.files.length,1);assert.equal(prepared.preview.diffs[0].oldContent,'after\n')
  await prepared.apply(signal);assert.equal(await readFile(path.join(root,'recycled','file.ts'),'utf8'),'after\n')
})
test('Manual review and optional confirmation work on the first operation without discovery',async t=>{
  const {root,file}=await fixture(t);await writeFile(file,'before')
  const [{createWorkspaceRegistry},{executeCodeMode},{DeferredOperation}]=await Promise.all([registry,executor,approval])
  let approved=false,asked=0,applied=0
  const policy={mode:'Manual',recycle:async()=>{},ask:async()=>{asked++;return approved},apply:async(prepared,s)=>{applied++;return prepared.apply(s)}}
  const reg=createWorkspaceRegistry(async()=>root,async()=>{},policy)
  const code='return await '+patchCall(updatePatch('src/file.ts','before','after'))
  const stopped=await executeCodeMode('await '+patchCall(updatePatch('src/file.ts','before','after'))+';return "should not run"',reg.dispatch,signal)
  assert.ok(stopped instanceof DeferredOperation);assert.equal(asked,0);assert.equal(applied,0)
  assert.equal((await stopped.complete(signal)).result.status,'denied')
  assert.equal(await readFile(file,'utf8'),'before')
  approved=true
  const next=await executeCodeMode(code,reg.dispatch,signal);await next.complete(signal)
  assert.equal(applied,1);assert.equal(await readFile(file,'utf8'),'after')
  const auto=createWorkspaceRegistry(async()=>root,async()=>{},{...policy,mode:'Approve for me'})
  assert.equal((await auto.dispatch('discover',{},signal)).approvalMode,undefined)
  assert.equal((await auto.dispatch('discover',{query:'edit',limit:1},signal)).tools[0].approvalMode,undefined)
  const request=await executeCodeMode('return await '+patchCall(updatePatch('src/file.ts','after','later'),true),auto.dispatch,signal)
  assert.ok(request instanceof DeferredOperation)
  assert.equal(await readFile(file,'utf8'),'after')
  const controller=new AbortController();controller.abort()
  await assert.rejects(request.complete(controller.signal))
  assert.equal(await readFile(file,'utf8'),'after')
})


test('two separate agents editing the same captured revision produce one success and one tool failure',async t=>{
 const {root,file}=await fixture(t);await writeFile(file,'original')
 const [{createWorkspaceRegistry},{executeCodeMode},{appliedReceipt}]=await Promise.all([registry,executor,mutations])
 const receipts=[[],[]]
 const make=(index)=>createWorkspaceRegistry(async()=>root,async value=>{receipts[index].push(value)},{
   mode:'Manual',recycle:async()=>{},ask:async()=>true,
   apply:async(prepared,s)=>{const outcome=await prepared.apply(s);if(outcome.changed)receipts[index].push(appliedReceipt(prepared.preview));return {status:outcome.changed?'applied':'unchanged'}}
 })
 const agents=[make(0),make(1)]
 const pending=await Promise.all(agents.map((agent,index)=>executeCodeMode('return await '+patchCall(updatePatch('src/file.ts','original','agent '+index)),agent.dispatch,signal)))
 const outcomes=await Promise.all(pending.map(operation=>operation.complete(signal)))
 const statuses=outcomes.map(outcome=>outcome.result.status)
 assert.deepEqual(statuses.slice().sort(),['applied','error'])
 const winner=statuses.indexOf('applied'),loser=1-winner
 assert.equal(await readFile(file,'utf8'),'agent '+winner)
 assert.equal(receipts[winner][0].kind,'mutation')
 assert.deepEqual(receipts[loser].map(receipt=>receipt.kind),['error'])
})

test('each described tool example executes and preserves formatted files beyond the old code-size limit',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  await writeFile(path.join(root,'src','index.ts'),'export const theme = "dark";\n')
  await writeFile(path.join(root,'src','example.ts'),'const value = 1\n')
  await writeFile(path.join(root,'obsolete.txt'),'obsolete')
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:target=>rename(target,path.join(root,'recycled.txt')),ask:async()=>{throw Error('Unexpected approval')},
    apply:async(prepared,s)=>{const result=await prepared.apply(s);return {status:result.changed?'applied':'unchanged',revision:result.revision}}
  })
  for(const name of ['read','list','search','create_file','edit_file','delete']){
    const contract=await reg.dispatch('describe',{name},signal)
    const result=await (await import('../electron/ai/codeMode/executor.ts')).executePythonCodeMode(contract.example.code,reg.dispatch,signal)
    assert.notEqual(result.status,'error',JSON.stringify(result))
  }
  assert.equal(await readFile(path.join(root,'src','example.ts'),'utf8'),'const value = 2\n')
  assert.equal(await readFile(path.join(root,'notes.md'),'utf8'),'# Notes\n\n- First item\n')
  assert.equal(await readFile(path.join(root,'recycled.txt'),'utf8'),'obsolete')
  const text='<!doctype html>\n<html>\n  <body>\n'+('    <p class="example">Hello &amp; World! \x60quoted\x60 🌊</p>\n').repeat(1024)+'  </body>\n</html>\n'
  assert.ok(Buffer.byteLength(text)>32768)
  const written=await executeCodeMode('return await '+patchCall(addPatch('index.html',text)),reg.dispatch,signal)
  assert.equal(written.status,'applied',JSON.stringify(written))
  assert.equal(await readFile(path.join(root,'index.html'),'utf8'),text)
  const script='const message = \x60Hello ${name}\x60;\nconsole.log("message:", message);\n'
  const js=await executeCodeMode('return await '+patchCall(addPatch('script.js',script)),reg.dispatch,signal)
  assert.equal(js.status,'applied');assert.equal(await readFile(path.join(root,'script.js'),'utf8'),script)
  const patch=await executeCodeMode('return await '+patchCall(updatePatch('script.js',script,script.replace('Hello','Hi'))),reg.dispatch,signal)
  assert.equal(patch.status,'applied')
  assert.equal(await readFile(path.join(root,'script.js'),'utf8'),script.replace('Hello','Hi'))
})


test('Create and Edit contracts protect existing files; obsolete functions are unavailable',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  let applied=0
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{throw Error('Unexpected delete')},ask:async()=>{throw Error('Unexpected approval')},
    apply:async(prepared,s)=>{applied++;const outcome=await prepared.apply(s);return {status:outcome.changed?'applied':'unchanged'}}
  })
  assert.equal((await reg.dispatch('read',{path:'notes.md',lineCount:1},signal)).code,'NOT_FOUND')
  assert.equal((await reg.dispatch('read',{path:'src/missing.txt',lineCount:1},signal)).code,'NOT_FOUND')
  assert.notEqual((await reg.dispatch('read',{path:'missing/child.txt',lineCount:1},signal)).code,'NOT_FOUND')
  assert.notEqual((await reg.dispatch('read',{path:'src',lineCount:1},signal)).code,'NOT_FOUND')
  assert.notEqual((await reg.dispatch('read',{path:'../outside.txt',lineCount:1},signal)).code,'NOT_FOUND')
  const contract=await reg.dispatch('describe',{name:'create_file'},signal)
  assert.match(contract.description,/Check planned names by listing each existing parent directory once/)
  const listing=await reg.dispatch('list',{path:'.'},signal)
  assert.equal(listing.nextCursor,null)
  assert.ok(!listing.entries.some(entry=>entry.name==='notes.md'))
  assert.doesNotMatch(contract.example.code,/tools.dir|revision:null/)
  const created=await executeCodeMode('return await '+patchCall(addPatch('notes.md','Original\n')),reg.dispatch,signal)
  assert.equal(created.status,'applied')
  const original=await readFile(path.join(root,'notes.md'),'utf8')
  const duplicate=await executeCodeMode('return await '+patchCall(addPatch('notes.md','Do not replace')),reg.dispatch,signal)
  assert.equal(duplicate.status,'error')
  assert.equal(applied,1)
  assert.equal(await readFile(path.join(root,'notes.md'),'utf8'),original)
  const list=await reg.dispatch('discover',{},signal)
  assert.ok(list.tools.some(t=>t.name==='create_file'))
  assert.ok(!list.tools.some(t=>['write','edit'].includes(t.name)))
  assert.equal((await reg.dispatch('discover',{query:'patch file'},signal )).tools[0].name,'edit_file')
  assert.equal((await reg.dispatch('describe',{name:'edit'},signal)).status,'error')
  assert.deepEqual(await executeCodeMode('return {edit:typeof tools.edit_file,patch:typeof tools.patch}',reg.dispatch,signal),{edit:'function',patch:'undefined'})
})


test('one parent listing supports several independent creations and one grouped readback',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const calls=[]
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{throw Error('Unexpected delete')},ask:async()=>{throw Error('Unexpected approval')},
    apply:async(prepared,s)=>{const outcome=await prepared.apply(s);return {status:outcome.changed?'applied':'unchanged'}}
  })
  const dispatch=async(name,args,...rest)=>{calls.push([name,args.path]);return reg.dispatch(name,args,...rest)}
  const files={'index.html':'<h1>Hello</h1>\n','style.css':'body { margin: 0; }\n','script.js':'const ready = true;\n'}
  const listing=await executeCodeMode('return await tools.list({path:"."})',dispatch,signal)
  assert.equal(listing.kind,'directory')
  assert.equal(listing.nextCursor,null)
  assert.ok(Object.keys(files).every(name=>!listing.entries.some(entry=>entry.name.toLowerCase()===name)))
  const written=await executeCodeMode('return await '+patchCall(wrap(...Object.entries(files).map(([path,content])=>addSection(path,content)))),dispatch,signal)
  assert.deepEqual(written.map(r=>r.status),['applied','applied','applied'])
  const verified=await executeCodeMode('return await Promise.all('+JSON.stringify(Object.keys(files))+'.map(path=>tools.read({path,lineCount:5})))',dispatch,signal)
  assert.deepEqual(verified.map(r=>r.text),Object.values(files))
  assert.deepEqual(calls.slice(0,2),[['list','.'],['create_file','index.html']])
  assert.equal(calls.filter(([name,path])=>name==='list'&&path==='.').length,1)
})


test('code-only exec refuses nested objects and accepts large JavaScript without the old byte cap',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const reg=createWorkspaceRegistry(async()=>root,undefined,{mode:'Full access',recycle:async()=>assert.fail(),ask:async()=>assert.fail(),apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied'}}})
  const literal='<!DOCTYPE html>\n  <p>"Hello" \x60quoted\x60</p>\n'
  const code='return await '+patchCall(addPatch('index.html',literal))
  assert.equal((await executeCodeMode(JSON.stringify({code}),reg.dispatch,signal)).status,'error')
  assert.equal((await executeCodeMode(code,reg.dispatch,signal)).status,'applied')
  assert.equal(await readFile(path.join(root,'index.html'),'utf8'),literal)
  const large='  <p>line</p>\n'.repeat(3000)
  const largeCode='return await '+patchCall(addPatch('large.html',large))
  assert.ok(Buffer.byteLength(largeCode)>32768)
  assert.equal((await executeCodeMode(largeCode,reg.dispatch,signal)).status,'applied')
  assert.equal(await readFile(path.join(root,'large.html'),'utf8'),large)
})

test('Full access can create three files immediately without discovery or optional confirmation prompts',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{},ask:async()=>{throw Error('Unexpected approval')},
    apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied'}}
  })
  for(const name of ['index.html','style.css','script.js']){
    const result=await executeCodeMode('return await '+patchCall(addPatch(name,'content '+name),true),reg.dispatch,signal)
    assert.equal(result.status,'applied')
    assert.equal(await readFile(path.join(root,name),'utf8'),'content '+name)
  }
})

test('one exec accepts a bounded parallel batch of independent writes in FIFO order and preserves exact bytes',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const applied=[]
  let running=0
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{},ask:async()=>{throw Error('Unexpected review')},
    apply:async(prepared,s)=>{
      assert.equal(++running,1,'No overlapping publication')
      try {
        await prepared.apply(s);applied.push(prepared.preview.path)
        return {status:'applied',path:prepared.preview.path}
      }finally{running--}
    }
  })
  const names=Array.from({length:8},(_,i)=>'file-'+i+'.txt')
  const result=await executeCodeMode('return await Promise.all(['+names.map(name=>patchCall(addPatch(name,'hello '+name))).join(',')+'])',reg.dispatch,signal)
  assert.deepEqual(result,names.map(name=>({status:'applied',path:name})))
  assert.deepEqual(applied,names)
  for(const name of names)assert.equal(await readFile(path.join(root,name),'utf8'),'hello '+name)
})

test('parallel overlapping writes and folder operations report conflicts, but subsequent sequential edits work',async t=>{
  const {root,file}=await fixture(t)
  await writeFile(file,'first=1\nsecond=2\n')
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{throw Error('Folder delete must not execute')},ask:async()=>{throw Error('Unexpected review')},
    apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied',path:prepared.preview.path}}
  })
  // OldText spans are disjoint so a naive serial queue could apply both.
  const result=await executeCodeMode('return await Promise.all(['+patchCall(updatePatch('src/file.ts','first=1','first=9'))+','+patchCall(updatePatch('./src/file.ts','second=2','second=8'))+',tools.delete({path:"src",recursive:true}),'+patchCall(addPatch('other.txt','independent'))+'])',reg.dispatch,signal)
  assert.equal(result[0].status,'applied')
  assert.equal(result[1].code,'MUTATION_CONFLICT')
  assert.equal(result[2].code,'MUTATION_CONFLICT')
  assert.equal(result[3].status,'applied')
  assert.equal(await readFile(file,'utf8'),'first=9\nsecond=2\n')
  const next=await executeCodeMode('return await '+patchCall(updatePatch('src/file.ts','second=2','second=8')),reg.dispatch,signal)
  assert.equal(next.status,'applied')
  assert.equal(await readFile(file,'utf8'),'first=9\nsecond=8\n')
})

test('Stop drains the queued mutation tasks without applying later writes',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const controller=new AbortController(),applied=[]
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{},ask:async()=>{throw Error('Unexpected review')},
    apply:async(prepared,s)=>{
      await prepared.apply(s);applied.push(prepared.preview.path)
      controller.abort()
      return {status:'applied'}
    }
  })
  await assert.rejects(executeCodeMode('return await Promise.all(['+['a.txt','b.txt','c.txt'].map(name=>patchCall(addPatch(name,'safe'))).join(',')+'])',reg.dispatch,controller.signal))
  assert.deepEqual(applied,['a.txt'])
  assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'safe')
  for(const name of ['b.txt','c.txt'])await assert.rejects(stat(path.join(root,name)),{code:'ENOENT'})
})

test('parallel Manual writes stop for the first exact approval; later writes never bypass it',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode},{DeferredOperation}]=await Promise.all([registry,executor,approval])
  let asked=0
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Manual',recycle:async()=>{},ask:async()=>{asked++;return true},
    apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied'}}
  })
  const result=await executeCodeMode('return await Promise.all(['+['a.txt','b.txt','c.txt'].map(name=>patchCall(addPatch(name,'safe'))).join(',')+'])',reg.dispatch,signal)
  assert.ok(result instanceof DeferredOperation)
  assert.equal(asked,0)
  for(const name of ['a.txt','b.txt','c.txt'])await assert.rejects(stat(path.join(root,name)),{code:'ENOENT'})
  assert.equal((await result.complete(signal)).result.status,'applied')
  assert.equal(asked,1)
  assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'safe')
  for(const name of ['b.txt','c.txt'])await assert.rejects(stat(path.join(root,name)),{code:'ENOENT'})
})

test('@workspace resolves all mutations within the same project guard',async t=>{
  const {root,file}=await fixture(t)
  const {createWorkspaceRegistry}=await registry
  const {executeCodeMode}=await executor
  const {dispatch}=createWorkspaceRegistry(async()=>root,async()=>{},{
    mode:'Full access',recycle:target=>rename(target,path.join(root,'recycled')),ask:async()=>assert.fail('Unexpected approval'),apply:(prepared,s)=>prepared.apply(s)
  })
  const run=code=>executeCodeMode(code,dispatch,signal)
  await run('return await '+patchCall(addPatch('@workspace/src/file.ts','before')))
  assert.equal(await readFile(file,'utf8'),'before')
  await run('return await '+patchCall(updatePatch('@workspace/src/file.ts','before','after')))
  assert.equal(await readFile(file,'utf8'),'after')
  assert.equal((await run('return await '+patchCall(addPatch('@workspace/../outside','unsafe')))).status,'error')
  assert.equal((await run('return await tools.delete({path:"@workspace",recursive:true})')).status,'error')
  await run('return await tools.delete({path:"@workspace/src/file.ts"})')
  assert.equal(await readFile(path.join(root,'recycled'),'utf8'),'after')
})

test('all approval modes accept explicit external paths, retain guarded edits, and report absolute targets',async t=>{
 const {root}=await fixture(t)
 const workspace=path.join(root,'src'),outside=path.join(root,'outside')
 await mkdir(outside)
 const filename=path.join(outside,'example.txt')
 const {createWorkspaceRegistry}=await registry
 const {DeferredOperation}=await approval
 const {appliedReceipt}=await mutations
 const calls=[],receipts=[]
 let allow=false
 const policy={mode:'Full access',recycle:target=>rename(target,path.join(outside,'recycled.txt')),ask:async preview=>{calls.push(preview);return allow},apply:async(prepared,s)=>{
   const result=await prepared.apply(s);receipts.push(appliedReceipt(prepared.preview));return {status:'applied',path:prepared.preview.path,revision:result.revision}
 }}
 const dispatch=(mode,project=workspace)=>createWorkspaceRegistry(async()=>project,async value=>receipts.push(value),{...policy,mode}).dispatch
 const full=dispatch('Full access')
 const write=await full('create_file',addPatch(filename,'external text\n'),signal,{requireApproval:true})
 assert.equal(write.status,'applied');assert.equal(write.path,filename);assert.equal(calls.length,0)
 assert.equal((await full('list',{path:outside},signal)).path,outside)
 const read=await full('read',{path:filename},signal);assert.equal(read.path,filename);assert.match(read.text,/external text/)
 const found=await full('search',{path:outside,query:'external text'},signal);assert.equal(found.matches[0].path,filename)
 const names=await full('search',{path:outside,query:'example.txt',mode:'files'},signal);assert.equal(names.matches[0].path,filename)
 assert.equal((await full('create_file',addPatch(filename,'overwrite'),signal)).status,'error')
 const manual=dispatch('Manual'),auto=dispatch('Approve for me')
 const denied=await manual('edit_file',updatePatch(filename,'external text','manual text'),signal)
 assert.ok(denied instanceof DeferredOperation)
 assert.equal((await denied.complete(signal)).result.status,'denied')
 assert.equal(calls.at(-1).path,filename);assert.equal(await readFile(filename,'utf8'),'external text\n')
 allow=true
 const requested=await auto('edit_file',updatePatch(filename,'external text','approved text'),signal,{requireApproval:true})
 assert.ok(requested instanceof DeferredOperation);assert.equal((await requested.complete(signal)).result.status,'applied')
 const routine=await auto('edit_file',updatePatch(filename,'approved text','routine text'),signal)
 assert.equal(routine.status,'applied');assert.equal(calls.length,2)
 assert.equal((await full('delete',{path:filename},signal)).status,'applied')
 assert.equal(await readFile(path.join(outside,'recycled.txt'),'utf8'),'routine text\n')
 assert.equal((await full('read',{path:filename},signal)).code,'NOT_FOUND')
 assert.equal((await full('delete',{path:root,recursive:true},signal)).status,'error')
 const unbound=dispatch('Full access',null)
 assert.equal((await unbound('read',{path:path.join(outside,'recycled.txt')},signal)).kind,'file')
 assert.equal((await unbound('read',{path:'.'},signal)).status,'error')
 assert.equal((await full('read',{path:path.join(require('node:os').homedir(),'.tidecode','v2','chats.sqlite')},signal)).status,'error')
 assert.equal((await full('read',{path:path.join(require('node:os').homedir(),'.tidecode')},signal)).status,'error')
})

test('all text types support exact edits and safe boundary matching with no Read prerequisite',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const reg=createWorkspaceRegistry(async()=>root,undefined,{mode:'Full access',recycle:async()=>assert.fail(),ask:async()=>assert.fail(),apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied'}}})
  for(const name of ['hello.html','file.yaml','file.md','file.py','extensionless','file.custom']){
    const source='    <h1>old</h1>  \r\n    unchanged\n'
    await writeFile(path.join(root,name),source)
    const result=await executeCodeMode('return await '+patchCall(updatePatch(name,'<h1>old</h1>','<h1>new</h1>')),reg.dispatch,signal)
    assert.equal(result.status,'applied',JSON.stringify(result))
    assert.equal(await readFile(path.join(root,name),'utf8'),source.replace('old','new'))
  }
  await writeFile(path.join(root,'multiline.unknown'),'    first  \r\n        second\n')
  assert.equal((await reg.dispatch('edit_file',{path:'multiline.unknown',oldText:'first\n  second',newText:'FIRST\n  SECOND'},signal)).status,'applied')
  assert.equal(await readFile(path.join(root,'multiline.unknown'),'utf8'),'    FIRST  \r\n        SECOND\n')
  await writeFile(path.join(root,'duplicate.txt'),'  x\n  x\n')
  assert.equal((await reg.dispatch('edit_file',{path:'duplicate.txt',oldText:'x',newText:'y'},signal)).status,'error')
  assert.equal(await readFile(path.join(root,'duplicate.txt'),'utf8'),'  x\n  x\n')
})


test('Create_file creates nested parents only after approval, without clobbering folders, files or links',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode},{DeferredOperation},{prepareMutation}]=await Promise.all([registry,executor,approval,mutations])
  const absent=relative=>assert.rejects(lstat(path.join(root,relative)),{code:'ENOENT'})
  let allow=false,shown
  const applied=[]
  const policy={mode:'Manual',recycle:async()=>{},ask:async preview=>{shown=preview;return allow},apply:async(prepared,s)=>{const result=await prepared.apply(s);applied.push(result);return result}}
  const reg=createWorkspaceRegistry(async()=>root,async()=>{},policy)
  const code='return await tools.create_file({path:"src/new/deeper/page.ts",content:"one\\ntwo\\n"})'
  const denied=await executeCodeMode(code,reg.dispatch,signal)
  assert.ok(denied instanceof DeferredOperation);await absent('src/new')
  assert.equal((await denied.complete(signal)).result.status,'denied');await absent('src/new')
  assert.match(shown.summary,/missing parent directories/)
  allow=true
  const approved=await executeCodeMode(code,reg.dispatch,signal)
  await absent('src/new')
  assert.equal((await approved.complete(signal)).result.status,'applied')
  assert.equal(await readFile(path.join(root,'src/new/deeper/page.ts'),'utf8'),'one\ntwo\n')
  assert.deepEqual(applied[0].createdParents.map(d=>d.path),['src/new','src/new/deeper'])
  const stale=await prepareMutation(root,'write','racer/deeper/file.txt',{path:'racer/deeper/file.txt',content:'new'},signal,async()=>{})
  await mkdir(path.join(root,'racer'));await writeFile(path.join(root,'racer/keep.txt'),'keep')
  await assert.rejects(stale.apply(signal),/parent changed/)
  await absent('racer/deeper');assert.equal(await readFile(path.join(root,'racer/keep.txt'),'utf8'),'keep')
  await writeFile(path.join(root,'collision'),'file')
  await assert.rejects(prepareMutation(root,'write','collision/f.txt',{path:'collision/f.txt',content:'no'},signal,async()=>{}),/not a directory/)
  await symlink(path.join(root,'src'),path.join(root,'junction'),process.platform==='win32'?'junction':'dir')
  await assert.rejects(prepareMutation(root,'write','junction/no/file.txt',{path:'junction/no/file.txt',content:'no'},signal,async()=>{}),/Links/)
  await absent('src/no')
  const cancelled=await prepareMutation(root,'write','cancelled/nested/file.txt',{path:'cancelled/nested/file.txt',content:'no'},signal,async()=>{})
  const controller=new AbortController();controller.abort()
  await assert.rejects(cancelled.apply(controller.signal),{name:'AbortError'});await absent('cancelled')
  const brokenPath='failed-publication/nested/'+ 'x'.repeat(260)+'.txt'
  const broken=await prepareMutation(root,'write',brokenPath,{path:brokenPath,content:'cannot publish'},signal,async()=>{})
  await assert.rejects(broken.apply(signal))
  await absent('failed-publication')
})

test('Concurrent same-parent siblings create each parent only once and preserve both files',async t=>{
  const {root}=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([registry,executor])
  const applied=[]
  const reg=createWorkspaceRegistry(async()=>root,async()=>{},{mode:'Full access',recycle:async()=>{},ask:async()=>{throw Error('unexpected approval')},apply:async(p,s)=>{const result=await p.apply(s);applied.push(result);return result}})
  const result=await executeCodeMode('return await Promise.all([tools.create_file({path:"same/new/a.txt",content:"A"}),tools.create_file({path:"same/new/b.txt",content:"B"})])',reg.dispatch,signal)
  assert.match(JSON.stringify(result),/"applied"/)
  assert.equal(applied.length,2)
  assert.deepEqual(applied.flatMap(r=>(r.createdParents??[]).map(p=>p.path)),['same','same/new'])
  assert.equal(await readFile(path.join(root,'same/new/a.txt'),'utf8'),'A')
  assert.equal(await readFile(path.join(root,'same/new/b.txt'),'utf8'),'B')
})
