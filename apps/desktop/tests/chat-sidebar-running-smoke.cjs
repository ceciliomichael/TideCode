const {app, BrowserWindow, dialog}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot=fs.realpathSync(os.tmpdir())
const scratch=fs.mkdtempSync(path.join(tempRoot,'tidecode-sidebar-running-'))
const home=path.join(scratch,'home'),profile=path.join(scratch,'profile'),project=path.join(scratch,'Alpha')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
const key='fixture-deepseek-key'
const pending=[]
global.fetch=async(input,init)=>{
  const url=String(input)
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+key)
  if(url==='https://api.deepseek.com/v1/models')return new Response(JSON.stringify({object:'list',data:[{id:'deepseek-flash',name:'DeepSeek-V4.1-Flash',context_window:1048576,max_output_tokens:393216,input_modalities:['text','image'],output_modalities:['text'],effort:{supported_levels:['low','high','max'],default_level:'high'}}]}),{headers:{'content-type':'application/json'}})
  assert.equal(url,'https://api.deepseek.com/v1/chat/completions')
  const body=JSON.parse(init.body)
  return new Promise((resolve,reject)=>{
    init.signal?.addEventListener('abort',()=>reject(init.signal.reason),{once:true})
    pending.push(()=>resolve(new Response([[{content:'Done.'},null],[{},'stop']].map(([delta,finish_reason])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta,finish_reason}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})))
  })
}
async function until(fn,label){
  const deadline=performance.now()+20000
  while(performance.now()<deadline){const value=await fn();if(value)return value;await wait(60)}
  throw Error('Timed out: '+label)
}
app.once('quit',()=>{
  try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-sidebar-running-'))fs.rmSync(target,{recursive:true,force:true})}catch{}
})
app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
  win.setSize(1167,875)
  win.webContents.setZoomFactor(1)
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const click=(selector,text)=>until(()=>js((selector,text)=>{
    const node=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length&&(!text||el.textContent.trim()===text)&&!el.disabled)
    if(!node)return false;node.click();return true
  },selector,text),text??selector)
  const label=name=>click('button[aria-label="'+name+'"]')
  const fill=(name,value)=>until(()=>js((name,value)=>{
    const node=[...document.querySelectorAll('input,textarea')].find(el=>el.getAttribute('aria-label')===name&&el.getClientRects().length)
    if(!node||node.disabled)return false
    const setter=Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set
    setter.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));return true
  },name,value),name)
  const inspect=()=>js(()=>[...document.querySelectorAll('[data-active][data-pinned]')].map(row=>({
    active:row.dataset.active==='true',
    title:row.querySelector('[data-sidebar-item]')?.textContent.trim(),
    running:!!row.querySelector('[data-chat-thread-running]'),
    animation:row.querySelector('[data-chat-thread-running] svg')&&getComputedStyle(row.querySelector('[data-chat-thread-running] svg')).animationName,
  })))
  const expect=async(first,second)=>{
    const rows=await until(async()=>{
      const rows=await inspect()
      return first.every((running,index)=>rows.find(row=>row.title===['Hold first thread','Hold second thread'][index])?.running===running)&&(!second||rows.find(row=>row.title===second)?.active)?rows:false
    },'running sidebar rows '+JSON.stringify(first)+' with '+second+' active')
    for(const row of rows.filter(row=>row.running))assert.ok(row.animation&&row.animation!=='none','Visible spinner animates')
  }
  const send=async(message,count)=>{
    await fill('Message',message);await label('Send message')
    await until(()=>pending.length===count,'held provider response '+count)
  }
  await label('Settings')
  await until(()=>js(()=>{
    const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Providers')&&el.getClientRects().length)
    if(!item)return false;item.click();return true
  }),'Providers')
  await click('[data-provider="deepseek"] button','Connect')
  await fill('DeepSeek API key',key);await click('dialog[open] button','Connect')
  await until(()=>js(()=>!document.querySelector('dialog[open]')&&document.querySelector('[data-provider="deepseek"]')?.innerText.includes('Connected')),'provider connected')
  await click('button','Back to app')
  await label('Add project')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.innerText.includes('Start a conversation in Alpha')),'project selected')
  await send('Hold first thread',1)
  await expect([true],'Hold first thread')
  await label('New chat');await click('[data-command-id]','New thread')
  await send('Hold second thread',2)
  await expect([true,true],'Hold second thread')
  pending[0]()
  await expect([false,true],'Hold second thread')
  pending[1]()
  await expect([false,false],'Hold second thread')
  console.log('PASS: active and inactive running threads show spinners; completion clears each independently')
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})