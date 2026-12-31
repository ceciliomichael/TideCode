import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, realpath, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}
}})
const {codeModeLanguage}=await import('../src/shared/codeModeLanguage.ts')
const {codeModeToolCall}=await import('../src/shared/pythonToolExamples.ts')
const {codeModePrompt,execInputSchema}=await import('../src/shared/codeModePrompt.ts')
const {approvalOn,readApprovalOption,storedApprovalOption,legacyJavascriptApprovalOn}=await import('../src/shared/codeModeApproval.ts')
const {executeConfiguredCodeMode}=await import('../electron/ai/codeMode/executor.ts')
const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
const {runCodeMode}=await import('../electron/ai/codeMode/loop.ts')
const {listPreflight,initialPreflightMessages,nextPreflightCheckpoint,parsePreflightCheckpoint}=await import('../electron/ai/codeMode/preflight.ts')
const {WorkspaceInstructionCache}=await import('../electron/ai/codeMode/workspaceInstructions.ts')
const {formatToolResultMarkdown}=await import('../electron/ai/codeMode/resultMarkdown.ts')
const {workspaceContracts,terminalContracts,skillContracts}=await import('../src/shared/builtinFunctions.ts')
const {DeferredOperation}=await import('../electron/ai/codeMode/approval.ts')
const {McpManager}=await import('../electron/mcp/manager.ts')
const {ChatStore}=await import('../electron/chat/chatStore.ts')
const javascript=codeModeLanguage==='javascript'
const current=javascript?/^return await tools\./:/^return tools\./
const signal=()=>new AbortController().signal
const call=(name,args={})=>codeModeToolCall(name,args)

