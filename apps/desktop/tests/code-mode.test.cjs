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
const loop = import('../electron/ai/codeMode/loop.ts')
const custom = import('../electron/ai/providers/custom/client.ts')
const chatgpt = import('../electron/ai/providers/chatgpt/client.ts')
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
  const result = await executeCodeMode('const a = await Promise.all([tools.list(),tools.describe({name:"read"})]); return {a,process:typeof process,require:typeof require,fetch:typeof fetch}', async (name,args) => {calls.push([name,args]); return {name}}, abort())
  assert.deepEqual(result,{a:[{name:'list'},{name:'describe'}],process:'undefined',require:'undefined',fetch:'undefined'})
  assert.equal(calls.length,2)
  const controller = new AbortController()
  const pending = executeCodeMode('while(true){}', async()=>null,controller.signal)
  setTimeout(()=>controller.abort(),50)
  await assert.rejects(pending)
})
test('discovery, bounded directory pages, scoped Read and Search, and traversal rejection', async t => {
  const root = await fixture(t)
  const dispatch = (await registry).createReadOnlyRegistry(async()=>root)
  assert.deepEqual((await dispatch('list',{},abort())).tools.map(t=>t.name),['read','search'])
  assert.equal((await dispatch('describe',{name:'patch'},abort())).status,'error')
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
  const first=await dispatch('read',{path:'src'},abort())
  const second=await dispatch('read',{path:'src',cursor:first.nextCursor},abort())
  assert.equal(first.entries.length,32);assert.equal(second.entries.length,4);assert.equal(second.nextCursor,null)
  assert.equal(new Set([...first.entries,...second.entries].map(e=>e.name)).size,36)
  const linked = path.join(root,'src','outside')
  try {
    await symlink(path.dirname(root),linked,'junction')
    assert.equal((await dispatch('read',{path:'src/outside'},abort())).status,'error')
  } catch (error) { if (error.code !== 'EPERM') throw error }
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
    assert.equal(body.tools.length,1);assert.equal(body.tools[0].function.name,'exec')
    if(requests.length===1) return customSSE([[{tool_calls:[{index:0,id:'call_fixture',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'const first = await tools.read({path:"src/theme.ts"}); const second = await tools.read({path:"src"}); return {first,second}'})}}]}],[{},'tool_calls']])
    assert.equal(body.messages.find(x=>x.role==='tool').tool_call_id,'call_fixture')
    assert.match(body.messages.find(x=>x.role==='tool').content,/contrast/)
    assert.deepEqual(receipts.map(receipt=>receipt.kind),['read','list'],'Both operations publish separate receipts before continuation')
    return customSSE([[{content:'The theme is contrast.'}],[{},'stop']])
  }
  await runCodeMode(req,4096,true,abort(),e=>events.push(e),async(...args)=>{assert.equal(receipts.length,invocations,'Previous receipt is published before the next sequential operation');assert.ok(events.some(event=>event.type==='working'),'Working notification precedes execution');invocations++;return dispatch(...args)},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step),async messages=>{persisted=messages.slice()})
  assert.equal(invocations,2);assert.equal(requests.length,2)
  assert.deepEqual(requests[0].messages[0],requests[1].messages[0])
  assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'The theme is contrast.')
  assert.equal(persisted.filter(m=>m.role==='tool').length,1)
})
test('plain text resembling a tool invocation executes nothing; too large request refused before transport', async () => {
  const [{runCodeMode},{streamCustomChat}] = await Promise.all([loop,custom])
  let calls=0,requests=0
  const transport=async()=>{requests++;return customSSE([[{content:'return await tools.read({path:"example"})'}],[{},'stop']])}
  await runCodeMode(req,4096,true,abort(),()=>{},async()=>{calls++;return null},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step))
  assert.equal(calls,0);assert.equal(requests,1)
  await assert.rejects(runCodeMode({...req,messages:[{role:'user',content:'x'.repeat(5000)}]},4096,true,abort(),()=>{},async()=>{calls++;return null},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step)),/context limit/)
  assert.equal(requests,1);assert.equal(calls,0)
})
test('ChatGPT Responses request has only exec declared and matched output; no private routes', async t => {
  const root=await fixture(t)
  const [{runCodeMode},{streamChat},{createReadOnlyRegistry}]=await Promise.all([loop,chatgpt,registry])
  const requests=[],events=[]
  const transport=async(url,init)=>{
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    const body=JSON.parse(init.body);requests.push(body)
    assert.equal(body.store,false);assert.equal(body.stream,true)
    assert.equal(body.tools.length,1);assert.equal(body.tools[0].name,'exec')
    const begin={type:'response.created',response:{id:'resp_test',created_at:1,model:'gpt-6.1-sol'}}
    const end={type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}
    let chunks
    if(requests.length===1) {
      const args=JSON.stringify({code:'return await tools.read({path:"src/theme.ts"})'})
      chunks=[begin,{type:'response.output_item.added',output_index:0,item:{type:'function_call',id:'fc_test',call_id:'call_fixture',name:'exec',arguments:'',status:'in_progress'}},
        {type:'response.function_call_arguments.delta',item_id:'fc_test',output_index:0,delta:args},
        {type:'response.function_call_arguments.done',item_id:'fc_test',output_index:0,arguments:args},
        {type:'response.output_item.done',output_index:0,item:{type:'function_call',id:'fc_test',call_id:'call_fixture',name:'exec',arguments:args,status:'completed'}},end]
    } else {
      const output=body.input.find(item=>item.type==='function_call_output')
      assert.equal(output.call_id,'call_fixture');assert.match(output.output,/contrast/)
      chunks=[begin,{type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'in_progress',content:[]}},
        {type:'response.output_text.delta',item_id:'msg_test',output_index:0,delta:'Contrast.'},
        {type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_test',role:'assistant',status:'completed',content:[{type:'output_text',text:'Contrast.',annotations:[]}]}},end]
    }
    return new Response(chunks.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
  }
  await runCodeMode({...req,model:'gpt-6.1-sol'},272000,false,abort(),e=>events.push(e),createReadOnlyRegistry(async()=>root),(r,s,e,step)=>streamChat('fake',r,s,e,transport,step))
  assert.equal(requests.length,2);assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'Contrast.')
})


test('continuation limit blocks the second outbound request and retains the completed tool pair', async () => {
  const [{runCodeMode},{streamCustomChat}] = await Promise.all([loop,custom])
  let requests=0,calls=0,persisted
  const transport=async()=>{requests++;return customSSE([[{tool_calls:[{index:0,id:'call_budget',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'return await tools.read({path:"large.txt"})'})}}]}],[{},'tool_calls']])}
  await assert.rejects(runCodeMode(req,4096,true,abort(),()=>{},async()=>{calls++;return {text:'x'.repeat(3500)}},(r,s,e,step)=>streamCustomChat(profile,model,r,s,e,transport,step),async messages=>{persisted=messages.slice()}),/context limit/)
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
