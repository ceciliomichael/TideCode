const {wrap,addSection,updateSection,addPatch,updatePatch,patchCall}=require('./patch-fixtures.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
const { mkdtemp, mkdir, writeFile, realpath, rm, symlink } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !path.extname(specifier)) return next(specifier + '.ts', context)
    throw error
  }
} })
const executor = import('../electron/ai/codeMode/executor.ts')
const registry = import('../electron/ai/codeMode/registry.ts')
const loop = import('./legacy-code-mode-fixture.mjs')
const custom = import('../electron/ai/providers/custom/client.ts')
const chatgpt = import('../electron/ai/providers/chatgpt/client.ts')
const prompt = import('../src/shared/codeModePrompt.ts')
const abort = () => new AbortController().signal

async function fixture(t) {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(path.join(parent, 'tidecode-codemode-'))
  t.after(async () => {
    assert.equal(path.dirname(await realpath(root)), parent)
    assert.ok(path.basename(root).startsWith('tidecode-codemode-'))
    await rm(root, { recursive:true, force:true })
  })
  await mkdir(path.join(root,'src'))
  await writeFile(path.join(root,'src','theme.ts'), 'const theme = "contrast";\r\nexport { theme };\r')
  return root
}

test('isolated JavaScript supports async batching without ambient host capabilities', async () => {
  const { executeCodeMode } = await executor
  const calls = []
  const result = await executeCodeMode('const a = await Promise.all([tools.read({path:"a"}),tools.search({query:"b"})]); return {a,process:typeof process,require:typeof require,fetch:typeof fetch}', async (name,args) => {calls.push([name,args]); return {name}}, abort())
  assert.deepEqual(result,{a:[{name:'read'},{name:'search'}],process:'undefined',require:'undefined',fetch:'undefined'})
  assert.equal(calls.length,2)
  const controller = new AbortController()
  const pending = executeCodeMode('while(true){}', async()=>null,controller.signal)
  setTimeout(()=>controller.abort(),50)
  await assert.rejects(pending)
})
test('discovery, bounded directory pages, scoped Read and Search, and traversal rejection', async t => {
  const root = await fixture(t)
  const dispatch = (await registry).createReadOnlyRegistry(async()=>root)
  assert.deepEqual((await dispatch('discover',{},abort())).tools.map(t=>t.name),['read','list','search'])
  assert.equal((await dispatch('describe',{name:'edit'},abort())).status,'error')
  const read = await dispatch('read',{path:'src/theme.ts',startLine:2,lineCount:1},abort())
  assert.equal(read.text,'export { theme };');assert.equal(read.startLine,2);assert.ok(read.revision)
  assert.equal((await dispatch('read',{path:path.join(root,'src','theme.ts')},abort())).kind,'file')
  assert.equal((await dispatch('read',{path:'../outside.txt'},abort())).status,'error')
  assert.equal((await dispatch('read',{path:path.join(root,'..','outside.txt')},abort())).status,'error')
  assert.equal((await dispatch('search',{path:'src/theme.ts',query:'contrast'},abort())).matches[0].path,'src/theme.ts')
  assert.equal((await dispatch('search',{path:'src',query:'contrast'},abort())).matches[0].path,'src/theme.ts')
  assert.equal((await dispatch('search',{query:'theme',mode:'files'},abort())).matches[0].path,'src/theme.ts')
  const regexResult=await dispatch('search',{query:'theme\\.ts$',mode:'files',regex:true},abort()); assert.ok(regexResult.matches,JSON.stringify(regexResult)); assert.equal(regexResult.matches[0].path,'src/theme.ts')
  for (let i=0;i<35;i++) await writeFile(path.join(root,'src','page-'+String(i).padStart(2,'0')+'.txt'),'x')
  const first=await dispatch('list',{path:'src',limit:32},abort())
  const second=await dispatch('list',{path:'src',limit:32,cursor:first.nextCursor},abort())
  assert.equal(first.entries.length,32);assert.equal(second.entries.length,4);assert.equal(second.nextCursor,null)
  assert.equal(new Set([...first.entries,...second.entries].map(e=>e.name)).size,36)
  const linked = path.join(root,'src','outside')
  try {
    await symlink(path.dirname(root),linked,'junction')
    assert.equal((await dispatch('read',{path:'src/outside'},abort())).status,'error')
    assert.equal((await dispatch('read',{path:'src/outside'},abort())).status,'error')
  } catch (error) { if (error.code !== 'EPERM') throw error }
})

test('directory line counts match read, refresh after edits, and skip binary or large files', async t => {
  const root=await fixture(t)
  const dispatch=(await registry).createReadOnlyRegistry(async()=>root)
  await writeFile(path.join(root,'src','binary.dat'),Buffer.from([0,1,2,255]))
  await writeFile(path.join(root,'src','large.txt'),'x'.repeat(256*1024+1))
  await writeFile(path.join(root,'src','empty.txt'),'')
  await writeFile(path.join(root,'src','photo.png'),Buffer.from([0,1,2,255]))
  await mkdir(path.join(root,'src','folder'))
  const list=()=>dispatch('list',{path:'src'},abort())
  let entries=(await list()).entries
  const byName=(name)=>entries.find(entry=>entry.name===name)
  assert.equal(byName('theme.ts').totalLines,(await dispatch('read',{path:'src/theme.ts'},abort())).totalLines)
  assert.equal(byName('empty.txt').totalLines,1)
  for(const name of ['binary.dat','large.txt','photo.png','folder'])assert.equal(byName(name).totalLines,undefined)
  await writeFile(path.join(root,'src','theme.ts'),'one\ntwo\nthree\nfour')
  entries=(await list()).entries
  assert.equal(byName('theme.ts').totalLines,4)
  assert.equal((await list()).entries.find(e=>e.name==='theme.ts').totalLines,4)
})

