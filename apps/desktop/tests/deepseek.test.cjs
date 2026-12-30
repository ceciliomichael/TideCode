const test=require('node:test')
const assert=require('node:assert/strict')
const {registerHooks}=require('node:module')
const path=require('node:path')
const {createHash}=require('node:crypto')
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){
    if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context)
    throw error
  }
}})
const base='https://api.deepseek.com/v1'
const reasoningMetadata={supported_levels:['minimal','low','medium','high','xhigh','max','ultra'],default_level:'high'}
const rows=[
  {id:'deepseek-flash',name:'DeepSeek-V4.1-Flash',context_window:1048576,max_output_tokens:393216,input_modalities:['text','image'],output_modalities:['text'],effort:reasoningMetadata},
  {id:'deepseek-v4-pro',name:'DeepSeek-V4-Pro',context_window:1048576,max_output_tokens:393216,input_modalities:['text'],output_modalities:['text'],effort:reasoningMetadata},
  {id:'deepseek-reasoner'}, {id:'deepseek-v4-flash'}, {id:'unknown'}, {id:'bad',context_window:-1}
]
const signal=()=>new AbortController().signal
const meta=import('../electron/ai/providers/deepseek/configuration.ts')
const custom=import('../electron/ai/providers/custom/client.ts')
const config=import('../electron/ai/providers/custom/configuration.ts')
const mode=import('../electron/ai/codeMode/loop.ts')
async function fixture(){
  const {parseDeepSeekModels}=await meta
  const models=parseDeepSeekModels(rows).map(model=>({...model,enabled:true}))
  return {id:'deepseek-fixture',preset:'deepseek',name:'DeepSeek',baseURL:base,apiKey:'fixture-key',discovery:'automatic',models}
}
const template=(profile,effort='medium',message='Read workspace')=>({id:'deepseek-run',model:profile.models[0].id,profileId:profile.id,effort,messages:[{role:'user',content:message}]})
const response=(chunks,model='deepseek-flash')=>new Response(chunks.map(([delta,finish_reason,usage])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}],...(usage?{usage}:{})})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
const call=(id,code)=>({tool_calls:[{index:0,id,type:'function',function:{name:'exec',arguments:JSON.stringify({code})}}]})

test('official catalog metadata, canonical effort mapping, fixed endpoint and protected key',async()=>{
  const [{parseDeepSeekModels,deepSeekBody},{discoverCustomModels},{validateCustomInput,publicModel,publicProvider,migrateDeepSeekProfile}]=await Promise.all([meta,custom,config])
  const profile=await fixture()
  assert.deepEqual(profile.models.map(m=>m.id),['deepseek-flash','deepseek-v4-pro'])
  const previous={...profile,baseURL:'https://api.deepseek.com'}
  assert.deepEqual(migrateDeepSeekProfile(previous),profile)
  const generic={...previous,preset:undefined};assert.equal(migrateDeepSeekProfile(generic),generic)
  const untrusted={...profile,baseURL:'https://evil.example'};assert.equal(migrateDeepSeekProfile(untrusted),untrusted)
  assert.equal(profile.models[0].contextWindowTokens,1048576)
  assert.equal(profile.models[0].maxOutputTokens,393216)
  assert.equal(profile.models[0].supportsImage,true);assert.equal(profile.models[1].supportsImage,false)
  for(const model of profile.models){
    assert.deepEqual(publicModel(profile,model).efforts,['none','low','medium','max'])
    assert.equal(publicModel(profile,model).defaultEffort,'medium')
  }
  for(const [effort,wire] of [['none',undefined],['low','low'],['medium','high'],['max','max']]){
    const body=deepSeekBody({messages:[],tools:[]},profile.models[0],effort)
    assert.equal(body.thinking.type,effort==='none'?'disabled':'enabled')
    assert.equal(body.reasoning_effort,wire)
  }
  assert.throws(()=>deepSeekBody({},profile.models[0],'high'),/supported/)
  assert.deepEqual(parseDeepSeekModels([{id:'deepseek-flash',effort:{supported_levels:['max'],default_level:'max'}}])[0].reasoning.efforts,'none, max')
  assert.throws(()=>validateCustomInput({preset:'deepseek',name:'DeepSeek',baseURL:'https://evil.example',apiKey:'a',discovery:'automatic',models:[]}),/official endpoint/)
  const discovered=await discoverCustomModels(base,'fixture-key',async(url,init)=>{
    assert.equal(url,base+'/models')
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-key')
    assert.equal(init.redirect,'error')
    return new Response(JSON.stringify({data:rows}))
  },signal(),'deepseek')
  assert.deepEqual(discovered.map(m=>m.id),profile.models.map(m=>m.id))
  assert.ok(!JSON.stringify(publicProvider(profile)).includes('fixture-key'))
  await assert.rejects(discoverCustomModels(base,'',()=>assert.fail('No anonymous connection'),signal(),'deepseek'),/API key/)
})

