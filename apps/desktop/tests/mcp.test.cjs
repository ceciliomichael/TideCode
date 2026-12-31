const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {registerHooks}=require('node:module')
const {createServer}=require('node:http')
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){
    if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context)
    throw error
  }
}})
const abort=()=>new AbortController().signal
class MemoryStore {
  configs=[]
  async load(){return structuredClone(this.configs)}
  async save(configs){this.configs=structuredClone(configs)}
}
async function manager(t,store=new MemoryStore()){
  const {McpManager}=await import('../electron/mcp/manager.ts')
  const mcp=new McpManager(store);t.after(()=>mcp.close());await mcp.ready();return mcp
}
const local={name:'Fixture',type:'stdio',command:process.execPath,args:[path.join(__dirname,'fixtures','mcp-server.mjs'),'--stdio']}
test('MCP config import validates transports and never connects imported commands',async t=>{
  const {validateConfig,parseMcpJson}=await import('../electron/mcp/configuration.ts')
  assert.throws(()=>validateConfig({name:'Remote',url:'http://example.com/mcp'}),/HTTPS/)
  assert.throws(()=>validateConfig({name:'Remote',url:'https://user:secret@example.com/mcp'}),/credentials/)
  assert.throws(()=>validateConfig({name:'Remote',url:'https://example.com/mcp',headers:{Authorization:'x\ny'}}),/header/)
  assert.throws(()=>validateConfig({name:'Local',command:'node',args:'--help'}),/array/)
  assert.equal(parseMcpJson(JSON.stringify({mcpServers:{Remote:{url:'https://example.com/mcp',headers:{Authorization:'Bearer test'}}}}))[0].type,'streamable-http')
  const mcp=await manager(t)
  await mcp.importJson(JSON.stringify({mcpServers:{Fixture:{command:'must-not-run',args:[]}}}))
  assert.equal(mcp.state().servers[0].status,'disconnected')
  assert.equal(mcp.contracts().length,0)
  await assert.rejects(()=>mcp.save(local),/already exists/)
})
test('real stdio pagination, MCP discovery, guarded exec, persistence, cancellation and disconnect',async t=>{
  const store=new MemoryStore(),mcp=await manager(t,store)
  await mcp.save(local)
  const id=mcp.state().servers[0].id
  await mcp.connect(id)
  assert.equal(mcp.state().servers[0].status,'connected',JSON.stringify(mcp.state()))
  assert.equal(mcp.contracts().length,13)
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {executeCodeMode}=await import('../electron/ai/codeMode/executor.ts')
  const {DeferredOperation}=await import('../electron/ai/codeMode/approval.ts')
  const receipts=[],approvals=[]
  const policy={mode:'Full access',ask:async p=>{approvals.push(p);return false},apply:async()=>{throw Error('not a workspace change')},recycle:async()=>{}}
  const dispatch=createWorkspaceRegistry(async()=>null,async receipt=>receipts.push(receipt),policy,8192,undefined,undefined,mcp).dispatch
  const first=await dispatch('discover',{category:'mcp'},abort())
  assert.equal(first.tools.length,5);assert.ok(first.nextCursor)
  const second=await dispatch('discover',{category:'mcp',cursor:first.nextCursor,limit:10},abort())
  assert.equal(second.tools.length,8);assert.equal(second.nextCursor,null)
  const found=await dispatch('discover',{query:'lookup weather'},abort())
  const name=found.tools.find(item=>item.category==='mcp').name
  const described=await dispatch('describe',{name},abort())
  assert.equal(name,'mcp.Fixture.lookup_weather')
  assert.equal(described.name,name);assert.match(described.usage,/text \(required\): string[\s\S]*wait \(optional\): integer[\s\S]*return tools\.mcp\["Fixture"\]\["lookup_weather"\]/)
  assert.ok(!Object.hasOwn(described,'inputSchema')&&!Object.hasOwn(described,'example'))
  assert.ok(!Object.hasOwn(described,'server')&&!Object.hasOwn(described,'tool'),'No duplicate native identifiers in describe')
  const punctuation=mcp.contracts().find(item=>item.tool==='routes.check_subdomain').name
  assert.equal(punctuation,'mcp.Fixture["routes.check_subdomain"]')
  const punctuationResult=await executeCodeMode('return await tools.'+punctuation+'({text:"quoted"})',dispatch,abort())
  assert.equal(punctuationResult.content[0],'routes.check_subdomain:quoted')
  const beforeNamespace=receipts.length
  assert.deepEqual(await executeCodeMode('return await tools.mcp.Fixture',dispatch,abort()),{})
  assert.equal(receipts.length,beforeNamespace,'Namespace inspection never invokes native tools')
  const result=await executeCodeMode('return await tools.'+name+'({text:"hello"})',dispatch,abort())
  assert.deepEqual(result,{kind:'mcp',status:'ok',content:['lookup_weather:hello']})
  assert.equal(receipts.at(-1).kind,'mcp');assert.equal(approvals.length,0)
  const manual=createWorkspaceRegistry(async()=>null,undefined,{...policy,mode:'Manual'},8192,undefined,undefined,mcp).dispatch
  const denied=await executeCodeMode('return await tools.'+name+'({text:"do not send"})',manual,abort())
  assert.ok(denied instanceof DeferredOperation)
  assert.equal(denied.preview.kind,'mcp')
  assert.equal((await denied.complete(abort())).result.status,'denied')
  assert.equal(approvals.length,1)
  const allow=createWorkspaceRegistry(async()=>null,undefined,{...policy,mode:'Manual',ask:async()=>true},8192,undefined,undefined,mcp).dispatch
  const pending=await executeCodeMode('return await tools.'+name+'({text:"stale"})',allow,abort())
  await mcp.toggle(id,'lookup_weather',false)
  assert.equal((await pending.complete(abort())).result.status,'error')
  assert.equal((await dispatch('describe',{name},abort())).status,'error')
  assert.equal((await dispatch('discover',{category:'mcp',cursor:first.nextCursor},abort())).status,'error','Pages are invalidated if enabled results change')
  assert.equal((await executeCodeMode('return await tools.'+name+'({text:"blocked"})',dispatch,abort())).status,'error')
  assert.ok(store.configs[0].disabledTools.includes('lookup_weather'))
  assert.ok(!mcp.contracts().some(item=>item.name===name))
  await mcp.toggle(id,'lookup_weather',true)
  const controller=new AbortController()
  const call=executeCodeMode('return await tools.'+name+'({text:"slow",wait:10000})',dispatch,controller.signal)
  setTimeout(()=>controller.abort(),250)
  await assert.rejects(call)
  await mcp.refresh(id)
  assert.equal(mcp.contracts().length,13)
  const before=await executeCodeMode('return await tools.'+name+'({text:"long",wait:8100})',dispatch,abort())
  assert.equal(before.content[0],'lookup_weather:long','slow external tools are not subject to the 8-second guest-only deadline')
  await mcp.toggle(id,'lookup_weather',false)
  await mcp.close()
  const restored=await manager(t,store)
  await restored.autoConnect()
  assert.equal(restored.state().servers[0].status,'connected')
  assert.equal(restored.contracts().length,12)
  await restored.disconnect(id)
  assert.equal(restored.contracts().length,0)
  assert.equal(restored.state().servers[0].status,'disconnected')
  await restored.remove(id)
  assert.equal(restored.state().servers.length,0)
})
test('real Streamable HTTP endpoint with authorization header and no credential exposure',async t=>{
  const {respond}=await import('./fixtures/mcp-server.mjs')
  let calls=0,auth=0
  const server=createServer(async(req,res)=>{
    if(req.headers.authorization!=='Bearer fixture-secret'){res.writeHead(401).end();return}
    auth++
    if(req.method!=='POST'){res.writeHead(405).end();return}
    let input='';for await(const chunk of req)input+=chunk
    const request=JSON.parse(input)
    if(request.method==='tools/call')calls++
    const response=await respond(request)
    if(!response){res.writeHead(202).end();return}
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(response))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.closeAllConnections();server.close()})
  const mcp=await manager(t)
  await mcp.save({name:'Remote fixture',type:'streamable-http',url:'http://127.0.0.1:'+server.address().port+'/mcp',headers:{Authorization:'Bearer fixture-secret'}})
  const id=mcp.state().servers[0].id
  await mcp.connect(id)
  assert.equal(mcp.state().servers[0].status,'connected',JSON.stringify(mcp.state()))
  assert.equal(mcp.contracts().length,13)
  assert.ok(!JSON.stringify(mcp.state()).includes('fixture-secret'))
  const name=mcp.contracts()[0].name
  const result=await mcp.call(name,{text:'remote'},abort())
  assert.equal(result.content[0],'lookup_weather:remote')
  assert.equal(name,'mcp["Remote fixture"].lookup_weather')
  const duplicate=await mcp.call(name,{text:'duplicate'},abort())
  assert.deepEqual(duplicate.structuredContent,{answer:42})
  assert.deepEqual(duplicate.content,['Additional note'])
  assert.equal(calls,2);assert.ok(auth>=5)
  await mcp.disconnect(id)
  await assert.rejects(()=>mcp.call(name,{text:'blocked'},abort()),/unavailable/)
  assert.equal(calls,2)
})