const req={id:'fixture-run',profileId:'fixture',model:'fixture-model',messages:[{role:'user',content:'Find the theme.'}]}
const model={id:req.model,name:'Fixture',enabled:true,reasoning:{type:'none'}}
const profile={id:'fixture',name:'Fixture',baseURL:'http://localhost:5678/v1',apiKey:'',discovery:'manual',models:[model]}
function customSSE(chunks) {
  const chunk = (delta, finish_reason = null) => ({id:'test',object:'chat.completion.chunk',created:1,model:req.model,choices:[{index:0,delta,finish_reason}]})
  return new Response(chunks.map(([delta,reason])=>'data: '+JSON.stringify(chunk(delta,reason))+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
}
test('custom provider structured exec round trip preserves matched result and stable instructions', async t => {
  const root = await fixture(t)
  const [{runCodeMode},{streamCustomChat},{createReadOnlyRegistry}] = await Promise.all([loop,custom,registry])
  let invocations=0, requests=[], events=[], persisted
  const receipts = []
  const dispatch = createReadOnlyRegistry(async()=>root, async receipt=>{receipts.push(receipt)})
  const transport=async (_url,init) => {
    const body=JSON.parse(init.body);requests.push(body)
    assert.deepEqual(body.tools.map(t=>t.function.name),['exec'])
    if(requests.length===1) return customSSE([[{tool_calls:[{index:0,id:'call_fixture',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'const first = await tools.read({path:"src/theme.ts"}); const second = await tools.list({path:"src"}); return {first,second}'})}}]}],[{},'tool_calls']])
    assert.equal(body.messages.find(x=>x.role==='tool').tool_call_id,'call_fixture')
    assert.match(body.messages.find(x=>x.role==='tool').content,/contrast/)
    assert.deepEqual(receipts.map(receipt=>receipt.kind),['read','list'],'Both operations publish separate receipts before continuation')
    return customSSE([[{content:'The theme is contrast.'}],[{},'stop']])
  }
  await runCodeMode(req,16384,true,abort(),e=>events.push(e),async(...args)=>{assert.equal(receipts.length,invocations,'Previous receipt is published before the next sequential operation');assert.ok(events.some(event=>event.type==='working'),'Working notification precedes execution');invocations++;return dispatch(...args)},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step),async messages=>{persisted=messages.slice()})
  assert.equal(invocations,2);assert.equal(requests.length,2)
  assert.deepEqual(requests[0].messages[0],requests[1].messages[0])
  const {codeModePrompt,codeModeExample}=await prompt
  assert.equal(requests[0].messages[0].role,'system')
  assert.match(codeModePrompt,/You are Tide,/)
  assert.match(codeModePrompt,/<tool_instructions>[\s\S]*tools\.discover[\s\S]*tools\.describe/)
  assert.deepEqual(codeModeExample,[])
  assert.equal(requests[0].messages[0].content,codeModePrompt)
  assert.equal(requests[0].messages[1].content,req.messages[0].content)
  assert.deepEqual(requests[0].messages.slice(0,2),requests[1].messages.slice(0,2))
  assert.equal(req.messages[0].content,'Find the theme.')
  assert.ok(!JSON.stringify(persisted).includes('<tool_instructions>'))
  assert.ok(!JSON.stringify(persisted).includes('<instructions>'))
  assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'The theme is contrast.')
  assert.equal(persisted.filter(m=>m.role==='tool').length,1)
})
test('real hidden preflight arrives as matched tool-call/results before a model that calls no tools',async t=>{
  const root=await fixture(t)
  await writeFile(path.join(root,'AGENTS.md'),'PRELOADED PROJECT RULE')
  const [{WorkspaceInstructionCache},{listPreflight,initialPreflightMessages},{runCodeMode},{streamCustomChat},{createWorkspaceRegistry}]=await Promise.all([
    import('../electron/ai/codeMode/workspaceInstructions.ts'),import('../electron/ai/codeMode/preflight.ts'),loop,custom,registry
  ])
  const hidden=createWorkspaceRegistry(async()=>root,undefined,{mode:'Manual',ask:async()=>{throw Error('approval')},apply:async()=>{throw Error('write')},recycle:async()=>{throw Error('delete')}})
  const reads=await new WorkspaceInstructionCache().read('thread',root,abort())
  const codeModePreflight=initialPreflightMessages(await listPreflight(hidden.dispatch,false,abort()),reads)
  let requests=0,calls=0,saved=[]
  await runCodeMode({...req,codeModePreflight},16384,true,abort(),()=>{},async()=>{calls++;return null},
    (r,s,e,step)=>streamCustomChat(profile,model,r,s,e,async(_url,init)=>{
      requests++
      const payload=JSON.parse(init.body)
      assert.equal(payload.messages[1].role,'user')
      assert.match(payload.messages[1].content,/Root AGENTS[.]md instructions are available. Strictly follow/)
      const generated=payload.messages[2].tool_calls
      assert.equal(generated.length,2)
      assert.deepEqual(generated.map(c=>c.function.name),['exec','exec'])
      const results=payload.messages.filter(m=>m.role==='tool')
      assert.deepEqual(results.map(m=>m.tool_call_id),generated.map(c=>c.id))
      assert.match(results[0].content,/create_file:/)
      assert.doesNotMatch(results[0].content,/Params:|return await tools[.]/)
      assert.match(results[1].content,/PRELOADED PROJECT RULE/)
      assert.equal(payload.messages.at(-2).role,'tool')
      assert.match(results[0].content,/Please describe the tools you need with tools.describe before using them/)
      assert.equal(payload.messages.at(-1).content,req.messages[0].content)
      return customSSE([[{content:'Done.'}],[{},'stop']])
    },step),async messages=>{saved.push(structuredClone(messages))})
  assert.equal(requests,1);assert.equal(calls,0);assert.equal(saved.length,1,'Completed no-tool response is saved')
  assert.ok(saved[0].every(message=>message.role==='assistant'))
  assert.doesNotMatch(JSON.stringify(saved),/call_tidecode_preflight|PRELOADED PROJECT RULE/)
})

test('plain text resembling a tool invocation executes nothing; too large request refused before transport', async () => {
  const [{runCodeMode},{streamCustomChat}] = await Promise.all([loop,custom])
  let calls=0,requests=0
  const transport=async()=>{requests++;return customSSE([[{content:'return await tools.read({path:"example"})'}],[{},'stop']])}
  await runCodeMode(req,4096,true,abort(),()=>{},async()=>{calls++;return null},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step))
  assert.equal(calls,0);assert.equal(requests,1)
  await assert.rejects(runCodeMode({...req,messages:[{role:'user',content:'x'.repeat(20000)}]},4096,true,abort(),()=>{},async()=>{calls++;return null},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step)),/context limit/)
  assert.equal(requests,1);assert.equal(calls,0)
})
test('ChatGPT Responses request declares exec with upfront contracts and matched output; no private routes', async t => {
  const root=await fixture(t)
  const [{runCodeMode},{streamChat},{createWorkspaceRegistry}]=await Promise.all([loop,chatgpt,registry])
  const requests=[],events=[]
  const literal='const escaped = "line\\n";\n  // actual line break\nconst template = `Hello ${name}`;\n'
  const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',ask:async()=>{throw Error('Unexpected approval')},recycle:async()=>{},
    apply:async(prepared,signal)=>{await prepared.apply(signal);return {status:'applied',path:prepared.preview.path}}
  })
  const transport=async(url,init)=>{
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    const body=JSON.parse(init.body);requests.push(body)
    assert.equal(body.store,false);assert.equal(body.stream,true)
    assert.deepEqual(body.tools.map(t=>t.name),['exec'])
    const begin={type:'response.created',response:{id:'resp_test',created_at:1,model:'gpt-6.1-sol'}}
    const end={type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}
    let chunks
    if(requests.length===1) {
      const args=JSON.stringify({code:'return [await tools.read({path:"src/theme.ts"}),await '+patchCall(addPatch('multiline.js',literal))+']'})
      chunks=[begin,{type:'response.output_item.added',output_index:0,item:{type:'function_call',id:'fc_test',call_id:'call_fixture',name:'exec',arguments:'',status:'in_progress'}},
        {type:'response.function_call_arguments.delta',item_id:'fc_test',output_index:0,delta:args},
        {type:'response.function_call_arguments.done',item_id:'fc_test',output_index:0,arguments:args},
        {type:'response.output_item.done',output_index:0,item:{type:'function_call',id:'fc_test',call_id:'call_fixture',name:'exec',arguments:args,status:'completed'}},end]
    } else {
      const output=body.input.find(item=>item.type==='function_call_output')
      assert.equal(output.call_id,'call_fixture');assert.match(output.output,/contrast/);assert.match(output.output,/applied/)
      chunks=[begin,{type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'in_progress',content:[]}},
        {type:'response.output_text.delta',item_id:'msg_test',output_index:0,delta:'Contrast.'},
        {type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'completed',content:[{type:'output_text',text:'Contrast.',annotations:[]}]}},end]
    }
    return new Response(chunks.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
  }
  await runCodeMode({...req,model:'gpt-6.1-sol'},272000,false,abort(),e=>events.push(e),dispatch,(r,s,e,step)=>streamChat('fake',r,s,e,transport,step))
  assert.equal(requests.length,2);assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'Contrast.')
  assert.equal(await require('node:fs/promises').readFile(path.join(root,'multiline.js'),'utf8'),literal)
  const {codeModePrompt,codeModeExample}=await prompt
  assert.equal(requests[0].input[0].role,'developer')
  assert.match(codeModePrompt,/<tool_instructions>[\s\S]*tools\.discover[\s\S]*tools\.describe/)
  assert.deepEqual(codeModeExample,[])
  assert.equal(requests[0].input[0].content,codeModePrompt)
  assert.equal(requests[0].input[1].role,'user')
  assert.equal(requests[0].input[1].content[0].text,req.messages[0].content)
  assert.deepEqual(requests[0].input.slice(0,2),requests[1].input.slice(0,2))

})


test('context admission blocks the second outbound request and retains the completed tool pair', async () => {
  const [{runCodeMode},{streamCustomChat}] = await Promise.all([loop,custom])
  let requests=0,calls=0,persisted
  const transport=async()=>{requests++;return customSSE([[{tool_calls:[{index:0,id:'call_budget',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'return await tools.read({path:"large.txt"})'})}}]}],[{},'tool_calls']])}
  await assert.rejects(runCodeMode(req,4096,true,abort(),()=>{},async()=>{calls++;return {text:'x'.repeat(15500)}},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step),async messages=>{persisted=messages.slice()}),/context limit/)
  assert.equal(requests,1);assert.equal(calls,1)
  assert.ok(persisted.some(message=>message.role==='tool' && message.content[0].toolCallId==='call_budget'))
})

test('an incomplete or invalid tool call never executes', async () => {
  const [{runCodeMode},{streamCustomChat}]=await Promise.all([loop,custom])
  let calls=0
  const transport=async()=>customSSE([[{tool_calls:[{index:0,id:'bad',type:'function',function:{name:'exec',arguments:'{"code":'}}]}],[{},'tool_calls']])
  await assert.rejects(runCodeMode(req,4096,true,abort(),()=>{},async()=>{calls++;return null},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step)))
  assert.equal(calls,0)
})

