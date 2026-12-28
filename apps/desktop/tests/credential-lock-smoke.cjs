// Native Electron integration fixture. Uses a separate temporary home, a
// synthetic custom provider and an actual cross-process credential lock.
const { app } = require('electron')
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
const settings = path.join(home, '.tidecode', 'v2')
const credentialDirectory = path.join(settings, 'ai')
const projectId = randomUUID(), threadId = randomUUID()
mkdirSync(profile)
mkdirSync(project)
mkdirSync(settings, {recursive:true})
writeFileSync(path.join(settings,'projects.json'),JSON.stringify({version:1,projects:[{id:projectId,root:project}]}))
app.setPath('home', home)
app.setPath('userData', profile)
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
  const opened=new Promise(resolve=>app.once('browser-window-created',(_event,win)=>{
    win.hide();win.webContents.setBackgroundThrottling(false)
    const loaded=new Promise((done,reject)=>{
      win.webContents.once('did-finish-load',done)
      win.webContents.once('did-fail-load',(_event,code,description)=>reject(new Error(code+': '+description)))
    })
    resolve({win,loaded})
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const {win,loaded}=await opened
  await loaded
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
  console.log('PASS: Native custom sends and replacements bypass a live cross-process credential lock; mutations wait and persisted selection is validated')
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
