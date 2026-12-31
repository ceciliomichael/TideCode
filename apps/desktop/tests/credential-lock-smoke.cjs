// Native Electron integration fixture. Uses a separate temporary home, a
// synthetic custom provider and an actual cross-process credential lock.
const { app, BrowserWindow, safeStorage } = require('electron')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const temp = mkdtempSync(path.join(realpathSync(tmpdir()), 'tidecode-credential-fixture-'))
const home = path.join(temp, 'home')
const profile = path.join(temp, 'profile')
const project = path.join(temp, 'project')
const settings = path.join(home, '.tidecode')
const credentialDirectory = path.join(settings, 'ai')
const projectId = randomUUID(), threadId = randomUUID()
mkdirSync(profile)
mkdirSync(project)
mkdirSync(settings, {recursive:true})
writeFileSync(path.join(settings,'projects.json'),JSON.stringify({version:1,projects:[{id:projectId,root:project}]}))
app.setPath('home', home)
app.setPath('userData', profile)
app.setName('TideCode Credential Lock Fixture')
app.on('browser-window-created',(_,win)=>win.setOpacity(0))
delete process.env.VITE_DEV_SERVER_URL
const wait = ms => new Promise(resolve => setTimeout(resolve,ms))

function externalLock() {
  // Use Electron's bundled Node in a separate process; lock a fixture only.
  const code = `
    const lockfile = require(${JSON.stringify(require.resolve('proper-lockfile'))});
    lockfile.lock(process.argv[1], { stale: 30_000 }).then(release => {
      console.log('held');
      process.stdin.once('data', async () => { await release(); process.exit(0); });
      process.stdin.resume();
    }).catch(error => { console.error(error.message); process.exit(1); });
  `
  const child = spawn(process.execPath, ['-e',code,credentialDirectory], {
    env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}, windowsHide:true, stdio:['pipe','pipe','pipe'],
  })
  const done = new Promise((resolve,reject) => {
    child.once('error',reject)
    child.once('exit',code => code===0 ? resolve() : reject(new Error('Lock holder exited '+code)))
  })
  // Always observe errors if the fixture fails before asking for release.
  done.catch(()=>undefined)
  const ready = new Promise((resolve,reject) => {
    let output=''
    const timer=setTimeout(()=>reject(new Error('Fixture lock was not acquired')),5000)
    child.once('error',error=>{clearTimeout(timer);reject(error)})
    child.once('exit',code=>{clearTimeout(timer);reject(new Error('Fixture lock holder exited early: '+code))})
    child.stdout.on('data',chunk=>{
      output+=String(chunk)
      if(output.includes('held')){clearTimeout(timer);resolve()}
    })
  })
  return {child,ready,release:async()=>{child.stdin.write('release\n');await done}}
}