test('system instructions remain stable and saved user messages stay unchanged', async () => {
  const [{runCodeMode},{streamCustomChat},{codeModePrompt,codeModeExample}]=await Promise.all([loop,custom,prompt])
  const history=[{role:'user',content:'Original question'},{role:'assistant',content:'Original reply'},{role:'user',content:'Follow up <literal>& text'}]
  const original=structuredClone(history)
  const requests=[],events=[]
  for(let index=0; index<2; index++){
    await runCodeMode({...req,codeModeHistory:history},4096,true,abort(),event=>events.push(event),async()=>null,
      (r,s,e,step)=>streamCustomChat(profile,model,r,s,e,async(_url,init)=>{requests.push(JSON.parse(init.body));return customSSE([[{content:'Done.'}],[{},'stop']])},step))
  }
  assert.deepEqual(history,original)
  for(const request of requests){
    assert.equal(request.messages[0].content,codeModePrompt)
    assert.deepEqual(codeModeExample,[])
    assert.deepEqual(request.messages.slice(1),original)
    assert.equal((JSON.stringify(request.messages).match(/<tool_instructions>/g)||[]).length,1)
  }
  const estimates=events.filter(event=>event.type==='context').map(event=>event.estimate)
  assert.ok(estimates.length>2&&estimates.every(e=>e.systemTokens>0&&e.preflightTokens>0&&e.systemTokens+e.preflightTokens+e.conversationTokens===e.usedTokens))
  assert.deepEqual(requests[0].messages,requests[1].messages)
})

test('compact primer and actual preflight list require on-demand executable contracts', async t => {
  const root=await fixture(t)
  const [{codeModeExample,codeModePrompt},{executeCodeMode},{createWorkspaceRegistry},{listPreflight}]=await Promise.all([prompt,executor,registry,import('../electron/ai/codeMode/preflight.ts')])
  const {workspaceContracts,terminalContracts}=await import('../src/shared/builtinFunctions.ts')
  const {createContextSystemText}=await import('../src/shared/contextSystem.ts')
  const estimate=JSON.parse(createContextSystemText(codeModeExample,true))
  assert.deepEqual(estimate.example,codeModeExample)
  assert.equal(estimate.system,codeModePrompt)
  assert.equal(estimate.preflight.length,3)
  assert.match(estimate.preflightHint,/Please describe the tools you need/)
  assert.equal(codeModeExample.length,0)
  assert.match(codeModePrompt,/tools\.discover[\s\S]*tools\.describe/)
  assert.doesNotMatch(codeModePrompt,/tools\.list\b/)


  const fakeTerminal={manager:{},scope:{}}
  const hidden=createWorkspaceRegistry(async()=>root,undefined,{mode:'Manual',ask:async()=>{throw Error('approval')},apply:async()=>{throw Error('write')},recycle:async()=>{throw Error('delete')}},8192,undefined,fakeTerminal)
  const listed=await listPreflight(hidden.dispatch,true,abort())
  assert.deepEqual(listed.flatMap(c=>c.result.tools.map(t=>t.name)),[...workspaceContracts,...terminalContracts].map(c=>c.name))
  assert.ok(listed.every(c=>c.toolName==='exec'&&c.input.code.includes('tools.discover')&&c.result.nextCursor===null&&c.result.tools.every(t=>!('parameters' in t))))
  for(const contract of [...workspaceContracts,...terminalContracts]){
    assert.ok(!codeModePrompt.includes(JSON.stringify(contract.example)))

    const description=await hidden.dispatch('describe',{name:contract.name},abort())
    if(contract.category==='terminal'){
      assert.equal(description.kind,'tool-descriptions')
      assert.deepEqual(description.tools.map(({kind,...tool})=>tool),terminalContracts)
    }else assert.deepEqual(description.example,contract.example)
  }
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',recycle:async()=>{throw Error('Unexpected delete')},ask:async()=>{throw Error('Unexpected approval')},
    apply:async(prepared,signal)=>{const result=await prepared.apply(signal);return {status:result.changed?'applied':'unchanged',revision:result.revision}}
  })
  await writeFile(path.join(root,'src','example.ts'),'const value = 1\n')
  await writeFile(path.join(root,'src','index.ts'),'export const value = 1\n')
  const page={tools:workspaceContracts}
  for(const name of ['read','create_file']){
    const contract=page.tools.find(tool=>tool.name===name)
    assert.ok(contract.parameters)
    const result=await (await import('../electron/ai/codeMode/executor.ts')).executePythonCodeMode(contract.example.code,reg.dispatch,abort())
    assert.equal(name==='read'?result.kind:result.status,name==='read'?'file':'applied')
  }
  const read=await executeCodeMode('return await tools.read({path:"notes.md"})',reg.dispatch,abort())
  assert.equal(read.text,'# Notes\n\n- First item\n')
})

test('code-only exec preserves literal string arguments and provider continuation', async () => {
  const [{executeCodeMode},{runCodeMode},{streamCustomChat}]=await Promise.all([executor,loop,custom])
  const literal='  <div class="hello">\n    const x = \x60template ${value}\x60;\n  </div>\n'
  let operations=0
  const dispatch=async(_name,args)=>{operations++;assert.equal(args.path,literal);return {received:true}}
  const code='return await tools.read({path:'+JSON.stringify(literal)+'})'
  assert.deepEqual(await executeCodeMode('return {data:typeof data,process:typeof process,fetch:typeof fetch}',dispatch,abort()),{data:'undefined',process:'undefined',fetch:'undefined'})
  const large='x'.repeat(300000)
  assert.equal(await executeCodeMode('return await tools.create_file({path:"x",content:'+JSON.stringify(large)+'})',async(name,args)=>{assert.equal(name,'create_file');return args.content.length},abort()),large.length)
  const sent=[]
  const transport=async(_url,init)=>{
    const body=JSON.parse(init.body);sent.push(body)
    assert.deepEqual(Object.keys(body.tools[0].function.parameters.properties),['code'])
    assert.deepEqual(body.tools[0].function.parameters.required,['code'])
    if(sent.length===1)return customSSE([[{tool_calls:[{index:0,id:'call_data',type:'function',function:{name:'exec',arguments:JSON.stringify({code})}}]}],[{},'tool_calls']])
    const call=body.messages.find(m=>m.role==='assistant'&&m.tool_calls).tool_calls[0]
    assert.equal(JSON.parse(call.function.arguments).code,code)
    return customSSE([[{content:'Done'}],[{},'stop']])
  }
  await runCodeMode(req,16384,true,abort(),()=>{},dispatch,(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step))
  assert.equal(operations,1);assert.equal(sent.length,2)
})

test('code-only create_file preserves quotes, backticks and multiline content',async t=>{
  const {readFile}=await import('node:fs/promises')
  const root=await fixture(t)
  const [{executeCodeMode},{createWorkspaceRegistry}]=await Promise.all([executor,registry])
  const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,{mode:'Full access',ask:async()=>assert.fail(),recycle:async()=>{},apply:async(prepared,signal)=>{await prepared.apply(signal);return {status:'applied',path:prepared.preview.path}}})
  const literal='const greeting = `hello "world"`;\n  console.log(greeting);\n'
  assert.equal((await executeCodeMode('return await '+patchCall(addPatch('string.js',literal)),dispatch,abort())).status,'applied')
  assert.equal(await readFile(path.join(root,'string.js'),'utf8'),literal)
  assert.equal((await executeCodeMode('return await tools.create_file({path:"invalid.js",content:"hello\nworld"})',dispatch,abort())).status,'error')
  await assert.rejects(readFile(path.join(root,'invalid.js')))
})

test('unsupported Node APIs return actionable sandbox guidance without host operations', async () => {
  const [{executeCodeMode},{codeModeToolInstructions,codeModeExample}]=await Promise.all([executor,prompt])
  assert.deepEqual(codeModeExample,[])
  assert.match(codeModeToolInstructions,/only (?:TideCode )?tools\.\* (?:functions|calls)/i)
  assert.match(codeModeToolInstructions,/no imports/i)
  let calls=0
  const dispatch=async()=>{calls++;return null}
  const failure=await executeCodeMode('const fs = require("fs"); return fs.readFileSync("README.md","utf8")',dispatch,abort())
  assert.equal(failure.status,'error');assert.match(failure.message,/No require, fs/);assert.match(failure.message,/TideCode tools\.\*/)
  assert.equal(calls,0)
  const syntax=await executeCodeMode('return (',dispatch,abort())
  assert.equal(syntax.status,'error');assert.match(syntax.message,/Invalid JavaScript/)
  const missingClose=await executeCodeMode('return await tools.create_file({path:"x.txt",content:"hello"',dispatch,abort())
  assert.equal(missingClose.status,'error')
  assert.match(missingClose.message,/tools.create_file/)
  assert.equal(calls,0)

  const badField=await executeCodeMode('return ({}).content.split("\\n")',dispatch,abort())
  assert.equal(badField.status,'error');assert.match(badField.message,/TypeError/)
  assert.equal(calls,0)
})