test('one configured language governs prompt, exact examples, preflight, and real provider loop',async t=>{
  const root=await mkdtemp(path.join(await realpath(tmpdir()),'tidecode-language-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const receipts=[]
  const policy={mode:'Full access',ask:async()=>assert.fail(),recycle:async()=>assert.fail(),apply:async(prepared,s)=>{const result=await prepared.apply(s);return {status:result.changed?'applied':'unchanged',revision:result.revision}}}
  const hidden=createWorkspaceRegistry(async()=>root,undefined,policy)
  const {dispatch}=createWorkspaceRegistry(async()=>root,async r=>receipts.push(r),policy)
  assert.match(codeModePrompt,javascript?/plain JavaScript[\s\S]*TypeScript signatures/:/restricted Python/)
  assert.match(execInputSchema.properties.code.description,javascript?/Plain JavaScript/:/Python-style/)
  assert.doesNotMatch(codeModePrompt,javascript?/exec runs restricted Python/:/exec runs isolated plain JavaScript/)
  for(const contract of [...workspaceContracts,...terminalContracts,...skillContracts]){
    assert.match(contract.example.code,current)
    assert.equal((await executeConfiguredCodeMode(contract.example.code,async(name,args)=>({name,args}),signal())).name,contract.name)
  }
  await writeFile(path.join(root,'AGENTS.md'),'Use semantic markup.\n')
  const descriptions=await listPreflight(hidden.dispatch,false,signal())
  const cache=new WorkspaceInstructionCache()
  const instructions=await cache.read('fixture',root,signal())
  assert.equal(instructions.length,1)
  for(const item of [...descriptions,...instructions])assert.match(item.input.code,current)
  const checkpoint=nextPreflightCheckpoint(undefined,0,descriptions,instructions)
  assert.equal(checkpoint.language,codeModeLanguage)
  assert.equal(nextPreflightCheckpoint(parsePreflightCheckpoint(JSON.stringify(checkpoint)),1,descriptions,instructions),undefined)
  const changed=nextPreflightCheckpoint({...checkpoint,language:javascript?'python':'javascript'},2,descriptions,instructions)
  assert.match(JSON.stringify(changed.messages),/Code Mode now uses/)
  assert.match(JSON.stringify(changed.messages),new RegExp(codeModeLanguage))
  assert.equal(changed.messages[1].role,'assistant')
  const preflight=initialPreflightMessages(descriptions,instructions)
  const literal='<h1>Hello</h1>\n<p>Welcome ${visitor}!</p>\nC:\\test\\notes\n'
  const inputs=[call('describe',{name:['read','create_file']}),call('create_file',{path:'index.html',content:literal}),call('read',{path:'index.html'})]
  let stepIndex=0,saved
  await runCodeMode({id:'language-fixture',profileId:'fixture',model:'fixture',messages:[{role:'user',content:'Create a page.'}],codeModePreflight:preflight},32000,true,signal(),()=>{},dispatch,
    async(request,s,emit,step)=>{
      assert.match(request.system,javascript?/plain JavaScript/:/restricted Python/)
      if(stepIndex===1){
        const result=step.messages.find(m=>m.role==='tool'&&m.content.some(c=>c.toolCallId==='fixture-1')).content[0]
        const value=result.output.value
        if(javascript){
          assert.match(value,/\`\`\`ts\n[\s\S]*tools\.read\(args: [\s\S]*Promise<unknown>/)
          assert.match(value,/\`\`\`js\nreturn await tools\.create_file/)
          assert.doesNotMatch(value,/inputSchema|"properties"/)
        }else assert.match(value,/return tools\.create_file/)
      }
      if(stepIndex<inputs.length){
        const part={type:'tool-call',toolCallId:'fixture-'+(stepIndex+1),toolName:'exec',input:{code:inputs[stepIndex++]}}
        step.complete({messages:[{role:'assistant',content:[part]}],calls:[part],finishReason:'tool-calls'})
      }else step.complete({messages:[{role:'assistant',content:'Done.'}],calls:[],finishReason:'stop'})
      return {inputTokens:1,outputTokens:1}
    },async messages=>{saved=structuredClone(messages)})
  assert.equal(await readFile(path.join(root,'index.html'),'utf8'),literal)
  const discovery=receipts.filter(r=>r.kind==='discovery')
  assert.deepEqual(discovery.map(r=>r.entries[0].name),['read','create_file'])
  assert.equal(typeof discovery[0].entries[0].signature,javascript?'string':'undefined')
  assert.ok(saved.some(m=>m.role==='assistant'&&Array.isArray(m.content)&&m.content.some(c=>c.input?.code===inputs[1])))
  let asked=0
  const denied=createWorkspaceRegistry(async()=>root,undefined,{...policy,mode:'Approve for me',ask:async()=>{asked++;return false}}).dispatch
  const deniedCode=javascript?'return await tools.create_file({path:"blocked.txt",content:"no"},{requireApproval:true})':'return tools.create_file(path="blocked.txt",content="no",_options={"requireApproval": True})'
  const outcome=await executeConfiguredCodeMode(deniedCode,denied,signal())
  assert.ok(outcome instanceof DeferredOperation)
  assert.equal((await outcome.complete(signal())).result.status,'denied')
  assert.equal(asked,1)
})

test('MCP discovery and Describe use selected language, exact namespace and no native schemas',async t=>{
  class MemoryStore{configs=[];async load(){return []};async save(configs){this.configs=structuredClone(configs)}}
  const mcp=new McpManager(new MemoryStore());t.after(()=>mcp.close())
  await mcp.ready()
  await mcp.save({name:'Fixture',type:'stdio',command:process.execPath,args:[fileURLToPath(new URL('./fixtures/mcp-server.mjs',import.meta.url)),'--stdio']})
  await mcp.connect(mcp.state().servers[0].id)
  const policy={mode:'Full access',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()}
  const {dispatch}=createWorkspaceRegistry(async()=>null,undefined,policy,8192,undefined,undefined,mcp)
  const found=await executeConfiguredCodeMode(call('discover',{query:'lookup weather'}),dispatch,signal())
  const name=found.tools.find(item=>item.category==='mcp').name
  assert.equal(name,'mcp.Fixture.lookup_weather')
  const described=await executeConfiguredCodeMode(call('describe',{name}),dispatch,signal())
  assert.equal(described.name,name)
  assert.ok(!Object.hasOwn(described,'inputSchema')&&!Object.hasOwn(described,'server')&&!Object.hasOwn(described,'tool'))
  const text=formatToolResultMarkdown(JSON.stringify(described))
  if(javascript){
    assert.match(text,/\`\`\`ts\n[\s\S]*tools\.mcp\.Fixture\.lookup_weather\(args: [\s\S]*text: string/)
    assert.match(text,/wait\?: number/)
    assert.match(text,/Promise<unknown>/)
    assert.match(described.example.code,/^return await tools\.mcp\.Fixture\.lookup_weather/)
  }else assert.match(text,/return tools\.mcp\["Fixture"\]\["lookup_weather"\]/)
  const example=javascript?described.example.code:described.usage.split('\n').at(-1)
  const result=await executeConfiguredCodeMode(example,dispatch,signal())
  assert.equal(result.status,'ok')
  const historic={kind:'tool-description',category:'mcp',name,usage:'# Historical description\nreturn tools.mcp["Fixture"]["lookup_weather"](text="old")'}
  assert.equal(formatToolResultMarkdown(JSON.stringify(historic)),'\`\`\`python\n'+historic.usage+'\n\`\`\`')
})

test('historical approval strings survive a developer language switch; current mode rediscloses flag once',async t=>{
  const home=await mkdtemp(path.join(await realpath(tmpdir()),'tidecode-language-history-'))
  const store=new ChatStore(home);t.after(async()=>{await store.close();await rm(home,{recursive:true,force:true})})
  const begin=async(id,text,trace)=>store.begin({id,threadId:'fixture',projectId:'project',title:'Fixture',profileId:'profile',model:'model',text,approvalMode:'Approve for me'},signal(),undefined,trace)
  assert.equal(readApprovalOption(storedApprovalOption(true)).language,codeModeLanguage)
  const first=[]
  await begin('one','Historical',first)
  await store.checkpoint('one','Done','',2,null,{id:'one',type:'completed',usage:{inputTokens:1,outputTokens:1}})
  const oldLanguage=javascript?'python':'javascript'
  const db=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
  db.prepare('UPDATE turns SET approval_option=? WHERE run_id=?').run(javascript?'1':'js:1','one')
  db.close()
  const second=[]
  await begin('two','Current',second)
  assert.ok(second.some(m=>m.role==='user'&&m.content==='Historical\n\n'+approvalOn(oldLanguage)))
  assert.ok(second.some(m=>m.role==='user'&&m.content==='Current\n\n'+approvalOn(codeModeLanguage)))
  await store.checkpoint('two','Done','',2,null,{id:'two',type:'completed',usage:{inputTokens:1,outputTokens:1}})
  const third=[]
  await begin('three','Again',third)
  assert.ok(third.some(m=>m.role==='user'&&m.content==='Again'))
  assert.equal(third.filter(m=>m.role==='user'&&typeof m.content==='string'&&m.content.includes('<tool_options>')).length,2)
  assert.match(legacyJavascriptApprovalOn,/\{requireApproval:true\}/)
})
