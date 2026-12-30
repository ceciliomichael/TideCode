const test = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
const path = require('node:path')
const { mkdtemp, realpath, mkdir, writeFile, utimes, unlink, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context) } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !path.extname(specifier)) return next(specifier + '.ts', context)
    throw error
  }
} })

// Mock the remote inference only; use actual provider SDK, SQLite, guarded Read
// and Code Mode orchestration. Compare the actual provider-facing messages.
const stream = events => new Response(events.map(event => 'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
const code = JSON.stringify({code:'return await tools.read({path:"hello.txt"})'})
function compatible(round, model, tool) {
  const envelope={id:'response_'+round,model,object:'chat.completion.chunk',created:1}
  const delta=tool?{tool_calls:[{index:0,id:'call_'+round,type:'function',function:{name:'exec',arguments:code}}]}:{content:'Answer '+round}
  return stream([
    {...envelope,choices:[{index:0,delta:{reasoning_content:'Reason '+round},finish_reason:null}]},
    {...envelope,choices:[{index:0,delta,finish_reason:null}]},
    {...envelope,choices:[{index:0,delta:{},finish_reason:tool?'tool_calls':'stop'}],usage:{prompt_tokens:1000,completion_tokens:80,total_tokens:1080}}
  ])
}
function responses(round, model, tool) {
  const response={id:'resp_'+round,created_at:1,model}
  const reasoning={id:'rs_'+round,type:'reasoning',summary:[{type:'summary_text',text:'Reason '+round}],encrypted_content:'opaque-fixture-'+round}
  const events=[
    {type:'response.created',response},
    {type:'response.output_item.added',output_index:0,item:{...reasoning,summary:[]}},
    {type:'response.reasoning_summary_text.delta',item_id:reasoning.id,output_index:0,summary_index:0,delta:'Reason '+round},
    {type:'response.output_item.done',output_index:0,item:reasoning}
  ]
  if(tool){
    const item={type:'function_call',id:'fc_'+round,call_id:'call_'+round,name:'exec',arguments:code,status:'completed'}
    events.push({type:'response.output_item.added',output_index:1,item:{...item,arguments:''}},
      {type:'response.function_call_arguments.delta',item_id:item.id,output_index:1,delta:item.arguments},
      {type:'response.function_call_arguments.done',item_id:item.id,output_index:1,arguments:item.arguments},
      {type:'response.output_item.done',output_index:1,item})
  }else{
    const item={type:'message',id:'m_'+round,role:'assistant',status:'completed',content:[{type:'output_text',text:'Answer '+round,annotations:[]}]}
    events.push({type:'response.output_item.added',output_index:1,item:{...item,content:[],status:'in_progress'}},
      {type:'response.output_text.delta',item_id:item.id,output_index:1,delta:item.content[0].text},
      {type:'response.output_item.done',output_index:1,item})
  }
  events.push({type:'response.completed',response:{...response,usage:{input_tokens:1000,output_tokens:80,total_tokens:1080}}})
  return stream(events)
}
const messages = body => body.input??body.messages
function assertPrefix(previous,next,label) {
  assert.equal(JSON.stringify(next.tools),JSON.stringify(previous.tools),label+' tools')
  assert.equal(JSON.stringify(messages(next).slice(0,messages(previous).length)),JSON.stringify(messages(previous)),label+' exact message prefix')
}

for(const provider of ['deepseek','compatible','chatgpt'])test(provider+' preserves the wire prefix through tool loops, plain answers, reload, and instruction changes',async t=>{
  const [{ChatStore},{runCodeMode},{streamCustomChat},{streamChat},{WorkspaceInstructionCache},{listPreflight},{createWorkspaceRegistry},{parseDeepSeekModels}]=await Promise.all([
    import('../electron/chat/chatStore.ts'),import('../electron/ai/codeMode/loop.ts'),import('../electron/ai/providers/custom/client.ts'),
    import('../electron/ai/providers/chatgpt/client.ts'),import('../electron/ai/codeMode/workspaceInstructions.ts'),import('../electron/ai/codeMode/preflight.ts'),
    import('../electron/ai/codeMode/registry.ts'),import('../electron/ai/providers/deepseek/configuration.ts')
  ])
  const parent=await realpath(tmpdir()), scratch=await mkdtemp(path.join(parent,'tidecode-prefix-'))
  const home=path.join(scratch,'home'),root=path.join(scratch,'workspace'),agents=path.join(root,'AGENTS.md')
  await mkdir(home);await mkdir(root);await writeFile(path.join(root,'hello.txt'),'Hello '.repeat(700))
  await writeFile(agents,'FIRST RULE\n')
  let store=new ChatStore(home),cache=new WorkspaceInstructionCache()
  t.after(async()=>{await store.close();assert.equal(path.dirname(await realpath(scratch)),parent);assert.ok(path.basename(scratch).startsWith('tidecode-prefix-'));await rm(scratch,{recursive:true,force:true})})
  const signal=new AbortController().signal, deepseek=provider==='deepseek', openai=provider==='chatgpt'
  const model=deepseek?{...parseDeepSeekModels([{id:'deepseek-flash',effort:{supported_levels:['low','high','max'],default_level:'high'}}])[0],enabled:true}:
    {id:openai?'gpt-6.1-sol':'fixture-model',name:'Fixture',enabled:true,contextWindowTokens:65536,reasoning:{type:'effort',parameter:'reasoning_effort',efforts:'none, high',defaultValue:'high'}}
  const profile={id:'profile',name:'Fixture',baseURL:deepseek?'https://api.deepseek.com/v1':'http://localhost:1234/v1',apiKey:'fixture',discovery:'automatic',models:[model],...(deepseek?{preset:'deepseek'}:{})}
  const registry=createWorkspaceRegistry(async()=>root,undefined,{mode:'Manual',ask:async()=>assert.fail(),apply:async()=>assert.fail(),recycle:async()=>assert.fail()})
  const captures=[]
  let round=0
  const run=async(id,text,{tool=false,threadId='thread',approvalMode='Full access',replace,legacyCatalog=false}={})=>{
    const trace=[]
    const history=await store.begin({id,threadId,projectId:'project',title:'Fixture',profileId:profile.id,model:model.id,text,approvalMode,replace},signal,undefined,trace)
    const contracts=await listPreflight(registry.dispatch,false,signal)
    if(legacyCatalog){
      // Model already saw full Describe results in this older saved prefix.
      const {workspaceContracts}=await import('../src/shared/workspaceFunctions.ts')
      contracts.splice(0,contracts.length,...workspaceContracts.map(contract=>({toolName:'describe',input:{name:contract.name},result:{kind:'tool-description',...contract}})))
      contracts[0]={toolName:'describe',input:{name:'read'},result:{kind:'tool-description',name:'read',category:'workspace',description:'Read text or image; attachment aliases read-only.',parameters:{path:'string',startLine:'number?',lineCount:'number?'},result:'text,startLine,endLine,totalLines,revision,limited or image pixels + metadata; missing leaf: NOT_FOUND',example:{code:'return await tools.read({path:"src/index.ts"})'}}}
      contracts.splice(1,0,{toolName:'describe',input:{name:'dir'},result:{kind:'tool-description',name:'dir',category:'workspace',description:'List directory entries, not file contents. Use "." or "@workspace" for the project root, not "@".',parameters:{path:'string',limit:'number? (100/256 max)',cursor:'string?'},result:'entries:[{name,kind}],nextCursor(null at end)',example:{code:'return await tools.dir({path:"."})'}}})
    }
    const current=await store.prepareProviderPreflight(id,contracts,await cache.read(threadId,root,signal))
    trace.push(...current.update)
    let stepIndex=0,answer=''
    const send=(req,signal,emit,step)=>{
      const transport=async(_,init)=>{
        const body=JSON.parse(init.body)
        captures.push(body);round++;stepIndex++
        return openai?responses(round,model.id,tool&&stepIndex===1):compatible(round,model.id,tool&&stepIndex===1)
      }
      return openai?streamChat('fixture',req,signal,emit,transport,step):streamCustomChat(profile,model,req,signal,emit,transport,step)
    }
    const usage=await runCodeMode({id,profileId:profile.id,model:model.id,effort:deepseek?'medium':'high',messages:history,codeModeHistory:trace,codeModePreflight:current.initial},deepseek?1048576:65536,!openai,signal,event=>{if(event.type==='text')answer+=event.delta},registry.dispatch,send,actual=>store.saveProviderHistory(id,profile.id,actual),undefined,undefined,deepseek?{maxOutputTokens:model.maxOutputTokens,multipartToolImages:true}:undefined)
    await store.checkpoint(id,answer,'',2,null,{id,type:'completed',usage})
    return current
  }
  await run('one','Read hello',{tool:true,legacyCatalog:true})
  const changed=await run('two','Ordinary answer')
  assert.match(JSON.stringify(changed.update),/function contracts have changed/)
  assert.match(JSON.stringify(changed.update),/Read files, images or list directories/)
  assert.match(JSON.stringify(changed.update),/describe needed functions again/)
  assert.doesNotMatch(JSON.stringify(changed.update),/tools[.]dir|"name":"dir"/)
  assert.match(JSON.stringify(changed.initial),/tools[.]dir/)
  assertPrefix(captures[1],captures[2],provider+' old catalog prefix retained across removal')
  await store.close();store=new ChatStore(home);cache=new WorkspaceInstructionCache()
  const newer=new Date(Date.now()+3000);await utimes(agents,newer,newer)
  assert.deepEqual((await run('three','After reload',{approvalMode:'Approve for me'})).update,[])
  // A no-tool response contains real reasoning, which used to disappear in
  // ChatGPT/generic compatible history. It must now survive reload too.
  assert.match(JSON.stringify(messages(captures[3])),openai?/opaque-fixture-3/:/Reason 3/)
  await writeFile(agents,'SECOND RULE\n')
  const update=await run('four','After instruction edit')
  assert.match(JSON.stringify(update.update),/SECOND RULE/)
  assert.match(JSON.stringify(update.update),/earlier versions are superseded/i)
  assert.match(JSON.stringify(update.update),/Strictly follow.*workspace-specific instructions/)
  await unlink(agents)
  const remove=await run('five','After instruction removal')
  assert.match(JSON.stringify(remove.update),/no longer available/)
  await writeFile(agents,'THIRD RULE')
  await run('six','After adding instructions again')
  for(let i=1;i<captures.length;i++)assertPrefix(captures[i-1],captures[i],provider+' step '+i)
  const initial=JSON.stringify(messages(captures[0]))
  const last=JSON.stringify(messages(captures.at(-1)))
  assert.match(initial,/Root AGENTS[.]md instructions are available[.] Strictly follow/);assert.match(initial,/FIRST RULE/);assert.match(last,/FIRST RULE/);assert.match(last,/SECOND RULE/);assert.match(last,/THIRD RULE/)
  // Branching an earlier answer keeps only its historical instruction state,
  // then appends current AGENTS rather than copying future tool results.
  const branch=await store.branch('thread','three')
  const branchUpdate=await run('branched','Branch follow-up',{threadId:branch.id})
  assert.match(JSON.stringify(branchUpdate.update),/THIRD RULE/)
  const branchBody=captures.at(-1)
  assertPrefix(captures[3],branchBody,'branch retains original prefix')
  assert.doesNotMatch(JSON.stringify(messages(branchBody)),/SECOND RULE|After instruction removal/)
  // Replacing the final source turn removes its own appended checkpoint;
  // the new turn receives the actual latest file, without duplicated updates.
  await run('replacement','Replacement',{replace:{turnId:'six',expectedTailId:'six'}})
  const replay=JSON.stringify(messages(captures.at(-1)))
  assert.doesNotMatch(replay,/After adding instructions again/)
  assert.equal((replay.match(/THIRD RULE/g)||[]).length,1)
  // A genuinely empty initial file must not put AGENTS in any primer/preflight.
  await writeFile(agents,'')
  const empty=await run('empty-start','New empty workspace chat',{threadId:'empty-thread'})
  const emptyBody=captures.at(-1)
  assert.doesNotMatch(JSON.stringify(emptyBody),/AGENTS[.]md/i)
  assert.doesNotMatch(JSON.stringify(empty.initial),/AGENTS[.]md/i)
  await writeFile(agents,'NEW WORKSPACE RULE')
  const detected=await run('empty-populated','Later request',{threadId:'empty-thread'})
  assert.match(JSON.stringify(detected.update),/Strictly follow.*workspace-specific instructions/)
  assert.match(JSON.stringify(detected.update),/NEW WORKSPACE RULE/)
  assertPrefix(emptyBody,captures.at(-1),'first actual instruction appended at later turn')
  const unchanged=await run('empty-unchanged','Unchanged instructions',{threadId:'empty-thread'})
  assert.deepEqual(unchanged.update,[])
  assertPrefix(captures.at(-2),captures.at(-1),'unchanged instructions do not generate another notice')

})


// Use the real adapters: their HTTP framing and model metadata differ, so
// calibrate each fixture from the body that would actually go to transport.
for (const provider of ['compatible','deepseek','chatgpt']) test(provider+' compacts at the visible 16k threshold on a 32k window, not on UTF-8 bytes',async()=>{
  const [{runCodeMode},{streamCustomChat},{streamChat},{parseDeepSeekModels}]=await Promise.all([
    import('../electron/ai/codeMode/loop.ts'),import('../electron/ai/providers/custom/client.ts'),
    import('../electron/ai/providers/chatgpt/client.ts'),import('../electron/ai/providers/deepseek/configuration.ts')])
  const deepseek=provider==='deepseek', isCompatible=provider!=='chatgpt'
  const model=deepseek ? {...parseDeepSeekModels([{id:'deepseek-flash'}])[0],enabled:true} :
    {id:isCompatible?'saluki-fixture':'gpt-6.1-sol',enabled:true,contextWindowTokens:32000,reasoning:{type:'none'}}
  const profile={id:'profile',baseURL:deepseek?'https://api.deepseek.com/v1':'http://localhost:1234/v1',apiKey:'fixture',...(deepseek?{preset:'deepseek'}:{})}
  const user={role:'user',content:'Continue the task.'}
  const read=[{role:'assistant',content:[{type:'tool-call',toolCallId:'fixture-read',toolName:'exec',input:{code:'return await tools.read({path:"notes.txt"})'}}]},
    {role:'tool',content:[{type:'tool-result',toolCallId:'fixture-read',toolName:'exec',output:{type:'text',value:JSON.stringify({text:'日本語🌊'.repeat(500)})}}]}]
  const run=async(history,enabled=true,transportError=false,cached=false,summaryTool=false)=>{
    const events=[],sent=[],saves=[]
    let summaries=0
    const request={id:'threshold',profileId:'profile',model:model.id,messages:[user],codeModeHistory:history}
    const transport=async(_url,init)=>{
      sent.push(JSON.parse(init.body))
      if(transportError)return new Response(JSON.stringify({error:{code:'context_length_exceeded',message:'fixture secret',type:'invalid_request_error',param:null}}),{status:400,headers:{'content-type':'application/json'}})
      return isCompatible?compatible(sent.length,model.id,summaryTool&&sent.length===1):responses(sent.length,model.id,summaryTool&&sent.length===1)
    }
    const execute=()=>runCodeMode(request,32000,isCompatible,new AbortController().signal,e=>events.push(e),()=>assert.fail('No mutations'),
      (r,signal,emit,step)=>isCompatible?streamCustomChat(profile,model,r,signal,emit,transport,step):streamChat('fixture',r,signal,emit,transport,step),undefined,undefined,undefined,
      {compaction:{settings:{enabled,thresholdMode:'tokens',thresholdTokens:16000,thresholdPercent:80,retainTokens:5000,model:null},model:'summary',
        ...(cached?{reusePrefix:{}}:{}),summarize:async()=>{summaries++;return 'Verified handoff.'},save:async(...args)=>saves.push(args)}})
    if(transportError){await assert.rejects(execute(),e=>/provider.+context/i.test(e.message)&&!e.message.includes('fixture secret'));assert.equal(sent.length,1)}
    else if(summaryTool){await assert.rejects(execute(),/No summary tool operation ran/);assert.equal(saves.length,0)}
    else await execute()
    return {sent,saves,summaries,events}
  }
  const history=padding=>[{role:'user',content:'Earlier request.'},{role:'assistant',content:'Earlier response '+padding},...read,user]
  const baseline=await run(history(''),false)
  const bodyLength=JSON.stringify(baseline.sent[0]).length
  let after
  for(const target of [7843,8318,15999,16000]){
    const f=await run(history('x'.repeat(target*4-bodyLength)))
    const first=f.events.find(e=>e.type==='context').estimate
    assert.equal(first.usedTokens,target,'Visible estimate at the exact admission boundary')
    assert.equal(first.systemTokens+first.preflightTokens+first.conversationTokens,target)
    assert.equal(f.summaries,target===16000?1:0)
    assert.equal(f.sent.length,1,'Superseded requests never reach transport')
    assert.equal(f.saves.length,f.summaries)
    if(f.summaries){
      const [projected,,marker,estimate]=f.saves[0]
      assert.equal(marker.beforeTokens,16000)
      assert.equal(marker.afterTokens,estimate.usedTokens)
      assert.ok(marker.afterTokens<marker.beforeTokens)
      assert.deepEqual(projected.slice(-3),[...read,user],'Complete recent batch and exact current request')
      after=projected
    }
  }
  const continuation=await run([...after,{role:'assistant',content:'More evidence '.repeat(500)},user])
  assert.ok(continuation.events.find(e=>e.type==='context').estimate.usedTokens<16000)
  assert.equal(continuation.summaries,0,'Does not immediately compact again')
  await run([user],false,true)
  const large=history('x'.repeat(16000*4-bodyLength))
  const full=await run(large,false)
  const cached=await run(large,true,false,true)
  assert.equal(cached.summaries,0,'same model never receives a separate evidence task when full context fits')
  assert.equal(cached.sent.length,2)
  assertPrefix(full.sent[0],cached.sent[0],provider+' cached summary')
  assert.equal(full.sent[0].instructions,cached.sent[0].instructions)
  assert.equal(cached.sent[0].tool_choice,'none','tools disabled even while preserving schemas')
  assert.notEqual(cached.sent[1].tool_choice,'none','ordinary continuation keeps tool use')
  assert.match(JSON.stringify(messages(cached.sent[0]).at(-1)),/TideCode automatic context compaction/)
  assert.equal(cached.saves.length,1)
  assert.equal(cached.saves[0][2].summary,'Answer 1')
  assert.doesNotMatch(JSON.stringify(cached.sent[1]),/TideCode automatic context compaction/)
  assert.doesNotMatch(JSON.stringify(cached.saves[0][0]),/TideCode automatic context compaction/)
  assert.deepEqual(cached.saves[0][0].slice(-3),[...read,user])
  assert.equal(cached.events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'Answer 2','Summary is not streamed as normal answer')
  const activeBatch=[...large.slice(0,-3),user,...read]
  const activeFull=await run(activeBatch,false)
  const activeCached=await run(activeBatch,true,false,true)
  assertPrefix(activeFull.sent[0],activeCached.sent[0],provider+' cached summary at completed active tool boundary')
  assert.deepEqual(activeCached.saves[0][0].slice(-3),[user,...read])
  const secondHistory=[...cached.saves[0][0],{role:'assistant',content:'More completed work '+ 'z'.repeat(65000)},user]
  const secondFull=await run(secondHistory,false)
  const secondCached=await run(secondHistory,true,false,true)
  assertPrefix(secondFull.sent[0],secondCached.sent[0],provider+' repeated cached summary keeps prior handoff')
  assert.equal(secondCached.saves[0][0].filter(m=>m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('<conversation_summary>')).length,1)
  const blocked=await run(large,true,false,true,true)
  assert.equal(blocked.sent.length,1)
  assert.equal(blocked.saves.length,0)
  const overfull=await run(history('x'.repeat(31500*4-bodyLength)),true,false,true)
  assert.equal(overfull.summaries,1,'same model receives bounded evidence if full summary request cannot fit')
  assert.equal(overfull.sent.length,1)
})