test('root and relative path aliases share canonical scope, including absolute paths', async t=>{
  const root=await fixture(t)
  const {createReadOnlyRegistry,projectReference}=await registry
  const dispatch=createReadOnlyRegistry(async()=>root)
  const original=await dispatch('list',{path:'.'},abort())
  for(const alias of ['', './', '.\\', '././', '@workspace', '@workspace/', '@workspace\\', './@workspace/', root, root+path.sep]){
    assert.equal(projectReference(root,alias),'')
    assert.deepEqual(await dispatch('list',{path:alias},abort()),original)
  }
  await mkdir(path.join(root,'@'))
  await writeFile(path.join(root,'@','literal.txt'),'Literal path')
  for(const alias of ['@','@/','@/src','./@','@\\src']){
    const failure=await dispatch('read',{path:alias},abort())
    assert.equal(failure.status,'error')
    assert.match(failure.message,/Use "\." or "@workspace"/)
  }
  assert.equal((await dispatch('read',{path:path.join(root,'@','literal.txt')},abort())).text,'Literal path')
  for(const alias of ['src','./src/','src//','src/./','.\\src\\','@workspace/src','@workspace\\src\\',path.join(root,'src')+path.sep]){
    assert.equal(projectReference(root,alias),'src')
    assert.equal((await dispatch('list',{path:alias},abort())).kind,'directory')
  }
  for(const alias of ['./src/theme.ts','src/./theme.ts','.\\src\\theme.ts','@workspace/src/theme.ts',path.join(root,'src','theme.ts')]){
    assert.equal((await dispatch('read',{path:alias},abort())).kind,'file')
  }
  for(const alias of ['../','./../outside','src/../../outside','@workspace/../outside','@workspace/C:/outside',path.dirname(root),path.parse(root).root]){
    assert.equal((await dispatch('read',{path:alias},abort())).status,'error')
  }
  if(process.platform==='win32'){
    for(const alias of ['C:relative','\\\\?\\C:\\anything','\\\\.\\NUL']){
      assert.throws(()=>projectReference(root,alias))
    }
  }
  assert.equal((await dispatch('search',{path:'./',query:'contrast'},abort())).matches[0].path,'src/theme.ts')
  assert.equal((await dispatch('search',{path:'@workspace/src',query:'contrast'},abort())).matches[0].path,'src/theme.ts')
  const page=await dispatch('list',{path:'@workspace',limit:1},abort())
  if(page.nextCursor)assert.equal((await dispatch('list',{path:'.',cursor:page.nextCursor},abort())).kind,'directory')
})

test('omitted return exposes real results directly, without replay or false success', async () => {
  const {executeCodeMode}=await executor
  let count=0
  const failureResult={status:'error',code:'FIXTURE_DENIED',message:'No write performed.'}
  const dispatch=async()=>{count++;return failureResult}
  assert.deepEqual(await executeCodeMode('await '+patchCall(addPatch('file.txt','x'))+';',dispatch,abort()),failureResult)
  const directory={kind:'directory',path:'',entries:[],nextCursor:null}
  assert.deepEqual(await executeCodeMode('await tools.list({path:"."});',async()=>directory,abort()),directory)
  const grouped=await executeCodeMode('await tools.read({path:"file.txt"}); await tools.list({path:"."});',async (_name,args)=>args.path==='file.txt'?{text:'hello'}:directory,abort())
  assert.deepEqual(grouped,[{text:'hello'},directory])
  assert.deepEqual(await executeCodeMode('await tools.read({path:"file.txt"}); await '+patchCall(addPatch('file.txt','x'))+';',async name=>name==='read'?{text:'hello'}:failureResult,abort()),[{text:'hello'},failureResult])
  const incomplete=await executeCodeMode('for(let i=0;i<25;i++) await tools.read({path:"file.txt"});',async()=>({text:'hello'}),abort())
  assert.equal(incomplete.status,'error')
  assert.equal(incomplete.code,'INCOMPLETE_OPERATIONS')
  assert.equal(incomplete.results.length,24)
  const empty=await executeCodeMode('const a = 1;',dispatch,abort())
  assert.equal(empty.code,'MISSING_RETURN')
  assert.equal(await executeCodeMode('await tools.read({path:"file.txt"}); return null;',dispatch,abort()),null)
  assert.equal(count,2)
})


