// Native Electron integration: real composer, preload, SQLite and fake provider.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdirSync, mkdtempSync, realpathSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const temp=mkdtempSync(path.join(realpathSync(tmpdir()),'tidecode-followups-'))
const home=path.join(temp,'home'), profile=path.join(temp,'profile')
mkdirSync(home);mkdirSync(profile)
app.setPath('home',home);app.setPath('userData',profile)
delete process.env.VITE_DEV_SERVER_URL
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const requests=[],gates=new Map()
const plain=message=>typeof message?.content==='string'?message.content:message?.content?.map?.(part=>part.text??'').join('')??''
const response=(delta,finish)=>new Response([delta,{}].map((d,i)=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:'fixture/model',choices:[{index:0,delta:d,finish_reason:i?finish:null}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
async function hold(label, signal){
  await new Promise((resolve,reject)=>{
    const abort=()=>{gates.delete(label);reject(signal.reason)}
    if(signal?.aborted)return abort()
    signal?.addEventListener('abort',abort,{once:true})
    gates.set(label,()=>{signal?.removeEventListener('abort',abort);gates.delete(label);resolve()})
  })
}
async function main(){
  await app.whenReady()
  global.fetch=async(url,init)=>{
    assert.equal(String(url),'https://follow-up-fixture.invalid/v1/chat/completions')
    const body=JSON.parse(init.body);requests.push(body)
    const label=plain(body.messages.filter(m=>m.role==='user').at(-1))
    if(['Queue first','Steer first','Steer fallback','Stop first'].includes(label)){
      await hold(label,init.signal)
      if(label==='Steer first')return response({role:'assistant',tool_calls:[{index:0,id:'steer-exec',type:'function',function:{name:'exec',arguments:JSON.stringify({code:'return 1'})}}]},'tool_calls')
    }
    return response({role:'assistant',content:'Reply: '+label},'stop')
  }
  const opened=new Promise(resolve=>app.once('browser-window-created',(_event,win)=>{
    win.hide();win.webContents.setBackgroundThrottling(false)
    const loaded=new Promise(done=>win.webContents.once('did-finish-load',done))
    resolve({win,loaded})
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const {win,loaded}=await opened;await loaded
  const js=code=>win.webContents.executeJavaScript(code)
  const call=(bridge,method,...args)=>js(`window[${JSON.stringify(bridge)}][${JSON.stringify(method)}](...${JSON.stringify(args)})`)
  const ai=(method,...args)=>call('tidecodeAi',method,...args)
  const history=(method,...args)=>call('tidecodeChatHistory',method,...args)
  const saved=await ai('saveCustomProvider',{name:'Queue fixture',baseURL:'https://follow-up-fixture.invalid/v1',apiKey:'fixture',discovery:'manual',models:['fixture/model']})
  assert.ok(saved.ok,JSON.stringify(saved))
  const profileId=saved.value.customProviders[0].id
  assert.ok((await ai('setModelEnabled','fixture/model',true,profileId)).ok)
  const until=async(fn,label)=>{
    for(let i=0;i<150;i++){if(await fn())return;await wait(80)}
    throw new Error(label+'; UI: '+await js('document.body.innerText'))
  }
  const click=async label=>{await until(()=>js(`!![...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(label)}&&!b.disabled)`),'Missing '+label);await js(`[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(label)}).click()`)}
  const type=async text=>{
    await until(()=>js("!!document.querySelector('textarea[aria-label=Message]')"),'Missing composer')
    await js("document.querySelector('textarea[aria-label=Message]').focus()")
    await win.webContents.insertText(text)
    await until(()=>js(`document.querySelector('textarea[aria-label=Message]')?.value===${JSON.stringify(text)}`),'Draft insertion failed')
  }
  const submit=async(text,label)=>{await type(text);await click(label)}
  const pending=async()=>{const r=await ai('followUps');assert.ok(r.ok);return r.value}
  const textSeen=text=>js(`document.querySelector('[aria-label=Conversation]')?.innerText.includes(${JSON.stringify(text)})`)
  const setMode=async mode=>{
    await js(`(async()=>{const result=await window.tidecodeSettings.write({...(await window.tidecodeSettings.read()).value,workspaceView:'chat',followUpBehavior:${JSON.stringify(mode)},chatModelSelection:{model:${JSON.stringify(profileId+':fixture/model')},effort:''},chatApprovalMode:'Manual'});if(!result.ok)throw Error(result.message)})()`)
    win.webContents.reload()
    await until(()=>js("!!document.querySelector('textarea[aria-label=Message]') && !![...document.querySelectorAll('[role=combobox][aria-label=Model]')].find(b=>b.textContent.includes('fixture/model'))"),'Model and composer restore')
  }
  await setMode('queue')
  await submit('Queue first','Send message')
  await until(()=>gates.has('Queue first'),'First request is held')
  await submit('Queue second','Queue message')
  await submit('Queue third','Queue message')
  await until(async()=> (await pending()).length===2,'Two messages persisted')
  assert.ok(await js("document.querySelector('[data-follow-up-queue] button[aria-expanded=false]') && document.querySelector('[data-follow-up-queue] ol').hidden"),'Queue starts collapsed')
  await js("document.querySelector('[data-follow-up-queue] button[aria-expanded=false]').click()")
  assert.ok(await js("document.querySelector('[data-follow-up-queue]')?.innerText.includes('Queue third')"))
  assert.equal(requests.length,1)
  gates.get('Queue first')()
  await until(()=>textSeen('Reply: Queue third'),'FIFO follow-ups all complete')
  assert.deepEqual(requests.slice(0,3).map(body=>plain(body.messages.filter(m=>m.role==='user').at(-1))),['Queue first','Queue second','Queue third'])
  assert.equal((await pending()).length,0)
  const thread=(await history('list')).value[0]
  assert.equal((await history('read',thread.id)).value.length,6)
  await setMode('steer')
  await until(()=>textSeen('Reply: Queue third'),'Original selected conversation restores before steering')
  await submit('Steer first','Send message')
  await until(()=>gates.has('Steer first'),'Steer request held')
  await submit('Steer instruction','Steer response')
  await until(async()=> (await pending()).length===1,'Steering persisted pending')
  gates.get('Steer first')()
  await until(()=>textSeen('Reply: Steer instruction'),'Steer continuation completes')
  const continuation=requests.find(body=>plain(body.messages.at(-1))==='Steer instruction')
  assert.ok(continuation)
  assert.equal(continuation.messages.at(-2).role,'tool')
  assert.equal(continuation.messages.at(-2).tool_call_id,'steer-exec')
  const steered=(await history('read',thread.id)).value
  assert.equal(steered.length,10,'Steer creates a real independent user turn')
  assert.equal(steered[6].text,'Steer first')
  assert.equal(steered[7].live.status,'completed')
  assert.equal(JSON.parse(continuation.messages.at(-2).content),1,'Completed exec result is retained before steering')
  assert.equal(steered[7].live.toolReceipts?.length??0,0,'Pure JS creates no fake workspace receipt')
  assert.equal(steered[8].text,'Steer instruction')
  assert.notEqual(steered[6].turnId,steered[8].turnId)
  assert.equal(steered[9].text,'Reply: Steer instruction')
  assert.ok(await js("!![...document.querySelectorAll('article[aria-label=You][data-editable=true] [data-message-body]')].find(el=>el.textContent==='Steer instruction')"),'Steering has the normal editable user message design')
  assert.equal((await pending()).length,0)
  await submit('Steer fallback','Send message')
  await until(()=>gates.has('Steer fallback'),'Fallback request held')
  await submit('Fallback next','Steer response')
  await until(async()=> (await pending()).length===1,'Fallback pending')
  gates.get('Steer fallback')()
  await until(()=>textSeen('Reply: Fallback next'),'Steer without tools sends after completion')
  await setMode('queue')
  await submit('Stop first','Send message')
  await until(()=>gates.has('Stop first'),'Stop request held')
  await submit('Wait after stop','Queue message')
  await until(async()=> (await pending()).length===1,'Stop fixture pending')
  await click('Stop response')
  await until(()=>js("[...document.querySelectorAll('[data-follow-up-queue] button')].some(b=>b.textContent.trim()==='Resume')"),'Queue paused on cancellation')
  assert.equal((await pending()).length,1)
  assert.equal(requests.some(body=>plain(body.messages.at(-1))==='Wait after stop'),false)
  await setMode('queue')
  await until(()=>js("[...document.querySelectorAll('[data-follow-up-queue] button')].some(b=>b.textContent.trim()==='Resume')"),'Queue restored paused')
  assert.equal((await pending()).length,1)
  assert.equal(requests.some(body=>plain(body.messages.at(-1))==='Wait after stop'),false)
  await js("[...document.querySelectorAll('[data-follow-up-queue] button')].find(b=>b.textContent.trim()==='Resume').click()")
  await until(()=>textSeen('Reply: Wait after stop'),'Resume sends saved pending message')
  assert.equal((await pending()).length,0)
  console.log('PASS: Native Queue FIFO, Steer at matched tool boundary, no-tool fallback, Stop and paused reload/resume')
}
main().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
