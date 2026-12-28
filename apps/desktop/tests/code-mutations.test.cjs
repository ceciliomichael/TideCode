const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const {mkdtemp,realpath,writeFile,readFile,mkdir,rename,rm,stat}=require('node:fs/promises')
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
  assert.throws(()=>applyTextEdits('    return x\n',[{oldText:'  return x',newText:'  return y'}],'file.py'),/does not match/)
  assert.throws(()=>applyTextEdits('const template = \x60\n\ttext\n\x60;',[{oldText:'  text',newText:'  other'}],'file.ts'),/does not match/)
})
test('guarded Patch and Write retain BOM, mixed endings, prevent stale replacements and exclusive creation',async t=>{
  const {root,file}=await fixture(t)
  const {prepareMutation}=await mutations
  const bom=Buffer.from([0xef,0xbb,0xbf])
  const original=Buffer.concat([bom,Buffer.from('\treturn value;  \r\nconst a = 1;\rconst b = 2;\n')])
  await writeFile(file,original)
  const patch=await prepareMutation(root,'patch','src/file.ts',{path:'src/file.ts',edits:[{oldText:'  return value;',newText:'  return result;'}]},signal,async()=>{})
  assert.deepEqual(await readFile(file),original)
  const outcome=await patch.apply(signal);assert.ok(outcome.changed)
  assert.deepEqual(await readFile(file),Buffer.concat([bom,Buffer.from('\treturn result;  \r\nconst a = 1;\rconst b = 2;\n')]))
  assert.equal(patch.preview.files[0].addedLines,1);assert.equal(patch.preview.files[0].removedLines,1)
  const stale=await prepareMutation(root,'patch','src/file.ts',{path:'src/file.ts',edits:[{oldText:'const a = 1;',newText:'const a = 9;'}]},signal,async()=>{})
  await writeFile(file,'external edit')
  await assert.rejects(stale.apply(signal),/changed/)
  assert.equal((await readFile(file,'utf8')),'external edit')
  await assert.rejects(prepareMutation(root,'write','src/file.ts',{path:'src/file.ts',content:'oops',revision:outcome.revision},signal,async()=>{}),/changed/)
  await writeFile(path.join(root,'.editorconfig'),'root = true\n[*.ts]\nend_of_line = crlf\n')
  const created=await prepareMutation(root,'write','src/new.ts',{path:'src/new.ts',content:'one\ntwo\n',revision:null},signal,async()=>{})
  await created.apply(signal);assert.equal(await readFile(path.join(root,'src','new.ts'),'utf8'),'one\r\ntwo\r\n')
  const race=await prepareMutation(root,'write','src/race.txt',{path:'src/race.txt',content:'new',revision:null},signal,async()=>{})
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
test('mode discovery, Manual review, deny, stale mode and optional second argument stop the guest before approval',async t=>{
  const {root,file}=await fixture(t);await writeFile(file,'before')
  const [{createWorkspaceRegistry},{executeCodeMode},{DeferredOperation}]=await Promise.all([registry,executor,approval])
  let approved=false,asked=0,applied=0
  const policy={mode:'Manual',recycle:async()=>{},ask:async()=>{asked++;return approved},apply:async(prepared,s)=>{applied++;return prepared.apply(s)}}
  const reg=createWorkspaceRegistry(async()=>root,async()=>{},policy)
  const code='return await tools.patch({path:"src/file.ts",edits:[{oldText:"before",newText:"after"}]})'
  assert.equal((await executeCodeMode(code,reg.dispatch,signal)).code,'MODE_DISCOVERY_REQUIRED')
  reg.runtime.delivered()
  const stopped=await executeCodeMode('await tools.patch({path:"src/file.ts",edits:[{oldText:"before",newText:"after"}]});return "should not run"',reg.dispatch,signal)
  assert.ok(stopped instanceof DeferredOperation);assert.equal(asked,0);assert.equal(applied,0)
  assert.equal((await stopped.complete(signal)).result.status,'denied')
  assert.equal(await readFile(file,'utf8'),'before')
  approved=true
  const next=await executeCodeMode(code,reg.dispatch,signal);await next.complete(signal)
  assert.equal(applied,1);assert.equal(await readFile(file,'utf8'),'after')
  const auto=createWorkspaceRegistry(async()=>root,async()=>{},{...policy,mode:'Approve for me'})
  auto.runtime.delivered()
  assert.equal((await auto.dispatch('list',{},signal)).approvalMode,'Approve for me')
  const request=await executeCodeMode('return await tools.patch({path:"src/file.ts",edits:[{oldText:"after",newText:"later"}]},{requireApproval:true})',auto.dispatch,signal)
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
 agents.forEach(agent=>agent.runtime.delivered())
 const pending=await Promise.all(agents.map((agent,index)=>executeCodeMode('return await tools.patch({path:"src/file.ts",edits:[{oldText:"original",newText:'+JSON.stringify('agent '+index)+'}]})',agent.dispatch,signal)))
 const outcomes=await Promise.all(pending.map(operation=>operation.complete(signal)))
 const statuses=outcomes.map(outcome=>outcome.result.status)
 assert.deepEqual(statuses.slice().sort(),['applied','error'])
 const winner=statuses.indexOf('applied'),loser=1-winner
 assert.equal(await readFile(file,'utf8'),'agent '+winner)
 assert.equal(receipts[winner][0].kind,'mutation')
 assert.deepEqual(receipts[loser].map(receipt=>receipt.kind),['error'])
})