test('upfront contracts and exec round-trip through both providers; approval settings are separate and direct workspace tools are forbidden', async t => {
  const root=await fixture(t)
  await writeFile(path.join(root,'AGENTS.md'),'PRIVATE PROJECT RULE')
  const {codeModeExample,codeModePrompt}=await prompt
  const baseExample=codeModeExample
  const [{runCodeMode},{streamCustomChat},{streamChat},{createWorkspaceRegistry},{executeCodeMode}]=await Promise.all([loop,custom,chatgpt,registry,executor])
  for(const provider of ['compatible','responses']){
    const calls=[],receipts=[],requests=[],history=[],estimates=[]
    const reg=createWorkspaceRegistry(async()=>root,async r=>{receipts.push(r)},{
      mode:'Manual',recycle:async()=>{throw Error('Unexpected delete')},ask:async()=>false,
      apply:async()=>{throw Error('Unexpected write')}
    })
    const dispatch=async(...args)=>{calls.push(args[0]);return reg.dispatch(...args)}
    const sse=data=>new Response(data.map(item=>'data: '+JSON.stringify(item)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
    const transport=async(_url,init)=>{
      const body=JSON.parse(init.body);requests.push(body)
      const round=requests.length
      if(provider==='compatible') {
        assert.equal(body.messages[0].content,codeModePrompt)
        assert.equal(body.messages[1].content,req.messages[0].content)
      } else {
        assert.equal(body.input[0].content,codeModePrompt)
        assert.equal(body.input[1].content[0].text,req.messages[0].content)
        assert.equal(body.input[1].role,'user')
      }
      if(round===1)assert.ok(!JSON.stringify(body).includes('PRIVATE PROJECT RULE'),'Only the filename is supplied, never implicit file content')
      const names=body.tools.map(tool=>tool.name??tool.function.name)
      assert.deepEqual(names,['exec'])
      const selected=round===1?[{name:'exec',id:'list_fixture',args:{code:'return await tools.discover({query:"read file"})'}},{name:'exec',id:'describe_fixture',args:{code:'return await tools.describe({name:"read"})'}},{name:'exec',id:'project_instructions',args:{code:'return await tools.read({path:"AGENTS.md"})'}},{name:'exec',id:'dir_fixture',args:{code:'return await tools.list({path:"."})'}}]:round===2?[{name:'exec',id:'read_fixture',args:{code:'return await tools.read({path:"src/theme.ts"})'}}]:[]
      const outputs=provider==='compatible'?body.messages.filter(m=>m.role==='tool').map(m=>[m.tool_call_id,m.content]):body.input.filter(m=>m.type==='function_call_output').map(m=>[m.call_id,m.output])
      if(round===2){
        const values=Object.fromEntries(outputs)
        assert.match(values.list_fixture,/^- read: Read text or images\.$/)
        assert.match(values.describe_fixture,/Params: path: string[\s\S]*return tools\.read/)
        assert.doesNotMatch(values.project_instructions,/approvalMode|runtime:/)
        assert.match(values.project_instructions,/## File read[\s\S]*PRIVATE PROJECT RULE/)
        assert.match(values.dir_fixture,/## Directory listing[\s\S]*Complete listing/)
        assert.match(values.dir_fixture,/- File: "AGENTS.md"/)
        assert.match(values.dir_fixture,/- nextCursor: null/)
        assert.doesNotMatch(values.dir_fixture,/approvalMode|runtime:/)
      }
      if(round===3)assert.match(Object.fromEntries(outputs).read_fixture,/contrast/)
      if(provider==='compatible'){
        if(selected.length)return customSSE([[{tool_calls:selected.map((c,index)=>({index,id:c.id,type:'function',function:{name:c.name,arguments:JSON.stringify(c.args)}}))}], [{},'tool_calls']])
        return customSSE([[{content:'Done.'}],[{},'stop']])
      }
      const start={type:'response.created',response:{id:'resp_'+round,created_at:1,model:'gpt-6.1-sol'}}
      const end={type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}
      if(selected.length)return sse([start,...selected.flatMap((c,index)=>{
        const item={type:'function_call',id:'fc_'+c.id,call_id:c.id,name:c.name,arguments:JSON.stringify(c.args),status:'completed'}
        return [{type:'response.output_item.added',output_index:index,item:{...item,arguments:'',status:'in_progress'}},{type:'response.function_call_arguments.delta',item_id:item.id,output_index:index,delta:item.arguments},{type:'response.function_call_arguments.done',item_id:item.id,output_index:index,arguments:item.arguments},{type:'response.output_item.done',output_index:index,item}]
      }),end])
      const item={type:'message',id:'msg_done',role:'assistant',status:'completed',content:[{type:'output_text',text:'Done.',annotations:[]}]}
      return sse([start,{type:'response.output_item.added',output_index:0,item:{...item,content:[],status:'in_progress'}},{type:'response.output_text.delta',item_id:item.id,output_index:0,delta:'Done.'},{type:'response.output_item.done',output_index:0,item},end])
    }
    await runCodeMode(provider==='compatible'?{...req,codeModeExample:baseExample,terminalEnabled:true}:{...req,model:'gpt-6.1-sol',codeModeExample:baseExample,terminalEnabled:true},16384,provider==='compatible',abort(),event=>{if(event.type==='context')estimates.push(event.estimate)},dispatch,
      (r,s,e,step)=>provider==='compatible'?streamCustomChat(profile,model,r,s,e,transport,step):streamChat('fake',r,s,e,transport,step),async m=>history.splice(0,history.length,...m))
    assert.ok(estimates.length>requests.length)
    const {createContextSystemText}=await import('../src/shared/contextSystem.ts')
    const fixedTokens=Math.ceil(createContextSystemText(baseExample,true,[]).length/4)
    for(const estimate of estimates){
      assert.equal(estimate.systemTokens+estimate.preflightTokens,fixedTokens)
      assert.equal(estimate.systemTokens+estimate.preflightTokens+estimate.conversationTokens,estimate.usedTokens)
      assert.equal(estimate.canonicalSystemEstimate,true)
    }
    assert.deepEqual(calls,['discover','describe','read','list','read'])
    assert.deepEqual(receipts.map(r=>r.kind),['discovery','discovery','read','list','read'])
    assert.deepEqual(history.filter(m=>m.role==='tool').flatMap(m=>m.content.map(c=>c.toolName)),['exec','exec','exec','exec','exec'])
    // Same provider transport, but a queued steer requests an early boundary.
    // Both independent reads must finish and be saved before the active turn yields.
    const normalCalls=calls.slice(), normalReceipts=receipts.slice(), normalHistory=history.slice()
    calls.length=0;receipts.length=0;requests.length=0;history.length=0
    let boundaries=0
    await runCodeMode(provider==='compatible'?{...req,codeModeExample:baseExample,terminalEnabled:true}:{...req,model:'gpt-6.1-sol',codeModeExample:baseExample,terminalEnabled:true},16384,provider==='compatible',abort(),()=>{},dispatch,
      (r,s,e,step)=>provider==='compatible'?streamCustomChat(profile,model,r,s,e,transport,step):streamChat('fake',r,s,e,transport,step),
      async m=>history.splice(0,history.length,...m),async()=>{
        boundaries++
        assert.deepEqual(calls,['discover','describe','read','list'])
        assert.deepEqual(history.filter(m=>m.role==='tool').flatMap(m=>m.content.map(c=>c.toolName)),['exec','exec','exec','exec'])
        return true
      })
    assert.equal(boundaries,1);assert.equal(requests.length,1,'No old-turn continuation after steering')
    calls.splice(0,calls.length,...normalCalls);receipts.splice(0,receipts.length,...normalReceipts);history.splice(0,history.length,...normalHistory)

    const bad=await executeCodeMode('return {list:typeof tools.list,discover:typeof tools.discover,describe:typeof tools.describe}',dispatch,abort())
    assert.deepEqual(bad,{list:'function',discover:'function',describe:'function'})
    const raw=await executeCodeMode('return JSON.parse(await __tidecodeInvoke("dir",JSON.stringify({args:{}})))',dispatch,abort())
    assert.equal(raw.status,'error')
    assert.deepEqual(calls,['discover','describe','read','list','read'])
    const before=calls.length
    for(const invalid of [{toolName:'write',input:{path:'bad',content:'x'}},{toolName:'describe',input:{name:'read',approvalMode:'Full access'}},{toolName:'find_tools',input:{limit:11}}]){
      await assert.rejects(runCodeMode(req,16384,true,abort(),()=>{},dispatch,async(_r,_s,_e,step)=>{step.complete({messages:[],calls:[{...invalid,toolCallId:'bad'}],finishReason:'tool-calls'})}),/invalid Code Mode call/)
    }
    assert.equal(calls.length,before)
  }
})


test('intent-based discovery ranks phrasing, aliases, inflections, typos and multiple actions without leaking unavailable functions', async () => {
  const {createWorkspaceRegistry}=await registry
  const noWorkspace=async()=>{throw Error('Discovery must not touch disk')}
  const {dispatch}=createWorkspaceRegistry(noWorkspace,undefined,{mode:'Manual',recycle:async()=>{},ask:async()=>false,apply:async()=>{throw Error('No mutation')}})
  const names=async(query,more={})=>(await dispatch('discover',{query,limit:10,...more},abort())).tools.map(t=>t.name)
  const cases={
    'write file':'create_file','please write a file':'create_file','write_file':'create_file','tools.write':'create_file','writeFile':'create_file','writefile':'create_file',
    'create a new file':'create_file','creating documents':'create_file','save source code':'create_file','overwrite whole file':'edit_file','generate files':'create_file','wrtie file':'create_file',
    'read file':'read','readFile':'read','get file contents':'read','open a text file':'read','list directory':'list','listing files':'list','folder contents':'list','ls':'list','project root':'list','read directory':'list','tools.dir':'list',
    'find text':'search','searching files':'search','locate a file':'search','grep for text':'search','regular expression':'search','look for symbol':'search','find references':'search',
    'patch existing file':'edit_file','edit a file':'edit_file','modify code':'edit_file','updating files':'edit_file','replace text':'edit_file','remove a line':'edit_file','delete contents of file':'edit_file','append text':'edit_file','rename variable':'edit_file',
    'delete a folder':'delete','remove file':'delete','move to recycle bin':'delete','delete recursively':'delete','trash a file':'delete','rm':'delete',
  }
  for(const [query,expected] of Object.entries(cases)) assert.equal((await names(query))[0],expected,query)
  const precise = {
    'read directory':'list','get folder contents':'list','get directory tree':'list','workspace structure':'list',
    'list root':'list','inspect project structure':'list','list subdirectories':'list','read file content':'read',
    'read exact file':'read','getFileContent':'read','check if file exists':'read','view source':'read',
    'search file content':'search','list matching files':'search','list files containing TODO':'search',
    'list files recursively':'search','find function':'search','list files by extension':'search','serach files':'search',
    'replace entire file':'edit_file','rewrite whole file':'edit_file','create empty file':'create_file','write multiple files':'create_file',
    'create html':'create_file','writeText':'create_file','delete file contents':'edit_file','remove variable':'edit_file',
    'remove function':'edit_file','clear a file':'edit_file','add line':'edit_file','append line':'edit_file','find and replace':'edit_file','apply diff':'edit_file',
    'delete entire folder':'delete','remove entire file':'delete','delete directory tree':'delete',
  }
  for(const [query,expected] of Object.entries(precise)) assert.deepEqual(await names(query),[expected],query)
  assert.deepEqual(new Set(await names('find text and write file')),new Set(['search','create_file']))
  assert.deepEqual(new Set(await names('workspace file list directory create write edit read approval')),new Set(['list','read','create_file','edit_file']))
  assert.deepEqual(await names('write file'),['create_file'])
  assert.deepEqual(new Set(await names('read and write files')),new Set(['read','create_file']))
  assert.ok((await names('find and replace text')).includes('edit_file'))
  assert.equal((await names('file')).length,6)
  assert.equal((await names('filesystem operations')).length,6)
  assert.deepEqual(await names('approval mode'),[])
  assert.deepEqual(await names('run terminal command'),[])
  assert.deepEqual(await names('rename file'),[])
  assert.deepEqual(await names('create folder'),[])
  assert.deepEqual(await names('delete contents of file'),['edit_file'])
  assert.deepEqual(await names('write file',{category:'WORKSPACE'}),['create_file'])
  for (const category of ['file','files','filesystem','file system','file operations','directory','folder','project','workspace files']) {
    assert.deepEqual(await names('read file',{category}),['read'],category)
  }
  const receipts=[]
  const receiptRegistry=createWorkspaceRegistry(noWorkspace,async receipt=>receipts.push(receipt))
  const readPage=await receiptRegistry.dispatch('discover',{query:'read file',category:'file',limit:5},abort())
  assert.deepEqual(receipts[0].entries,readPage.tools)
  assert.deepEqual(Object.keys(readPage.tools[0]),['name','category','description'])
  const readDescription=await receiptRegistry.dispatch('describe',{name:'read'},abort())
  assert.ok(readDescription.parameters.path && readDescription.result && readDescription.example.code)
  assert.deepEqual(receipts[1].entries,[Object.fromEntries(Object.entries(readDescription).filter(([key])=>key!=='kind'))])
  assert.equal((await receiptRegistry.dispatch('discover',{query:'read file',category:'unknown'},abort())).tools.length,0)
  assert.deepEqual(await names('write file',{category:'unavailable'}),[])
  const empty=await dispatch('discover',{query:'unrelated'},abort())
  assert.match(empty.hint,/Omit query/)
  const firstPage=await dispatch('discover',{limit:4},abort())
  assert.equal(firstPage.tools.length,4);assert.ok(firstPage.nextCursor)
  assert.deepEqual((await dispatch('discover',{limit:4,cursor:firstPage.nextCursor},abort())).tools.map(tool=>tool.name),['edit_file','delete'])
  for(const entry of firstPage.tools){assert.deepEqual(Object.keys(entry),['name','category','description']);const full=await dispatch('describe',{name:entry.name},abort());assert.ok(full.parameters);assert.ok(full.result);assert.ok(full.example.code)}
  assert.equal((await dispatch('discover',{limit:0},abort())).status,'error')
  assert.equal((await dispatch('discover',{limit:11},abort())).status,'error')
  const page=await dispatch('discover',{query:'read and write files',limit:1},abort())
  const next=await dispatch('discover',{query:'READ AND WRITE FILES',limit:1,cursor:page.nextCursor},abort())
  assert.equal(page.tools.length,1);assert.equal(next.tools.length,1)
  assert.notEqual(page.tools[0].name,next.tools[0].name);assert.equal(next.nextCursor,null)
  assert.equal((await dispatch('discover',{query:'delete',cursor:page.nextCursor},abort())).status,'error')
  const small=createWorkspaceRegistry(noWorkspace,undefined,{mode:'Manual',recycle:async()=>{},ask:async()=>false,apply:async()=>{throw Error('No mutation')}},256).dispatch
  const smallPage=await small('discover',{},abort())
  assert.ok(smallPage.tools.length>=1&&smallPage.tools.length<5)
  assert.ok(Buffer.byteLength(JSON.stringify(smallPage))<=256)
  assert.ok(smallPage.nextCursor)
  const rest=await small('discover',{cursor:smallPage.nextCursor},abort())
  assert.notEqual(rest.tools[0].name,smallPage.tools[0].name)
  const readOnly=createWorkspaceRegistry(noWorkspace).dispatch
  assert.deepEqual((await readOnly('discover',{query:'write file'},abort())).tools,[])
  assert.deepEqual((await readOnly('discover',{query:'file'},abort())).tools.map(t=>t.name),['read','list','search'])
  assert.equal((await dispatch('describe',{name:'wrtie file'},abort())).status,'error')
})


test('native discovery is structured, read-only, exact, visible and scoped to available capabilities',async t=>{
  const root=await fixture(t)
  const {executeCodeMode}=await executor
  const {createWorkspaceRegistry}=await registry
  const receipts=[]
  const {dispatch}=createWorkspaceRegistry(async()=>root,async receipt=>receipts.push(receipt))
  const list=await dispatch('discover',{query:'list files'},abort())
  const found={list,contract:await dispatch('describe',{name:list.tools[0].name},abort())}
  assert.equal(found.list.kind,'tool-list');assert.deepEqual(found.list.tools.map(tool=>tool.name),['list'])
  assert.equal(found.contract.kind,'tool-description');assert.equal(found.contract.parameters.path,'string? (default .)')
  assert.deepEqual(receipts.map(receipt=>receipt.kind),['discovery','discovery'])
  const result=await (await import('../electron/ai/codeMode/executor.ts')).executePythonCodeMode(found.contract.example.code,dispatch,abort())
  assert.equal(result.kind,'directory')
  assert.equal((await dispatch('describe',{name:'terminal'},abort())).status,'error')
  assert.equal((await dispatch('describe',{name:'Dir'},abort())).status,'error')
  const policy={mode:'Full access',recycle:async()=>{throw Error('never called')},ask:async()=>{throw Error('never called')},apply:async()=>{throw Error('never called')}}
  const terminal=createWorkspaceRegistry(async()=>{throw Error('never called')},undefined,policy,8192,undefined,{manager:{},scope:{}}).dispatch
  assert.deepEqual((await terminal('discover',{category:'terminal'},abort())).tools.map(tool=>tool.name),['terminal','monitor','terminal_input','terminate'])
  const terminalDescription=await terminal('describe',{name:'terminal'},abort())
  assert.equal(terminalDescription.kind,'tool-descriptions')
  assert.equal(terminalDescription.tools.find(tool=>tool.name==='terminal').parameters.command,'string')
})

test('old matched discovery history can continue with only exec declared',async()=>{
  const [{runCodeMode},{streamCustomChat},{streamChat}]=await Promise.all([loop,custom,chatgpt])
  const old=[{role:'user',content:'Previous request'},{role:'assistant',content:[{type:'tool-call',toolCallId:'old-describe',toolName:'describe',input:{name:'read'}}]},
    {role:'tool',content:[{type:'tool-result',toolCallId:'old-describe',toolName:'describe',output:{type:'text',value:'{"name":"read"}'}}]},
    {role:'assistant',content:[{type:'tool-call',toolCallId:'old-exec',toolName:'run_tools',input:{code:'return 1'}}]},
    {role:'tool',content:[{type:'tool-result',toolCallId:'old-exec',toolName:'run_tools',output:{type:'text',value:'1'}}]},
    {role:'assistant',content:'Done.'},{role:'user',content:'Continue'}]
  for(const provider of ['compatible','responses']){
    let requests=0
    const modelId=provider==='compatible'?req.model:'gpt-6.1-sol'
    const transport=async(_url,init)=>{
      requests++
      const body=JSON.parse(init.body)
      assert.deepEqual(body.tools.map(t=>t.name??t.function.name),['exec'])
      assert.match(JSON.stringify(body.messages??body.input),/old-describe/)
      const call=provider==='compatible'
        ? body.messages.flatMap(m=>m.tool_calls??[]).find(c=>c.id==='old-exec')?.function
        : body.input.find(c=>c.type==='function_call'&&c.call_id==='old-exec')
      assert.equal(call?.name,'exec')
      assert.equal(old[3].content[0].toolName,'run_tools')
      assert.equal(old[4].content[0].toolName,'run_tools')
      if(provider==='compatible')return customSSE([[{content:'Continued.'}],[{},'stop']])
      const reply={type:'message',id:'msg_old',role:'assistant',status:'completed',content:[{type:'output_text',text:'Continued.',annotations:[]}]}
      return new Response([{type:'response.created',response:{id:'resp_old',created_at:1,model:modelId}},{type:'response.output_item.added',output_index:0,item:{...reply,content:[],status:'in_progress'}},{type:'response.output_text.delta',item_id:reply.id,output_index:0,delta:'Continued.'},{type:'response.output_item.done',output_index:0,item:reply},{type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}].map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
    }
    await runCodeMode({...req,model:modelId,codeModeHistory:old},16384,provider==='compatible',abort(),()=>{},async()=>{throw Error('Historical call was replayed')},
      (r,s,e,step)=>provider==='compatible'?streamCustomChat(profile,model,r,s,e,transport,step):streamChat('fake',r,s,e,transport,step))
    assert.equal(requests,1)
  }
})

test('long tool tasks continue beyond the former step, call and operation ceilings', async t => {
  const root=await fixture(t)
  const [{runCodeMode},{streamCustomChat},{createReadOnlyRegistry}]=await Promise.all([loop,custom,registry])
  let requests=0,receipts=0,persisted
  const dispatch=createReadOnlyRegistry(async()=>root,async()=>{receipts++})
  const transport=async(_url,init)=>{
    const body=JSON.parse(init.body);requests++
    if(requests<=18){
      assert.equal(body.messages.filter(m=>m.role==='tool').length,requests-1)
      return customSSE([[{tool_calls:[{index:0,id:'long_'+requests,type:'function',function:{name:'exec',arguments:JSON.stringify({code:'const results=[]; for (let i=0;i<4;i++) results.push(await tools.read({path:"src/theme.ts",lineCount:1})); return results.every(r=>r.kind==="file")'})}}]}],[{},'tool_calls']])
    }
    return customSSE([[{content:'Complete.'}],[{},'stop']])
  }
  const events=[]
  await runCodeMode(req,65536,true,abort(),e=>events.push(e),dispatch,(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step),async m=>{persisted=m.slice()})
  assert.equal(requests,19)
  assert.equal(receipts,72)
  assert.equal(persisted.filter(m=>m.role==='tool').length,18)
  assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'Complete.')
})


test('List enumerates directories with bounded paging; Read accepts only files',async t=>{
  const root=await fixture(t)
  const dispatch=(await registry).createReadOnlyRegistry(async()=>root)
  await mkdir(path.join(root,'many'))
  for(let i=0;i<110;i++)await writeFile(path.join(root,'many','file-'+i.toString().padStart(3,'0')+'.txt'),'x')
  const first=await dispatch('list',{path:'many'},abort())
  assert.equal(first.kind,'directory')
  assert.equal(first.entries.length,100);assert.ok(first.nextCursor)
  const second=await dispatch('list',{path:'many',cursor:first.nextCursor},abort())
  assert.equal(second.entries.length,10);assert.equal(second.nextCursor,null)
  assert.equal(new Set([...first.entries,...second.entries].map(entry=>entry.name)).size,110)
  const all=await dispatch('list',{path:'many',limit:256},abort())
  assert.equal(all.entries.length,110);assert.equal(all.nextCursor,null)
  const readFolder=await dispatch('read',{path:'many'},abort())
  assert.equal(readFolder.status,'error');assert.match(readFolder.message,/tools.list/)
  assert.equal((await dispatch('read',{path:'many',startLine:1,lineCount:100},abort())).status,'error')
  assert.equal((await dispatch('list',{path:'src/theme.ts'},abort())).status,'error')
  assert.equal((await dispatch('read',{path:'src/theme.ts'},abort())).kind,'file')
  assert.equal((await dispatch('read',{path:'src/theme.ts',limit:32},abort())).status,'error')
  assert.equal((await dispatch('read',{path:'src/theme.ts',cursor:first.nextCursor},abort())).status,'error')
  assert.equal((await dispatch('dir',{path:'many'},abort())).status,'error')
  assert.equal((await dispatch('describe',{name:'dir'},abort())).status,'error')
  assert.equal(await (await executor).executeCodeMode('return typeof tools.dir',dispatch,abort()),'undefined')
  assert.equal((await (await executor).executeCodeMode('return JSON.parse(await __tidecodeInvoke("dir",JSON.stringify({args:{path:"many"}})))',dispatch,abort())).status,'error')
  assert.equal((await dispatch('read',{path:'../'},abort())).status,'error')
  assert.equal((await dispatch('list',{path:'src',cursor:first.nextCursor},abort())).status,'error')
  assert.equal((await dispatch('list',{path:'many',limit:257},abort())).status,'error')
})

test('both provider streams close reasoning when tool arguments start, before any workspace dispatch', async t => {
  const [{runCodeMode},{streamCustomChat},{streamChat}]=await Promise.all([loop,custom,chatgpt])
  const args=JSON.stringify({code:'return await tools.list({path:"."})'})
  const encoder=new TextEncoder()
  const sse=items=>items.map(item=>'data: '+JSON.stringify(item)+'\n\n').join('')
  for(const provider of ['compatible','responses']){
    let calls=0,requests=0,release
    const events=[]
    const controller=new AbortController()
    let markWorking
    const working=new Promise(resolve=>{markWorking=resolve})
    const transport=async()=>{
      requests++
      const customChunk=(delta,finish_reason=null)=>({id:'test',object:'chat.completion.chunk',created:1,model:req.model,choices:[{index:0,delta,finish_reason}]})
      const begin={type:'response.created',response:{id:'resp_test',created_at:1,model:'gpt-6.1-sol'}}
      const end={type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}
      if(requests>1){
        if(provider==='compatible')return customSSE([[{content:'Done.'}],[{},'stop']])
        const item={type:'message',id:'msg_done',role:'assistant',status:'completed',content:[{type:'output_text',text:'Done.',annotations:[]}]}
        return new Response(sse([begin,{type:'response.output_item.added',output_index:0,item:{...item,content:[],status:'in_progress'}},{type:'response.output_text.delta',item_id:item.id,output_index:0,delta:'Done.'},{type:'response.output_item.done',output_index:0,item},end]),{headers:{'content-type':'text/event-stream'}})
      }
      const item={type:'function_call',id:'fc_held',call_id:'call_held',name:'exec',arguments:'',status:'in_progress'}
      const before=provider==='compatible'?[
        customChunk({reasoning_content:'Checking the project.'}),
        customChunk({tool_calls:[{index:0,id:'call_held',type:'function',function:{name:'exec',arguments:args.slice(0,10)}}]})
      ]:[begin,{type:'response.output_item.added',output_index:0,item:{type:'reasoning',id:'rs_held',summary:[]}},
        {type:'response.reasoning_summary_text.delta',item_id:'rs_held',output_index:0,summary_index:0,delta:'Checking the project.'},
        {type:'response.output_item.done',output_index:0,item:{type:'reasoning',id:'rs_held',summary:[{type:'summary_text',text:'Checking the project.'}]}},
        {type:'response.output_item.added',output_index:1,item},
        {type:'response.function_call_arguments.delta',item_id:item.id,output_index:1,delta:args.slice(0,10)}]
      const after=provider==='compatible'?[
        customChunk({tool_calls:[{index:0,function:{arguments:args.slice(10)}}]}),
        customChunk({},'tool_calls')
      ]:[{type:'response.function_call_arguments.delta',item_id:item.id,output_index:1,delta:args.slice(10)},
        {type:'response.function_call_arguments.done',item_id:item.id,output_index:1,arguments:args},
        {type:'response.output_item.done',output_index:1,item:{...item,arguments:args,status:'completed'}},end]
      return new Response(new ReadableStream({start(stream){
        stream.enqueue(encoder.encode(sse(before)))
        release=()=>{stream.enqueue(encoder.encode(sse(after)+(provider==='compatible'?'data: [DONE]\n\n':'')));stream.close()}
      }}),{headers:{'content-type':'text/event-stream'}})
    }
    const pending=runCodeMode({...req,model:provider==='compatible'?req.model:'gpt-6.1-sol'},16384,provider==='compatible',controller.signal,event=>{
      events.push(event)
      if(event.type==='working')markWorking()
    },async()=>{calls++;return {kind:'directory',entries:[]}},(r,s,e,step)=>provider==='compatible'?streamCustomChat(profile,model,r,s,e,transport,step):streamChat('fake',r,s,e,transport,step))
    let timer
    try{
      await Promise.race([working,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(provider+' did not emit early working')),4000)})])
      assert.ok(events.some(event=>event.type==='reasoning'&&event.delta.includes('Checking')))
      assert.equal(calls,0,'No incomplete tool call was executed')
      assert.equal(requests,1)
      const before=events.filter(event=>event.type==='working').length
      assert.equal(before,1,'Only one early working notification')
      const contextEvents=events.filter(event=>event.type==='context').length
      await new Promise(resolve=>setTimeout(resolve,150))
      assert.equal(events.filter(event=>event.type==='context').length,contextEvents,'Partial tool arguments do not update the context meter')
      release()
      await pending
      assert.equal(calls,1)
      assert.equal(requests,2)
    }finally{
      clearTimeout(timer)
      controller.abort()
      await pending.catch(()=>{})
    }
  }
})