async function run() {
  await app.whenReady()
  let requests=0
  global.fetch=async(url,init)=>{
    assert.equal(String(url),'https://credential-fixture.invalid/v1/chat/completions')
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-only-key')
    assert.equal(JSON.parse(init.body).model,'fixture/model')
    requests++
    const chunk=(delta,finish_reason=null)=>({id:'credential-fixture',object:'chat.completion.chunk',created:1,model:'fixture/model',choices:[{index:0,delta,finish_reason}]})
    return new Response([chunk({role:'assistant',content:'Fixture reply.'}),chunk({},'stop')].map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
  }
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  let win
  for(let attempt=0;attempt<100;attempt++){
    win=BrowserWindow.getAllWindows().find(candidate=>candidate.webContents.getURL().includes('index.html')&&!candidate.webContents.isLoading())
    if(win&&await win.webContents.executeJavaScript('!!window.tidecodeAi').catch(()=>false))break
    await wait(75)
  }
  assert.ok(win,'Native main window loaded')
  win.webContents.setBackgroundThrottling(false)
  const js=code=>win.webContents.executeJavaScript(code)
  const invoke=(bridge,method,...args)=>js(`window[${JSON.stringify(bridge)}][${JSON.stringify(method)}](...${JSON.stringify(args)})`)
  const ai=(method,...args)=>invoke('tidecodeAi',method,...args)
  const read=()=>invoke('tidecodeChatHistory','read',threadId)
  const saved=await ai('saveCustomProvider',{name:'Fixture provider',baseURL:'https://credential-fixture.invalid/v1',apiKey:'fixture-only-key',discovery:'manual',models:['fixture/model']})
  assert.ok(saved.ok,JSON.stringify(saved))
  const profileId=saved.value.customProviders[0].id
  assert.ok((await ai('setModelEnabled','fixture/model',true,profileId)).ok)
  const encrypted=path.join(credentialDirectory,'chatgpt.enc')
  const oldBytes=readFileSync(encrypted)
  assert.ok(!oldBytes.includes(Buffer.from('fixture-only-key')))
  const makeRequest=(id,text,extra={})=>({id,threadId,projectId,title:'Credential contention',profileId,model:'fixture/model',text,...extra})
  async function completed(id) {
    for(let attempt=0;attempt<100;attempt++){
      const messages=await read(), reply=messages.value?.at(-1)
      if(reply?.live?.id===id && reply.live.status!=='running'){
        assert.equal(reply.live.status,'completed',reply.live.error)
        assert.equal(reply.text,'Fixture reply.')
        return messages.value
      }
      await wait(100)
    }
    throw new Error('The fixture chat did not complete while the separate process held the lock')
  }
  const first=randomUUID(), replacement=randomUUID()
  const holder=externalLock()
  let released=false
  try {
    await holder.ready
    assert.ok(existsSync(credentialDirectory+'.lock'))
    // Both a normal message and a destructive-history preflight must use a
    // fresh read-only custom-provider snapshot while this lock remains active.
    let result=await ai('start',makeRequest(first,'First message'))
    assert.ok(result.ok,JSON.stringify(result))
    await completed(first)
    result=await ai('start',makeRequest(replacement,'Revised message',{replace:{turnId:first,expectedTailId:first}}))
    assert.ok(result.ok,JSON.stringify(result))
    const messages=await completed(replacement)
    assert.equal(messages.length,2)
    assert.equal(messages[0].text,'Revised message')
    assert.equal(requests,2)
    assert.ok(existsSync(credentialDirectory+'.lock'),'Custom preflight never removes the live lock')
    assert.deepEqual(readFileSync(encrypted),oldBytes,'Read-only chats never rewrite credentials')
    // A real credential mutation still waits for the lock. Keep it held
    // longer than the former ~700ms retry budget and then release normally.
    let settled=false
    const mutation=ai('setModelEnabled','fixture/model',false,profileId).then(result=>{settled=true;return result})
    await wait(1800)
    assert.equal(settled,false,'Credential mutation must not bypass the active lock or fail at the old retry limit')
    assert.deepEqual(readFileSync(encrypted),oldBytes)
    await holder.release();released=true
    result=await mutation
    assert.ok(result.ok,JSON.stringify(result))
    assert.equal(result.value.customProviders[0].models[0].enabled,false)
    // The new read-only path still validates the most recent saved selection
    // and does not replace the saved history on an invalid model.
    result=await ai('start',makeRequest(randomUUID(),'Invalid resend',{replace:{turnId:replacement,expectedTailId:replacement}}))
    assert.equal(result.ok,false)
    assert.match(result.message,/Choose a supported custom model/)
    assert.equal((await read()).value[0].text,'Revised message')
    assert.equal(requests,2)
  } finally {
    if(!released && holder.child.exitCode===null) {
      await holder.release().catch(()=>holder.child.kill())
    }
  }
  console.log('Custom lock checks passed')
  // Seed a synthetic ChatGPT account in this disposable encrypted profile only.
  // A slow startup catalog request must not hold up an ordinary send or resend.
  const fixtureAccount=randomUUID(), chatThread=randomUUID(), chatModel='gpt-6.1-sol'
  const fixtureData=JSON.parse((await safeStorage.decryptStringAsync(readFileSync(encrypted))).result)
  fixtureData.activeId=fixtureAccount
  fixtureData.profiles.push({id:fixtureAccount,label:'Fixture ChatGPT',clientId:'fixture-client',subject:'fixture-subject',
    tokens:{access:'fixture-access',refresh:'fixture-refresh',expiresAt:Date.now()+3600000,earliestRefreshAt:Date.now()+1800000,scopes:['chatgpt.tokens.use.direct']},
    enabledModels:[chatModel],cachedModels:[{id:chatModel,name:'Fixture ChatGPT',efforts:['low','medium','high']}]})
  writeFileSync(encrypted,await safeStorage.encryptStringAsync(JSON.stringify(fixtureData)))
  let announceCatalog, releaseCatalog, chatRequests=0
  const catalogStarted=new Promise(resolve=>{announceCatalog=resolve})
  const catalogGate=new Promise(resolve=>{releaseCatalog=resolve})
  global.fetch=async(url,init)=>{
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-access')
    if(String(url)==='https://api.openai.com/v1/models'){
      announceCatalog();await catalogGate
      return new Response(JSON.stringify({models:[{slug:chatModel,display_name:'Fixture ChatGPT',visibility:'list',supported_reasoning_efforts:['low','medium','high']}]}),{headers:{'content-type':'application/json'}})
    }
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    assert.equal(JSON.parse(init.body).model,chatModel);chatRequests++
    const item={type:'message',id:'msg_fixture',role:'assistant',status:'completed',content:[{type:'output_text',text:'Fixture reply.',annotations:[]}]}
    const events=[{type:'response.created',response:{id:'resp_fixture',created_at:1,model:chatModel}},
      {type:'response.output_item.added',output_index:0,item:{...item,content:[],status:'in_progress'}},
      {type:'response.output_text.delta',item_id:item.id,output_index:0,delta:'Fixture reply.'},
      {type:'response.output_item.done',output_index:0,item},
      {type:'response.completed',response:{usage:{input_tokens:10,output_tokens:10,total_tokens:20}}}]
    return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
  }
  const refresh=ai('refreshModels').catch(()=>undefined) // Reload disposes the original renderer promise.
  await catalogStarted
  console.log('Catalog request held')
  const freshRequest=(id,text,extra={})=>({id,threadId:chatThread,projectId,title:'ChatGPT refresh contention',profileId:fixtureAccount,model:chatModel,text,...extra})
  async function chatCompleted(id){
    for(let attempt=0;attempt<80;attempt++){
      const result=await invoke('tidecodeChatHistory','read',chatThread)
      const reply=result.value?.at(-1)
      if(reply?.live?.id===id&&reply.live.status!=='running'){assert.equal(reply.live.status,'completed',reply.live.error);return result.value}
      await wait(100)
    }
    throw Error('ChatGPT send was blocked by model catalog refresh')
  }
  try{
    assert.equal(existsSync(credentialDirectory+'.lock'),false,'Network model request must release credential lock')
    const firstChat=randomUUID(), resend=randomUUID()
    let response=await ai('start',freshRequest(firstChat,'Initial ChatGPT message'))
    assert.ok(response.ok,JSON.stringify(response));await chatCompleted(firstChat);console.log('First ChatGPT reply complete')
    // Simulate the user reopening the renderer and resending while the
    // original catalog refresh is still in progress.
    const loadedAgain=new Promise(resolve=>win.webContents.once('did-finish-load',resolve))
    win.webContents.reload();await loadedAgain;console.log('Renderer reloaded')
    response=await ai('start',freshRequest(resend,'Revised ChatGPT message',{replace:{turnId:firstChat,expectedTailId:firstChat}}))
    assert.ok(response.ok,JSON.stringify(response))
    assert.equal((await chatCompleted(resend))[0].text,'Revised ChatGPT message')
    assert.equal(chatRequests,2)
    assert.equal(existsSync(credentialDirectory+'.lock'),false)
  }finally{releaseCatalog();await refresh;assert.ok((await ai('refreshModels')).ok)}
  // Verify the three actual composer controls, including the ChatGPT
  // reasoning/service-tier Popover, share a cap-height-centered label.
  async function until(action,label){
    for(let attempt=0;attempt<80;attempt++){const value=await action();if(value)return value;await wait(75)}
    throw Error('Timed out: '+label)
  }
  const clickWhenReady=(selector)=>until(()=>js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.disabled||!el.getClientRects().length)return false;el.click();return true})()`),selector)
  await clickWhenReady('button[aria-label="Model"]')
  await until(()=>js(`(()=>{const option=[...document.querySelectorAll('[role="option"]')].find(el=>el.querySelector('[data-model-name]')?.textContent==='Fixture ChatGPT');if(!option)return false;option.click();return true})()`),'select ChatGPT')
  await clickWhenReady('button[aria-label="Approval mode"]')
  await until(()=>js(`(()=>{const option=[...document.querySelectorAll('[role="option"]')].find(el=>el.textContent.trim()==='Full access');if(!option)return false;option.click();return true})()`),'Full access option')
  for(const zoom of [1,1.25,1.5]){
    win.webContents.setZoomFactor(zoom)
    await wait(250)
    const metrics=await until(()=>js(`(()=>{
      const names=['Approval mode','Model','Reasoning effort']
      const items=names.map(name=>document.querySelector('button[aria-label="'+name+'"]'))
      if(items.some(item=>!item||!item.getClientRects().length))return null
      return items.map(item=>{
        const label=item.querySelector(':scope > span'),icon=item.querySelector('svg')
        const range=document.createRange();range.selectNodeContents(label)
        const r=range.getBoundingClientRect(),b=item.getBoundingClientRect(),i=icon.getBoundingClientRect()
        const center=b.top+b.height/2
        return {text:item.textContent.trim(),textCenter:r.top+r.height/2-center,iconCenter:i.top+i.height/2-center,rowCenter:center,trim:getComputedStyle(label).textBoxTrim}
      })
    })()`),'composer alignment')
    assert.equal(metrics[0].text,'Full access')
    assert.ok(metrics.every(m=>m.trim==='trim-both'&&Math.abs(m.iconCenter)<0.6&&Math.abs(m.textCenter-metrics[0].textCenter)<0.6&&Math.abs(m.rowCenter-metrics[0].rowCenter)<0.6),JSON.stringify({zoom,metrics}))
    console.log('Composer alignment',zoom,metrics.map(m=>({text:m.text,center:m.textCenter,icon:m.iconCenter,rowCenter:m.rowCenter})))
  }
  // Force the responsive composer overflow without changing any real profile.
  await js(`(()=>{const form=document.querySelector('textarea[aria-label="Message"]').closest('form');form.style.width='290px';form.style.boxSizing='border-box'})()`)
  const overflow=await until(()=>js(`(()=>{
    const button=document.querySelector('button[aria-label="Chat settings"]'),approval=document.querySelector('button[aria-label="Approval mode"]')
    if(!button||!approval)return null
    const b=button.getBoundingClientRect(),i=button.querySelector('svg').getBoundingClientRect(),a=approval.getBoundingClientRect()
    return {height:b.height,width:b.width,approvalHeight:a.height,rowOffset:b.top+b.height/2-a.top-a.height/2,iconOffset:i.top+i.height/2-b.top-b.height/2}
  })()`),'responsive composer overflow')
  assert.ok(Math.abs(overflow.rowOffset)<0.6&&Math.abs(overflow.iconOffset)<0.6&&Math.abs(overflow.height-overflow.approvalHeight)<0.6&&Math.abs(overflow.width-overflow.height)<0.6,JSON.stringify(overflow))
  console.log('Overflow alignment',overflow)
  console.log('PASS: Custom credential lock, ChatGPT background discovery, native reload/resend, and aligned composer popover labels.')
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