test('MCP notifications refresh catalog, image output uses immutable vision history and large text is useful',async t=>{
  const {createHash}=require('node:crypto')
  const mcp=await manager(t)
  await mcp.save(local);await mcp.connect(mcp.state().servers[0].id)
  const name=mcp.contracts()[0].name
  const changed=await mcp.call(name,{text:'catalog-changed'},abort())
  assert.equal(changed.status,'ok')
  for(let tries=0;tries<40&&mcp.contracts().length!==14;tries++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.equal(mcp.contracts().length,14)
  const large=await mcp.call(name,{text:'large'},abort())
  assert.equal(large.limited,true)
  assert.ok(large.content[0].length>10000&&large.content[0].length<20000)
  const {createWorkspaceRegistry}=await import('../electron/ai/codeMode/registry.ts')
  const {runCodeMode}=await import('./legacy-code-mode-fixture.mjs')
  const receipts=[],snapshots=new Map()
  const dispatch=createWorkspaceRegistry(async()=>null,async receipt=>receipts.push(receipt),{mode:'Full access',ask:async()=>false,apply:async()=>{},recycle:async()=>{}},8192,undefined,undefined,mcp).dispatch
  let calls=0,saved
  const request={id:'mcp-vision',messages:[{role:'user',content:'inspect the image'}]}
  const storage={
    saveImage:async(bytes,mediaType)=>{const id=createHash('sha256').update(bytes).digest('hex')+'.png';snapshots.set(id,{bytes,mediaType});return id},
    readImage:async id=>snapshots.get(id),
  }
  await runCodeMode(request,32768,true,abort(),()=>{},dispatch,async(_request,_signal,_emit,step)=>{
    if(calls++===0){
      const input={code:'return await tools.'+name+'({text:"image"})'}
      const call={type:'tool-call',toolCallId:'mcp-call',toolName:'exec',input}
      step.complete({messages:[{role:'assistant',content:[call]}],calls:[call],finishReason:'tool-calls'})
    }else{
      assert.equal(step.imageCount,1)
      assert.ok(step.messages.some(message=>message.role==='user'&&Array.isArray(message.content)&&message.content.some(part=>part.type==='file')))
      step.complete({messages:[{role:'assistant',content:'Observed image.'}],calls:[],finishReason:'stop'})
    }
  },async messages=>{saved=structuredClone(messages)},undefined,storage)
  assert.equal(snapshots.size,1)
  assert.ok(JSON.stringify(saved).includes('readImages'))
  assert.ok(!JSON.stringify(saved).includes('iVBORw0KGgo'))
  assert.ok(!JSON.stringify(receipts).includes('iVBORw0KGgo'))
  assert.equal(receipts.at(-1).kind,'mcp')
})

test('simple startup command preserves quoted Windows paths, literal arguments and exact round-trips',async()=>{
  const {parseLaunchCommand,formatLaunchCommand}=await import('../src/shared/mcpSetup.ts')
  assert.deepEqual(parseLaunchCommand('npx -y @example/server'),{command:'npx',args:['-y','@example/server']})
  assert.deepEqual(parseLaunchCommand('"C:\\Program Files\\node.exe" "C:\\my project\\server.js" --stdio'),{command:'C:\\Program Files\\node.exe',args:['C:\\my project\\server.js','--stdio']})
  assert.deepEqual(parseLaunchCommand("uvx --from 'package name' run"),{command:'uvx',args:['--from','package name','run']})
  const args=['','a b','spaces with a trailing slash\\','quote " here','a\\\"b',"O'Neil",'&','hello\nworld','C:\\new\\file']
  assert.deepEqual(parseLaunchCommand(formatLaunchCommand('node',args)),{command:'node',args})
  assert.throws(()=>parseLaunchCommand('node "incomplete'),/Close the quoted/)
  assert.throws(()=>parseLaunchCommand('node a | echo b'),/without shell/)
})

test('MCP names are unambiguous and JavaScript protocol properties are escaped',async()=>{
  const {mcpFunctionName,isMcpFunctionName}=await import('../src/shared/mcpNames.ts')
  assert.equal(mcpFunctionName('routegate','routes_list'),'mcp.routegate.routes_list')
  assert.equal(mcpFunctionName('routegate','routes.list'),'mcp.routegate["routes.list"]')
  assert.notEqual(mcpFunctionName('a.b','c'),mcpFunctionName('a','b.c'))
  assert.notEqual(mcpFunctionName('a','then'),mcpFunctionName('a','$then'))
  assert.equal(mcpFunctionName('then','toJSON'),'mcp.$then.$toJSON')
  assert.equal(isMcpFunctionName('mcp_routegate_routes_list_0b8b6a975d'),false)
})