test('invalid batch diagnostics distinguish causes without running any call from that batch',async()=>{
  const {runCodeMode}=await loop
  const valid={toolCallId:'valid',toolName:'exec',input:{code:'return await tools.list({path:"."})'}}
  const cases=[
    [{...valid,toolCallId:'bad',invalid:true},'tool-calls',/valid, complete JSON arguments/],
    [{...valid,toolCallId:'bad',toolName:'write'},'tool-calls',/undeclared tool/],
    [{...valid,toolCallId:'bad',toolName:'run_tools'},'tool-calls',/undeclared tool/],
    [{...valid,toolCallId:'bad',input:{code:'x',other:true}},'tool-calls',/unexpected argument fields/],
    [{...valid,toolCallId:'bad',input:{code:'x',data:{text:42}}},'tool-calls',/unexpected argument fields/],
    [{...valid,toolCallId:'bad',input:{}},'tool-calls',/requires a code string/],
    [{...valid},'tool-calls',/duplicate tool call ID/],
    [{...valid,toolCallId:'bad'},'length',/reached its output limit/]
  ]
  for(const [bad,finishReason,expected] of cases){
    let executed=0
    await assert.rejects(runCodeMode(req,16384,true,abort(),()=>{},async()=>{executed++;return null},async(_r,_s,_e,step)=>{
      step.complete({messages:[],calls:[valid,bad],finishReason})
    }),error=>expected.test(error.message)&&error.message.includes('No operation from this batch ran.'))
    assert.equal(executed,0)
  }
})