test('native reasoning payloads, complete Code Mode continuations and reasoning replay across turns',async()=>{
  const [{streamCustomChat},{runCodeMode}]=await Promise.all([custom,mode])
  const profile=await fixture(),model=profile.models[0]
  const captures=[],emitted=[],saved=[],dispatches=[]
  const stream=(req,abort,emit,step)=>streamCustomChat(profile,model,req,abort,emit,async(url,init)=>{
    assert.equal(String(url),base+'/chat/completions')
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-key')
    assert.equal(init.redirect,'error')
    const body=JSON.parse(init.body);captures.push(body)
    assert.deepEqual(body.tools.map(tool=>tool.function.name),['exec','list','describe'])
    assert.equal(body.max_tokens,393216)
    assert.equal(body.reasoning_effort,'high')
    assert.deepEqual(body.thinking,{type:'enabled'})
    assert.ok(body.messages.filter(m=>m.role==='assistant').every(m=>typeof m.reasoning_content==='string'))
    const count=captures.length
    if(count===1)return response([[{reasoning_content:'Reason one.'},null],[call('call-one','return await tools.read({path:"hello.txt"})'),null],[{},'tool_calls',{prompt_tokens:10,completion_tokens:3,total_tokens:13}]])
    if(count===2){
      assert.equal(body.messages.find(m=>m.tool_calls?.[0]?.id==='call-one').reasoning_content,'Reason one.')
      assert.equal(body.messages.find(m=>m.tool_call_id==='call-one').content,'"hello"')
      return response([[{reasoning_content:'Reason two.'},null],[{content:'Finished.'},null],[{},'stop',{prompt_tokens:18,completion_tokens:4,total_tokens:22}]])
    }
    if(count===3){
      assert.ok(body.messages.some(m=>m.reasoning_content==='Reason two.'&&m.content==='Finished.'))
      return response([[{reasoning_content:'No-tool reasoning.'},null],[{content:'Answer.'},null],[{},'stop',{prompt_tokens:22,completion_tokens:5,total_tokens:27}]])
    }
    assert.ok(body.messages.some(m=>m.reasoning_content==='No-tool reasoning.'&&m.content==='Answer.'))
    return response([[{reasoning_content:'Last reasoning.'},null],[{content:'Complete.'},null],[{},'stop',{prompt_tokens:30,completion_tokens:5,total_tokens:35}]])
  },step)
  const {preflightMessages}=await import('../electron/ai/codeMode/preflight.ts')
  const preflight=preflightMessages([{toolName:'describe',input:{name:'read'},result:{kind:'test'}}])
  const req=template(profile)
  const options={maxOutputTokens:model.maxOutputTokens,multipartToolImages:true}
  const run=async(request)=>runCodeMode({...request,codeModePreflight:preflight},model.contextWindowTokens,true,signal(),e=>emitted.push(e),async(name,args)=>{dispatches.push([name,args]);return 'hello'},stream,async trace=>saved.push(structuredClone(trace)),undefined,undefined,options)
  assert.deepEqual(await run(req),{inputTokens:18,outputTokens:4})
  assert.deepEqual(dispatches,[['read',{path:'hello.txt'}]])
  assert.ok(emitted.some(e=>e.type==='reasoning'&&e.delta.includes('Reason')))
  const firstTrace=saved.at(-1)
  const secondReq={...req,id:'second',codeModeHistory:[...req.messages,...firstTrace,{role:'user',content:'Question two'}]}
  const startSave=saved.length
  await run(secondReq)
  assert.equal(saved.length,startSave+1,'No-tool reasoning must be durably recorded')
  await run({...req,id:'third',codeModeHistory:[...secondReq.codeModeHistory,...saved.at(-1),{role:'user',content:'Question three'}]})
  assert.equal(captures.length,4)
})

