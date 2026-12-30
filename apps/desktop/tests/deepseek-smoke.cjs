const {app, BrowserWindow, dialog}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot=fs.realpathSync(os.tmpdir())
const scratch=fs.mkdtempSync(path.join(tempRoot,'tidecode-deepseek-'))
const home=path.join(scratch,'home'),profile=path.join(scratch,'profile'),project=path.join(scratch,'Alpha')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
fs.writeFileSync(path.join(project,'hello.txt'),'Hello from DeepSeek fixture.\n')
const instructionsPath=path.join(project,'AGENTS.md')
fs.writeFileSync(instructionsPath,'Initial native instruction.')
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
const key='fixture-deepseek-key'
const captures=[]
let catalogReads=0
const model=(id,name,vision)=>({id,name,context_window:1048576,max_output_tokens:393216,input_modalities:vision?['text','image']:['text'],output_modalities:['text'],effort:{supported_levels:['low','high','max'],default_level:'high'}})
const catalog={object:'list',data:[model('deepseek-flash','DeepSeek-V4.1-Flash',true),model('deepseek-v4-pro','DeepSeek-V4-Pro',false)]}
const response=(name,chunks)=>new Response(chunks.map(([delta,finish_reason,usage])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:name,choices:[{index:0,delta,finish_reason}],...(usage?{usage}:{})})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
global.fetch=async(input,init)=>{
  const url=String(input),auth=new Headers(init?.headers).get('authorization')
  assert.equal(init.redirect,'error')
  if(url==='https://api.deepseek.com/v1/models'){
    catalogReads++
    if(auth!=='Bearer '+key)return new Response('{}',{status:401})
    return new Response(JSON.stringify(catalog),{headers:{'content-type':'application/json'}})
  }
  assert.equal(url,'https://api.deepseek.com/v1/chat/completions','No external endpoint is used')
  assert.equal(auth,'Bearer '+key)
  const body=JSON.parse(init.body);captures.push(body)
  assert.ok(body.max_tokens<=393216)
  assert.equal(body.stream_options?.include_usage,true)
  assert.deepEqual(body.tools.map(tool=>tool.function.name),['exec','list','describe'])
  const count=captures.length
  if(count>1){
    const previous=captures[count-2]
    assert.equal(JSON.stringify(body.tools),JSON.stringify(previous.tools),'Stable native tool schemas')
    assert.equal(JSON.stringify(body.messages.slice(0,previous.messages.length)),JSON.stringify(previous.messages),'Exact previous wire prefix')
  }
  if(count<5)assert.doesNotMatch(JSON.stringify(body.messages),/Updated native instruction/)
  else assert.match(JSON.stringify(body.messages),/Updated native instruction/)
  if(count===1){
    assert.match(JSON.stringify(body.messages),/Initial native instruction/)
    assert.equal(body.model,'deepseek-flash')
    assert.deepEqual(body.thinking,{type:'enabled'});assert.equal(body.reasoning_effort,'high')
    return response(body.model,[[{reasoning_content:'Synthetic thinking one.'},null],[{tool_calls:[{index:0,id:'fixture-read',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'return await tools.read({path:"hello.txt"})'})}}]},null],[{},'tool_calls',{prompt_tokens:100,completion_tokens:8,total_tokens:108}]])
  }
  if(count===2){
    assert.match(body.messages.find(m=>m.tool_call_id==='fixture-read').content,/Hello from DeepSeek fixture/)
    assert.equal(body.messages.find(m=>m.tool_calls?.[0]?.id==='fixture-read').reasoning_content,'Synthetic thinking one.')
    return response(body.model,[[{reasoning_content:'Synthetic thinking final.'},null],[{content:'Read verified.'},null],[{},'stop',{prompt_tokens:110,completion_tokens:12,total_tokens:122}]])
  }
  if(count===3){
    assert.equal(body.reasoning_effort,'low')
    assert.ok(body.messages.some(m=>m.reasoning_content==='Synthetic thinking final.'&&m.content==='Read verified.'))
    return response(body.model,[[{reasoning_content:'Synthetic no-tool reasoning.'},null],[{content:'Second answer.'},null],[{},'stop',{prompt_tokens:130,completion_tokens:7,total_tokens:137}]])
  }
  if(count===4){
    assert.equal(body.reasoning_effort,'max')
    assert.ok(body.messages.some(m=>m.reasoning_content==='Synthetic no-tool reasoning.'&&m.content==='Second answer.'))
    return response(body.model,[[{reasoning_content:'Synthetic max reasoning.'},null],[{content:'Third answer.'},null],[{},'stop',{prompt_tokens:145,completion_tokens:8,total_tokens:153}]])
  }
  assert.equal(count,5)
  assert.deepEqual(body.thinking,{type:'disabled'})
  assert.ok(!Object.hasOwn(body,'reasoning_effort'))
  return response(body.model,[[{content:'Non-thinking answer.'},null],[{},'stop',{prompt_tokens:155,completion_tokens:5,total_tokens:160}]])
}
async function until(fn,label){
  const deadline=performance.now()+20000
  while(performance.now()<deadline){const value=await fn();if(value)return value;await wait(60)}
  throw Error('Timed out: '+label)
}
app.once('quit',()=>{
  try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-deepseek-'))fs.rmSync(target,{recursive:true,force:true})}catch{}
})
app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const click=async(selector,text)=>until(()=>js((selector,text)=>{
    const node=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length&&(!text||el.textContent.trim()===text)&&!el.disabled)
    if(!node)return false;node.click();return true
  },selector,text),text??selector)
  const label=name=>click('button[aria-label="'+name+'"]')
  const nav=name=>until(()=>js(name=>{
    const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith(name)&&el.getClientRects().length)
    if(!item)return false;item.click();return true
  },name),name)
  const fill=async(name,value)=>until(()=>js((name,value)=>{
    const node=[...document.querySelectorAll('input,textarea')].find(el=>el.getAttribute('aria-label')===name&&el.getClientRects().length)
    if(!node||node.disabled)return false
    const setter=Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set
    setter.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));return true
  },name,value),name)
  const state=async()=>{const result=await js(()=>window.tidecodeAi.state());assert.ok(result.ok,JSON.stringify(result));return result.value}
  const turn=async(text,answer)=>{
    await fill('Message',text);await label('Send message')
    await until(()=>js(answer=>[...document.querySelectorAll('[aria-label="Conversation"]')].some(el=>el.getClientRects().length&&el.innerText.includes(answer))&&!![...document.querySelectorAll('button[aria-label="Send message"]')].find(el=>el.getClientRects().length),answer),answer)
  }
  const effort=async(value)=>{
    await click('[role="combobox"][aria-label="Reasoning effort"]')
    const values=await until(()=>js(()=>{const opts=[...document.querySelectorAll('[role="listbox"][aria-label="Reasoning effort"] [role="option"]')].filter(el=>el.getClientRects().length).map(el=>el.querySelector('[class*="label"]')?.textContent.trim());return opts.length?opts:false}), 'reasoning options')
    assert.deepEqual(values,['None','Low','Medium','Max'])
    await until(()=>js(value=>{
      const row=[...document.querySelectorAll('[role="listbox"][aria-label="Reasoning effort"] [role="option"]')].find(el=>el.querySelector('[class*="label"]')?.textContent.trim()===value&&el.getClientRects().length)
      if(!row)return false;row.click();return true
    },value),value)
  }
  await label('Settings');await nav('Providers')
  await click('[data-provider="deepseek"] button','Connect')
  await fill('DeepSeek API key','wrong-key');await click('dialog[open] button','Connect')
  await until(()=>js(()=>document.querySelector('dialog[open] [role="alert"]')?.textContent.includes('Could not connect to DeepSeek')),'invalid key rejected')
  await fill('DeepSeek API key',key);await click('dialog[open] button','Connect')
  await until(()=>js(()=>!document.querySelector('dialog[open]')&&document.querySelector('[data-provider="deepseek"]')?.innerText.includes('Connected')),'DeepSeek connected')
  assert.deepEqual(await js(()=>[...document.querySelectorAll('[data-provider="deepseek"] button')].map(button=>button.textContent.trim())),['Disconnect'])
  assert.equal(await js(()=>document.querySelector('[data-provider="deepseek"] p')?.textContent),'https://api.deepseek.com/v1 · 2 models','Provider shows the fixed endpoint and model count')
  assert.deepEqual(await js(()=>[...document.querySelectorAll('[data-provider]')].map(card=>card.dataset.provider)),['deepseek','openai','anthropic','google'],'Connected providers precede unconfigured providers')
  let snapshot=await state()
  const account=snapshot.customProviders.find(item=>item.preset==='deepseek')
  assert.ok(account);assert.equal(account.hasApiKey,true)
  assert.equal(snapshot.models.filter(m=>m.profileId===account.id).length,2)
  assert.ok(snapshot.models.filter(m=>m.profileId===account.id).every(m=>m.enabled&&m.defaultEffort==='medium'&&m.contextWindowTokens===1048576&&m.efforts.join(',')==='none,low,medium,max'))
  assert.ok(!JSON.stringify(snapshot).includes(key))
  const file=fs.readFileSync(path.join(home,'.tidecode','v2','ai','chatgpt.enc'))
  assert.ok(!file.includes(Buffer.from(key)),'Encrypted persisted API key')
  await nav('Models')
  await until(()=>js(()=>document.querySelector('[aria-label="Model catalog"]')?.innerText.includes('DeepSeek-V4.1-Flash')),'Official catalog displayed')
  assert.equal(await js(()=>[...document.querySelectorAll('[data-model-row]')].filter(el=>el.innerText.includes('DeepSeek')).length),2)
  assert.equal(await js(()=>[...document.querySelectorAll('[data-model-row]')].filter(el=>el.innerText.includes('DeepSeek')).some(el=>el.querySelector('button[aria-label^="Configure"]'))),false)
  await click('button','Back to app')
  await label('Add project')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.innerText.includes('Start a conversation in Alpha')),'Actual project selected')
  await until(()=>js(()=>[...document.querySelectorAll('[role="combobox"][aria-label="Model"]')].some(el=>el.getClientRects().length&&el.innerText.includes('DeepSeek-V4.1-Flash'))),'DeepSeek Flash selected by default')
  const emptyContext = await until(()=>js(()=>Number([...document.querySelectorAll('[data-context-indicator]')].find(el=>el.getClientRects().length)?.dataset.contextUsed)||false),'Actual initial preflight context preview')
  assert.ok(emptyContext>1000&&emptyContext<4000,'New thread has a four-character estimate, not a byte count: '+emptyContext)
  await effort('Medium')
  await turn('Inspect hello.txt','Read verified.')
  const firstHistory=await js(()=>window.tidecodeChatHistory.list())
  assert.ok(firstHistory.ok)
  const thread=firstHistory.value.find(thread=>thread.providerProfileId===account.id)
  assert.ok(thread)
  const saved=await until(async()=>{
    const r=await js(id=>window.tidecodeChatHistory.read(id),thread.id)
    return r.ok&&r.value.at(-1)?.live?.status==='completed'?r.value.at(-1).live:false
  },'Completed context snapshot')
  assert.equal(saved.contextEstimate.characterEstimate,true)
  assert.equal(saved.contextEstimate.canonicalSystemEstimate,true)
  assert.equal(saved.contextEstimate.systemTokens+saved.contextEstimate.preflightTokens,emptyContext,'The full fixed estimate is stable from blank composer through the actual first request')
  assert.equal(saved.usage.inputTokens,110,'Actual provider usage is retained independently')

  const oldContext=await js(()=>Number([...document.querySelectorAll('[data-context-indicator]')].find(el=>el.getClientRects().length)?.dataset.contextUsed))
  await click('[role="combobox"][aria-label="Model"]')
  const proRow=await until(()=>js(()=>{const option=[...document.querySelectorAll('[role="listbox"][aria-label="Model"] [role="option"]')].find(el=>el.innerText.includes('DeepSeek-V4-Pro'));if(!option)return false;const r=option.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}}),'Locate model option')
  win.webContents.sendInputEvent({type:'mouseMove',...proRow})
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...proRow})
  win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...proRow})
  await until(()=>js(()=>[...document.querySelectorAll('button[role="combobox"][aria-label="Model"]')].some(el=>el.getClientRects().length&&el.innerText.includes('DeepSeek-V4-Pro'))),'Switch to Pro using native pointer')
  const outline=await js(()=>{const el=[...document.querySelectorAll('button[role="combobox"][aria-label="Model"]')].find(el=>el.getClientRects().length);return {input:document.documentElement.dataset.ssInput,style:getComputedStyle(el).outlineStyle,width:getComputedStyle(el).outlineWidth}})
  assert.equal(outline.input,'pointer')
  assert.ok(outline.style==='none'||outline.width==='0px','Pointer selection does not leave a focus outline')

  assert.equal(await js(()=>Number([...document.querySelectorAll('[data-context-indicator]')].find(el=>el.getClientRects().length)?.dataset.contextUsed)),oldContext,'Same-provider model switch preserves the saved context')
  await click('[role="combobox"][aria-label="Model"]')
  await until(()=>js(()=>{const option=[...document.querySelectorAll('[role="listbox"][aria-label="Model"] [role="option"]')].find(el=>el.innerText.includes('DeepSeek-V4.1-Flash'));if(!option)return false;option.click();return true}),'Switch back to Flash')
  await effort('Low')
  await turn('Reply without tools','Second answer.')
  const touched=new Date(Date.now()+2000);fs.utimesSync(instructionsPath,touched,touched)
  await win.webContents.reload()
  await until(()=>js(()=>[...document.querySelectorAll('[aria-label="Conversation"]')].some(el=>el.getClientRects().length&&el.innerText.includes('Second answer.'))),'DeepSeek restored from local history')
  await effort('Max')
  await turn('Continue after reload','Third answer.')
  fs.writeFileSync(instructionsPath,'Updated native instruction.')
  await effort('None')
  await turn('Now without thinking','Non-thinking answer.')
  assert.equal(await js(()=>[...document.querySelectorAll('[aria-label="Conversation"]')].some(el=>el.getClientRects().length&&el.innerText.includes('Updated native instruction.'))),false,'Hidden update remains invisible')
  assert.equal(captures.length,5)
  snapshot=await state()
  const toggle=await js((profileId)=>window.tidecodeAi.setModelEnabled('deepseek-v4-pro',false,profileId),account.id);assert.ok(toggle.ok)
  const before=catalogReads
  const refreshed=await js(id=>window.tidecodeAi.refreshCustomProvider(id),account.id);assert.ok(refreshed.ok)
  assert.ok(catalogReads>before)
  assert.equal(refreshed.value.models.find(m=>m.profileId===account.id&&m.id==='deepseek-v4-pro').enabled,false)
  const refused=await js((id)=>window.tidecodeAi.saveCustomProvider({id,preset:'deepseek',name:'DeepSeek',baseURL:'https://evil.invalid',apiKey:'',discovery:'automatic',models:[]}),account.id)
  assert.ok(!refused.ok)
  const readsBeforeEdit=catalogReads
  const editRefused=await js(id=>window.tidecodeAi.saveCustomProvider({id,preset:'deepseek',name:'DeepSeek',baseURL:'https://api.deepseek.com/v1',apiKey:'replacement-key',discovery:'automatic',models:[]}),account.id)
  assert.ok(!editRefused.ok,'Connected DeepSeek cannot be edited through IPC')
  assert.equal(catalogReads,readsBeforeEdit,'No request with replacement key')
  await label('Settings');await nav('Providers')
  await click('[data-provider="deepseek"] button','Disconnect')
  await click('dialog[open] button','Disconnect')
  await until(()=>js(()=>document.querySelector('[data-provider="deepseek"]')?.innerText.includes('Not connected')),'Disconnected')
  assert.ok(!(await state()).models.some(m=>m.profileId===account.id))
  assert.equal(await js(()=>document.querySelector('[data-provider="deepseek"] p')?.textContent),'https://api.deepseek.com/v1')
  assert.deepEqual(await js(()=>[...document.querySelectorAll('[data-provider]')].map(card=>card.dataset.provider)),['openai','deepseek','anthropic','google'],'Disconnected provider returns to its unconfigured group')
  const chats=await js(()=>window.tidecodeChatHistory.list())
  assert.ok(chats.ok&&chats.value.some(thread=>thread.providerProfileId===account.id),'Disconnect retained real local chat history')
  console.log('PASS: DeepSeek official catalog, encrypted API key, four effort levels, real Code Mode, provider history across reload, refresh, and disconnect')
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