test('custom output allowance uses remaining model context rather than a 4096-token ceiling',async t=>{
  const root=await fixture(t)
  const [{runCodeMode},{streamCustomChat},{createWorkspaceRegistry}]=await Promise.all([loop,custom,registry])
  const {readFile}=require('node:fs/promises')
  const requests=[],estimates=[]
  const html='<!doctype html>\n<!-- literal \\n must stay literal -->\n'+Array.from({length:900},(_,i)=>'<p>Landing page section '+i+'</p>').join('\n')+'\n'
  const input={code:'return await '+patchCall(addPatch('landing.html',html))}
  const reg=createWorkspaceRegistry(async()=>root,undefined,{
    mode:'Full access',ask:async()=>{throw Error('Unexpected approval')},recycle:async()=>{},
    apply:async(prepared,s)=>{await prepared.apply(s);return {status:'applied',path:prepared.preview.path}}
  })
  const contextWindow=64000
  const transport=async(_url,init)=>{
    const body=JSON.parse(init.body),tokens=Math.ceil(init.body.length/4)
    requests.push({body,tokens})
    assert.ok(body.max_tokens>4096,'No artificial 4K ceiling')
    assert.ok(tokens+body.max_tokens+256<=contextWindow)
    assert.ok(contextWindow-(tokens+body.max_tokens+256)<=6,'All remaining context is available, apart from conservative field digits')
    if(requests.length===1)return customSSE([[{tool_calls:[{index:0,id:'landing',type:'function',function:{name:'exec',arguments:JSON.stringify(input)}}]}],[{},'tool_calls']])
    assert.match(body.messages.find(message=>message.role==='tool').content,/- status: "applied"/)
    return customSSE([[{content:'Created.'}],[{},'stop']])
  }
  await runCodeMode(req,contextWindow,true,abort(),event=>{if(event.type==='context')estimates.push(event.estimate)},reg.dispatch,(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step))
  assert.equal(requests.length,2)
  assert.ok(requests[1].body.max_tokens<requests[0].body.max_tokens,'Continuation accounts for the newly generated file content')
  const exactInputs=requests.map(r=>Math.ceil(JSON.stringify(r.body).length/4))
  assert.equal(estimates[0].usedTokens,exactInputs[0])
  assert.ok(estimates.some(e=>e.usedTokens===exactInputs[1]),'Continuation reconciles the exact serialized request, not a double count')
  assert.ok(estimates.at(-1).usedTokens>exactInputs[1],'Completed reply remains in the estimate')
  assert.equal(await readFile(path.join(root,'landing.html'),'utf8'),html)
})