test('all four modes pass through actual SDK, task model and no-thinking mode',async()=>{
  const {streamCustomChat}=await custom
  const profile=await fixture()
  for(const [effort,wire] of [['none',undefined],['low','low'],['medium','high'],['max','max']]){
    const model=profile.models[1]
    let captured
    const result=await streamCustomChat(profile,model,{...template(profile,effort),model:model.id,task:true,taskOutputTokens:8192},signal(),()=>{},async(url,init)=>{
      captured=JSON.parse(init.body)
      return response([[{content:'feat: update file\n\n- Improve the UI.'},null],[{},'stop',{prompt_tokens:20,completion_tokens:10,total_tokens:30}]],model.id)
    })
    assert.equal(captured.reasoning_effort,wire)
    assert.equal(captured.thinking.type,effort==='none'?'disabled':'enabled')
    assert.equal(captured.max_tokens,8192)
    assert.deepEqual(result,{inputTokens:20,outputTokens:10})
  }
})

test('DeepSeek Flash receives actual image inside matching tool result and Pro rejects unsupported input before transmission',async()=>{
  const [{streamCustomChat},{runCodeMode}]=await Promise.all([custom,mode])
  const {ImageRead}=await import('../electron/ai/codeMode/imageRead.ts')
  const profile=await fixture(),bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRaoAAAAASUVORK5CYII=','base64')
  const snapshots=new Map(),storage={
    saveImage:async(bytes,mime)=>{const id=createHash('sha256').update(bytes).digest('hex')+'.png';snapshots.set(id,{bytes,mediaType:mime});return id},
    readImage:async id=>snapshots.get(id)
  }
  const captures=[]
  const model=profile.models[0]
  const stream=(req,abort,emit,step)=>streamCustomChat(profile,model,req,abort,emit,async(url,init)=>{
    const body=JSON.parse(init.body);captures.push(body)
    if(captures.length===1)return response([[call('image-call','return await tools.read({path:"photo.png"})'),null],[{},'tool_calls']])
    const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='image-call')
    assert.ok(Array.isArray(result.content))
    assert.equal(result.content.find(part=>part.type==='image_url').image_url.url,'data:image/png;base64,'+bytes.toString('base64'))
    assert.ok(!body.messages.filter(m=>m.role==='user').some(m=>JSON.stringify(m).includes('data:image')))
    return response([[{content:'Seen.'},null],[{},'stop']])
  },step)
  await runCodeMode(template(profile,'none'),model.contextWindowTokens,true,signal(),()=>{},async()=>new ImageRead('photo.png',bytes,'image/png'),stream,undefined,undefined,storage,{multipartToolImages:true,maxOutputTokens:model.maxOutputTokens})
  assert.equal(captures.length,2)
  await assert.rejects(streamCustomChat(profile,profile.models[1],{...template(profile),model:'deepseek-v4-pro'},signal(),()=>{},()=>assert.fail('No pixels sent to Pro'),{imageCount:1,messages:[],admit:async body=>body,complete:()=>{}}),/does not accept images/)
})


test('official provider HTTP errors are useful without exposing remote bodies or credentials',async()=>{
  const {streamCustomChat}=await custom
  const profile=await fixture(),model=profile.models[0]
  for(const [status,expected] of [[401,/API key/],[402,/balance is insufficient/],[429,/rate limit/],[503,/temporarily unavailable/]]){
    await assert.rejects(streamCustomChat(profile,model,template(profile),signal(),()=>{},async()=>new Response('secret provider body', {status})),error=>{
      assert.match(error.message,expected);assert.doesNotMatch(error.message,/secret provider body|fixture-key/);return true
    })
  }
})
