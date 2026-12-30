const {app,BrowserWindow,dialog}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')
delete process.env.VITE_DEV_SERVER_URL
const tmp=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(tmp,'tidecode-context-compact-'))
const home=path.join(root,'home'),profile=path.join(root,'profile'),project=path.join(root,'project')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
fs.writeFileSync(path.join(project,'AGENTS.md'),'Keep the project testable. Do not overwrite user work.')
fs.writeFileSync(path.join(project,'large.txt'),Array.from({length:100},(_,i)=>`Line ${i}: exact fixture contents ${'v'.repeat(73)}`).join('\n'))
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
// The optional DeepSeek path exercises its real request transformation without
// network access, including genuine reasoning replay across compaction/reload.
const deepSeek=process.argv.includes('--deepseek'),sameModel=process.argv.includes('--same-model')
const mainUrl=deepSeek?'https://api.deepseek.com/v1/chat/completions':'http://127.0.0.1:18441/v1/chat/completions'
const mainModel=deepSeek?'deepseek-flash':'main-fixture',summaryUrl='http://127.0.0.1:18442/v1/chat/completions'
const recentPrompt='Remember the recent detail.',recentAnswer='Recent exact detail.',recentReasoning='A distinct no-tool thought.\nKeep the precise detail.'
const taskReasoning='Need to read the file.\nVerify the exact contents.'
const taskRequest=deepSeek?3:2,compactedRequest=taskRequest+1
const captures=[],summaries=[]
const prior='Original history marker: '+('old evidence '.repeat(300))
const user='Inspect large.txt, retain my exact request, and report the result.'
const handoff='Goal: respect earlier conversation. Completed: previous context read. Pending: finish the current inspection from its actual tool result.'
let releaseSummary
const encode=(model,chunks)=>new TextEncoder().encode(chunks.map(([delta,finish_reason])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}]})+'\n\n').join('')+'data: [DONE]\n\n')
const response=(model,chunks)=>new Response(encode(model,chunks),{headers:{'content-type':'text/event-stream'}})
global.fetch=async(input,init)=>{
  const url=String(input)
  assert.equal(init.redirect,'error')
  if(deepSeek&&url==='https://api.deepseek.com/v1/models'){
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-key')
    return new Response(JSON.stringify({data:[{id:mainModel,context_window:65536,max_output_tokens:32768,effort:{supported_levels:['low','high','max'],default_level:'high'}}]}))
  }
  const body=JSON.parse(init.body)
  if(url===summaryUrl){
    assert.ok(!sameModel,'Same-model summary must not use the separate provider')
    assert.equal(body.model,'summary-fixture')
    assert.ok(!body.tools||body.tools.length===0,'Separate summary provider receives no tool schema')
    assert.match(JSON.stringify(body.messages),/Original history marker/)
    summaries.push(body)
    return new Response(new ReadableStream({start(controller){releaseSummary=()=>{controller.enqueue(encode(body.model,[[{content:handoff},null],[{},'stop']]));controller.close()}}}),{headers:{'content-type':'text/event-stream'}})
  }
  assert.equal(url,mainUrl,'No actual provider network traffic')
  assert.equal(body.model,mainModel);assert.deepEqual(body.tools.map(tool=>tool.function.name),['exec','list','describe'])
  if(sameModel&&String(body.messages.at(-1)?.content).includes('Please pause the current task and summarize our conversation')){
    assert.equal(captures.length,taskRequest)
    const previous=captures.at(-1)
    assert.deepEqual(body.tools,previous.tools)
    assert.deepEqual(body.messages.slice(0,previous.messages.length),previous.messages,'Exact cached summary prefix at completed read boundary')
    assert.ok(body.messages.some(m=>m.tool_call_id==='retained-read'))
    summaries.push(body)
    return new Response(new ReadableStream({start(controller){releaseSummary=()=>{controller.enqueue(encode(body.model,[[{content:handoff},null],[{},'stop']]));controller.close()}}}),{headers:{'content-type':'text/event-stream'}})
  }
  captures.push(body)
  if(deepSeek){
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-key')
    assert.deepEqual(body.thinking,{type:'enabled'})
    assert.equal(body.reasoning_effort,'high')
    assert.ok(body.messages.filter(m=>m.role==='assistant').every(m=>typeof m.reasoning_content==='string'))
  }
  if(captures.length===1)return response(body.model,[[{content:prior},null],[{},'stop']])
  if(deepSeek&&captures.length===2)return response(body.model,[[{reasoning_content:recentReasoning},null],[{content:recentAnswer},null],[{},'stop']])
  if(deepSeek&&captures.length===compactedRequest+1){
    const previous=captures[compactedRequest-1]
    assert.deepEqual(body.tools,previous.tools,'Stable tool schemas after reload')
    assert.deepEqual(body.messages.slice(0,previous.messages.length),previous.messages,'Exact compacted wire prefix after reload')
    assert.ok(body.messages.some(m=>m.content==='Inspection complete.'&&m.reasoning_content==='Continue from the actual read.'))
    assert.equal(summaries.length,1,'No repeated summary or prefix rewrite')
    return response(body.model,[[{content:'Follow-up complete.'},null],[{},'stop']])
  }
  if(captures.length===taskRequest){
    assert.ok(body.messages.some(m=>m.role==='user'&&m.content===user))
    assert.doesNotMatch(JSON.stringify(body.messages),/<conversation_summary>/)
    return response(body.model,[[{reasoning_content:deepSeek?taskReasoning:'Need to read the file.'},null],[{tool_calls:[{index:0,id:'retained-read',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'return await tools.read({path:"large.txt",lineCount:100})'})}}]},null],[{},'tool_calls']])
  }
  assert.equal(captures.length,compactedRequest,'Exactly one continuation')
  assert.equal(summaries.length,1,'Summary provider used before continuation')
  assert.ok(body.messages.some(m=>m.role==='user'&&String(m.content).includes('<conversation_summary>')),'App-authored summary present')
  assert.ok(body.messages.some(m=>m.role==='user'&&m.content===user),'Current user request retained exactly')
  assert.equal(body.messages.filter(m=>m.role==='user'&&m.content===user).length,1)
  assert.match(JSON.stringify(body.messages),/retained-read/)
  if(deepSeek){
    const priorReply=body.messages.find(m=>m.content===recentAnswer)
    assert.equal(priorReply?.reasoning_content,recentReasoning,'Retained no-tool reasoning is exact')
    assert.deepEqual(priorReply,captures[taskRequest-1].messages.find(m=>m.content===recentAnswer))
    const assistant=body.messages.find(m=>m.tool_calls?.some(c=>c.id==='retained-read'))
    assert.equal(assistant?.reasoning_content,taskReasoning,'Latest tool-call reasoning is exact')
    assert.equal(assistant.tool_calls[0].id,'retained-read')
    assert.equal(body.messages.filter(m=>m.tool_call_id==='retained-read').length,1)
    assert.ok(body.messages.indexOf(priorReply)<body.messages.findIndex(m=>m.content===user))
    assert.ok(body.messages.indexOf(assistant)<body.messages.findIndex(m=>m.tool_call_id==='retained-read'))
  }
  assert.match(body.messages.find(m=>m.tool_call_id==='retained-read').content,/exact fixture contents/)
  assert.doesNotMatch(JSON.stringify(body.messages),/old evidence old evidence old evidence/,'Old large response compacted')
  // System + primer + initial preflight remain byte-identical.
  const before=captures[taskRequest-1].messages,anchor=before.findIndex(m=>m.role==='user'&&m.content==='Earlier task')
  assert.ok(anchor>1)
  assert.deepEqual(body.messages.slice(0,anchor),before.slice(0,anchor))
  return response(body.model,[[{reasoning_content:'Continue from the actual read.'},null],[{content:'Inspection complete.'},null],[{},'stop']])
}
async function until(fn,label){const end=performance.now()+30000;while(performance.now()<end){const value=await fn();if(value)return value;await wait(60)}throw Error('Timed out: '+label)}
app.once('quit',()=>{try{const target=fs.realpathSync(root);if(path.dirname(target)===tmp&&path.basename(target).startsWith('tidecode-context-compact-'))fs.rmSync(target,{recursive:true,force:true})}catch{}})
app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const click=(selector,text)=>until(()=>js((selector,text)=>{const node=[...document.querySelectorAll(selector)].find(n=>n.getClientRects().length&&!n.disabled&&(!text||n.textContent.trim()===text));if(!node)return false;node.click();return true},selector,text),text??selector)
  const label=name=>click('button[aria-label="'+name+'"]')
  const fill=(value)=>until(()=>js(value=>{const n=[...document.querySelectorAll('textarea[aria-label="Message"]')].find(n=>n.getClientRects().length&&!n.disabled);if(!n)return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));return true},value),'composer')
  await until(()=>js(()=>!!window.tidecodeAi),'bridge')
  const setup=await js(async(deepSeek,mainModel,sameModel)=>{
    if(deepSeek){
      const saved=await window.tidecodeAi.saveCustomProvider({preset:'deepseek',name:'DeepSeek',baseURL:'https://api.deepseek.com/v1',apiKey:'fixture-key',discovery:'automatic',models:[]})
      if(!saved.ok)throw Error(saved.message)
    }
    const providers=[['Summary fixture','http://127.0.0.1:18442/v1','summary-fixture']]
    if(!deepSeek)providers.unshift(['Main fixture','http://127.0.0.1:18441/v1','main-fixture'])
    for(const [name,baseURL,model] of providers){
      const saved=await window.tidecodeAi.saveCustomProvider({name,baseURL,apiKey:'',discovery:'manual',models:[model]})
      if(!saved.ok)throw Error(saved.message)
    }
    const state=(await window.tidecodeAi.state()).value
    const main=state.customProviders.find(p=>deepSeek?p.preset==='deepseek':p.name==='Main fixture'),summary=state.customProviders.find(p=>p.name==='Summary fixture')
    const draft=main.models[0].reasoning
    if(!deepSeek){
      const updated=await window.tidecodeAi.updateCustomModel(main.id,mainModel,draft,65536)
      if(!updated.ok)throw Error(updated.message)
    }
    const enabled=await window.tidecodeAi.setModelEnabled(mainModel,true,main.id)
    if(!enabled.ok)throw Error(enabled.message)
    const summaryEnabled=await window.tidecodeAi.setModelEnabled('summary-fixture',true,summary.id)
    if(!summaryEnabled.ok)throw Error(summaryEnabled.message)
    const settings=JSON.parse(localStorage.getItem('tidecode.app-settings.v1')||'{}')
    Object.assign(settings,{chatModelSelection:{model:main.id+':'+mainModel,effort:deepSeek?'medium':''},contextCompaction:{enabled:true,thresholdMode:'tokens',thresholdPercent:80,thresholdTokens:deepSeek?5500:4800,retainTokens:deepSeek?3200:1024,model:sameModel?null:{profileId:summary.id,modelId:'summary-fixture',effort:''}}})
    localStorage.setItem('tidecode.app-settings.v1',JSON.stringify(settings))
    return {main:main.id,summary:summary.id}
  },deepSeek,mainModel,sameModel)
  assert.ok(setup.main&&setup.summary)
  await win.webContents.reload()
  await label('Add project')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Start a conversation in project')),'project selected')
  await fill('Earlier task');await label('Send message')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Original history marker:')&&!!document.querySelector('button[aria-label="Send message"]')),'first turn completed')
  if(deepSeek){
    await fill(recentPrompt);await label('Send message')
    await until(()=>js(answer=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes(answer)&&!!document.querySelector('button[aria-label="Send message"]'),recentAnswer),'Recent no-tool turn completed')
  }
  await fill(user);await label('Send message')
  await until(()=>!!releaseSummary,'dedicated summary request started')
  assert.equal(captures.length,taskRequest,'Old oversized continuation was not sent')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Compacting context')),'compacting splash')
  releaseSummary()
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Inspection complete.')&&!!document.querySelector('button[aria-label="Send message"]')),'continued task completed')
  const list=await js(()=>window.tidecodeChatHistory.list()),thread=list.value.find(t=>t.providerProfileId===setup.main)
  assert.ok(thread)
  const saved=await js(id=>window.tidecodeChatHistory.read(id),thread.id)
  assert.equal(saved.value.length,deepSeek?6:4,'Full chat remains')
  assert.doesNotMatch(JSON.stringify(saved.value),/Please pause the current task and summarize our conversation/)
  assert.equal(saved.value[0].text,'Earlier task');assert.equal(saved.value[1].text,prior);assert.equal(saved.value.at(-2).text,user)
  const activity=await js((id,run)=>window.tidecodeChatHistory.readActivity(id,run),thread.id,saved.value.at(-1).live.id)
  assert.ok(activity.ok)
  assert.deepEqual(activity.value.toolReceipts.map(item=>item.kind),['read','compaction'])
  const marker=activity.value.toolReceipts[1]
  assert.equal(marker.summary,handoff);assert.ok(marker.beforeTokens>marker.afterTokens)
  await win.webContents.reload()
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Inspection complete.')),'history restored')
  await until(()=>js(()=>{const node=[...document.querySelectorAll('[data-activity-kind=work] > button')].filter(el=>el.getClientRects().length).at(-1);if(!node)return false;node.click();return true}),'Open latest work group')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Context compacted')),'checkpoint marker after reload')
  const previous=saved.value.at(-3).live.contextEstimate.usedTokens,full=saved.value.at(-1).live.contextEstimate.usedTokens
  const expectContext=async(tokens,count=1)=>until(()=>js((tokens,count)=>{const items=[...document.querySelectorAll('[data-context-indicator]')].filter(el=>el.getClientRects().length);return items.length>=count&&items.every(el=>Number(el.dataset.contextUsed)===tokens)},tokens,count),'Context occupancy '+tokens)
  await expectContext(full)
  await js(turn=>document.querySelector('button[data-revert-turn="'+turn+'"]').click(),saved.value.at(-2).turnId)
  await until(()=>js(()=>!!document.querySelector('[data-revert-preview=true]')&&!!document.querySelector('textarea[aria-label="Edit message"]')),'Revert to before compaction')
  await expectContext(previous,2)
  await js(()=>document.querySelector('textarea[aria-label="Edit message"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
  await until(()=>js(()=>!document.querySelector('[data-revert-preview=true]')),'Redo restores compacted checkpoint')
  await expectContext(full)
  const afterRedo=await js((id,run)=>window.tidecodeChatHistory.readActivity(id,run),thread.id,saved.value.at(-1).live.id)
  assert.deepEqual(afterRedo.value.toolReceipts,activity.value.toolReceipts,'Revert/Redo preserves exact saved compaction history')
  let finalContext=full
  if(deepSeek){
    await fill('Continue after reload.');await label('Send message')
    await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Follow-up complete.')&&!!document.querySelector('button[aria-label="Send message"]')),'Exact compacted continuation after reload')
    const continued=await js(id=>window.tidecodeChatHistory.read(id),thread.id)
    finalContext=continued.value.at(-1).live.contextEstimate.usedTokens
  }
  await click('[role=combobox][aria-label=Model]')
  await until(()=>js(()=>{const row=[...document.querySelectorAll('[role=option]')].find(el=>el.getClientRects().length&&el.innerText.includes('summary-fixture'));if(!row)return false;row.click();return true}),'Choose another provider before sending')
  await expectContext(finalContext)
  assert.equal(captures.length,deepSeek?compactedRequest+1:compactedRequest,'Changing the selected model does not send a request')
  if(deepSeek)console.log('PASS: DeepSeek exact retained reasoning, tool IDs, and compacted prefix after reload.')
  console.log('PASS: Actual native mid-task compaction, '+(sameModel?'same-model cached prefix, no summary dispatch':'separate custom summary provider, no tools in summary')+', exact preflight/user/tool continuation, full prior history, persisted marker, Revert/Redo context. '+marker.beforeTokens+' -> '+marker.afterTokens)
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
setTimeout(()=>{console.error('Context compaction native smoke timed out');app.exit(1)},120000).unref()