test('Describe returns complete enabled terminal and Skills groups while workspace remains individual',async t=>{
  const root=await fixture(t)
  const {createWorkspaceRegistry}=await registry
  const {terminalContracts}=await import('../src/shared/builtinFunctions.ts')
  const {skillContracts}=await import('../src/shared/builtinFunctions.ts')
  const {formatToolResultMarkdown}=await import('../electron/ai/codeMode/resultMarkdown.ts')
  const receipts=[]
  const policy={mode:'Manual',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()}
  const {dispatch}=createWorkspaceRegistry(async()=>root,async receipt=>receipts.push(receipt),policy,8192,undefined,{manager:{},scope:{}},undefined,{})
  for(const group of [terminalContracts,skillContracts]){
    for(const contract of group){
      const result=await dispatch('describe',{name:contract.name},abort())
      assert.equal(result.kind,'tool-descriptions')
      assert.equal(result.category,contract.category)
      assert.deepEqual(result.tools.map(({kind,...entry})=>entry),group)
      assert.deepEqual(receipts.at(-1).entries,group)
      const markdown=formatToolResultMarkdown(JSON.stringify(result))
      assert.match(markdown,/now described/)
      for(const entry of group)assert.ok(markdown.includes(entry.example.code))
      assert.ok(!markdown.includes('inputSchema'))
    }
  }
  assert.equal((await dispatch('describe',{name:'read'},abort())).kind,'tool-description')
  const restricted=createWorkspaceRegistry(async()=>root,undefined,policy).dispatch
  for(const name of ['terminal','monitor','skill_list','skill_load'])assert.equal((await restricted('describe',{name},abort())).status,'error')
})

test('Describe accepts exact names with or without the tools prefix',async t=>{
  const root=await fixture(t)
  const {createWorkspaceRegistry}=await registry
  const {mcpFunctionName}=await import('../src/shared/mcpNames.ts')
  const name=mcpFunctionName('Example','read.file')
  const mcp={contracts:()=>[{name,category:'mcp',description:'Read remote file.',inputSchema:{type:'object'},example:{code:'return await tools.'+name+'({})'}}]}
  const policy={mode:'Manual',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()}
  const {dispatch}=createWorkspaceRegistry(async()=>root,undefined,policy,8192,undefined,{manager:{},scope:{}},mcp,{})
  for(const exact of ['read','create_file','terminal','monitor','skill_list',name]){
    const actual=await dispatch('describe',{name:exact},abort())
    assert.notEqual(actual.status,'error')
    assert.deepEqual(await dispatch('describe',{name:'tools.'+exact},abort()),actual)
  }
  for(const invalid of ['tools.tools.read','tools.unknown','tools.Read','tools.mcp.Missing.read']){
    assert.equal((await dispatch('describe',{name:invalid},abort())).status,'error')
  }
})

test('Describe accepts an array, returns each contract once, and keeps mixed MCP usage concise',async t=>{
  const root=await fixture(t)
  const [{createWorkspaceRegistry},{executeCodeMode},{mcpFunctionName},{formatToolResultMarkdown}]=await Promise.all([registry,executor,import('../src/shared/mcpNames.ts'),import('../electron/ai/codeMode/resultMarkdown.ts')])
  const remote=mcpFunctionName('Example','read.file')
  const bigA=mcpFunctionName('Example','large_a'),bigB=mcpFunctionName('Example','large_b')
  const mcpContract=(name,description)=>({name,category:'mcp',description,inputSchema:{type:'object'},example:{code:'return await tools.'+name+'({})'}})
  const mcp={contracts:()=>[mcpContract(remote,'Read remote file.'),mcpContract(bigA,'A'.repeat(9000)),mcpContract(bigB,'B'.repeat(9000))]}
  const policy={mode:'Manual',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()}
  const receipts=[]
  const {dispatch}=createWorkspaceRegistry(async()=>root,async receipt=>receipts.push(receipt),policy,8192,undefined,{manager:{},scope:{}},mcp,{})
  const names=['read','create_file','edit_file','terminal','tools.monitor','skill_list','search','delete',remote,'tools.read']
  const result=await executeCodeMode('return await tools.describe({name:'+JSON.stringify(names)+'})',dispatch,abort())
  assert.equal(result.kind,'tool-descriptions')
  assert.equal(result.category,'batch')
  const expected=['read','create_file','edit_file','terminal','monitor','terminal_input','terminate','skill_list','search','delete',remote]
  assert.deepEqual(result.tools.map(t=>t.name),expected)
  assert.ok(receipts.every(r=>r.kind==='discovery'))
  assert.deepEqual(receipts.map(r=>r.entries.map(t=>t.name)),[['read'],['create_file'],['edit_file'],['terminal','monitor','terminal_input','terminate'],['skill_list'],['search'],['delete'],[remote]])
  assert.deepEqual(receipts.flatMap(r=>r.entries.map(t=>t.name)),expected)
  const markdown=formatToolResultMarkdown(JSON.stringify(result))
  for(const tool of result.tools)assert.ok(markdown.includes(tool.usage??tool.example.code),tool.name)
  assert.doesNotMatch(markdown,/inputSchema|\{\s*"kind"/)
  assert.equal((await dispatch('describe',{name:'read'},abort())).kind,'tool-description')
  const before=receipts.filter(r=>r.kind==='discovery').length
  for(const invalid of [[],['read','unknown'],['read',null],Array(25).fill('read')]){
    assert.equal((await dispatch('describe',{name:invalid},abort())).status,'error')
  }
  const oversized=await executeCodeMode('return await tools.describe({name:'+JSON.stringify([bigA,bigB])+'})',dispatch,abort())
  assert.equal(oversized.status,'error')
  assert.match(oversized.message,/Describe fewer functions/)
  assert.equal(receipts.filter(r=>r.kind==='discovery').length,before,'No partial successful receipt for invalid or oversized batches')
})

test('legacy List discovery replays as exec without changing saved history',async()=>{
  const {materializeReadImages}=await import('../electron/ai/codeMode/visionTransport.ts')
  const old=[{role:'assistant',content:[{type:'tool-call',toolCallId:'old-list',toolName:'list',input:{query:'read'}}]},
    {role:'tool',content:[{type:'tool-result',toolCallId:'old-list',toolName:'list',output:{type:'text',value:JSON.stringify({kind:'tool-list',tools:[{name:'read',category:'workspace',description:'Read text, images or list directory entries by path.'}],nextCursor:null})}}]}]
  const copy=structuredClone(old)
  const {messages}=await materializeReadImages(old,true,undefined,abort())
  assert.deepEqual(old,copy)
  assert.equal(messages[0].content[0].toolName,'exec')
  assert.equal(messages[0].content[0].input.code,'return await tools.discover({"query":"read"})')
  assert.equal(messages[1].content[0].toolName,'exec')
  assert.match(messages[1].content[0].output.value,/read:/)
  assert.equal(messages[0].content[0].toolCallId,'old-list')
})
