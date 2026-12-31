const {app,BrowserWindow,dialog}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')
delete process.env.VITE_DEV_SERVER_URL
const tmp=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(tmp,'tidecode-live-context-'))
const home=path.join(root,'home'),profile=path.join(root,'profile'),project=path.join(root,'project')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
fs.writeFileSync(path.join(project,'AGENTS.md'),'Local workspace fixture.')
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
const model='live-context-fixture',url='http://127.0.0.1:18449/v1/chat/completions'
const reason='Unfinished reasoning '+('R'.repeat(6000))+' '
const answer='Completed answer '+('T'.repeat(2000))+' '
const requests=[]
let release,started
const encode=chunks=>new TextEncoder().encode(chunks.map(([delta,finish_reason])=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:1000,completion_tokens:80,total_tokens:1080}}:{})})+'\n\n').join(''))
const done=new TextEncoder().encode('data: [DONE]\n\n')
const headers={'content-type':'text/event-stream'}
global.fetch=async(input,init)=>{
 assert.equal(String(input),url)
 const body=JSON.parse(init.body);requests.push(body)
 const number=requests.length
 if(number>=4)return new Response(JSON.stringify({error:{message:"Fixture request rejected"}}),{status:400,headers:{"content-type":"application/json"}})
 if(number===3){
   assert.ok(!JSON.stringify(body.messages).includes('Unfinished reasoning'),'Stopped reasoning not replayed')
   return new Response(new ReadableStream({start(controller){controller.enqueue(encode([[{content:answer},null],[{},'stop']]));controller.enqueue(done);controller.close()}}),{headers})
 }
 return new Response(new ReadableStream({start(controller){
   started=number
   controller.enqueue(encode([[{reasoning_content:number===1?'Complete thought '+('R'.repeat(1800))+' ':reason},null]]))
   let closed=false
   const close=()=>{if(closed)return;closed=true;try{controller.close()}catch{}}
   init.signal?.addEventListener('abort',close,{once:true})
   release=()=>{if(closed)return;controller.enqueue(encode([[{content:answer},null],[{},'stop']]));controller.enqueue(done);close()}
 }}),{headers})
}
async function until(fn,label){const end=performance.now()+30000;while(performance.now()<end){const value=await fn();if(value)return value;await wait(60)}throw Error('Timed out: '+label)}
app.once('quit',()=>{try{const target=fs.realpathSync(root);if(path.dirname(target)===tmp&&path.basename(target).startsWith('tidecode-live-context-'))fs.rmSync(target,{recursive:true,force:true})}catch{}})
app.whenReady().then(async()=>{
 await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
 const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
 const click=(selector)=>until(()=>js(selector=>{const node=[...document.querySelectorAll(selector)].find(n=>n.getClientRects().length&&!n.disabled);if(!node)return false;node.click();return true},selector),selector)
 const label=name=>click('button[aria-label="'+name+'"]')
 const fill=value=>until(()=>js(value=>{const n=[...document.querySelectorAll('textarea[aria-label="Message"]')].find(n=>n.getClientRects().length&&!n.disabled);if(!n)return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));return true},value),'composer')
 const count=()=>js(()=>Number([...document.querySelectorAll('[data-context-indicator]')].find(n=>n.getClientRects().length)?.dataset.contextUsed))
 await until(()=>js(()=>!!window.tidecodeAi),'bridge')
 await js(async(model)=>{
   const saved=await window.tidecodeAi.saveCustomProvider({name:'Live context fixture',baseURL:'http://127.0.0.1:18449/v1',apiKey:'',discovery:'manual',models:[model]})
   if(!saved.ok)throw Error(saved.message)
   const provider=saved.value.customProviders.find(p=>p.name==='Live context fixture')
   const updated=await window.tidecodeAi.updateCustomModel(provider.id,model,provider.models[0].reasoning,65536)
   if(!updated.ok)throw Error(updated.message)
   const enabled=await window.tidecodeAi.setModelEnabled(model,true,provider.id)
   if(!enabled.ok)throw Error(enabled.message)
   const settings=(await window.tidecodeSettings.read()).value
   Object.assign(settings,{chatModelSelection:{model:provider.id+':'+model,effort:''},contextCompaction:{enabled:false,thresholdMode:'percent',thresholdPercent:80,thresholdTokens:12000,retainTokens:5000,model:null}})
   { const saved = await window.tidecodeSettings.write(settings); if (!saved.ok) throw Error(saved.message) }
 },model)
 await win.webContents.reload()
 await label('Add project')
 await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Start a conversation in project')),'project selected')
 const initial=await until(async()=>{const n=await count();return n>0?n:false},'initial estimate')
 await js(()=>{window.contextEvents=[];window.tidecodeAi.onRunEvent(event=>{if(event.type==='context')window.contextEvents.push(event)})})
 const events=()=>js(()=>window.contextEvents)
 const begin=async(text,number)=>{
   await js(()=>{window.contextEvents=[]})
   await fill(text);await label('Send message')
   await until(()=>started===number,'request '+number)
   const admission=await until(async()=>{const e=(await events()).find(e=>!e.provisional);return e?.estimate},'admitted estimate')
   return admission
 }
 const first=await begin('Complete first response',1)
 assert.equal(first.systemTokens+first.preflightTokens,initial)
 assert.ok(first.systemTokens>0&&first.preflightTokens>0)
 await until(async()=>await count()>first.usedTokens+400,'Live complete reasoning counted')
 const thinking=await count()
 release()
 await until(async()=>await count()>thinking+300,'Live answer counted')
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Send message"]')),'first turn complete')
 const completed=await count()
 assert.ok(completed>first.usedTokens+900)
 const firstSaved=await js(async()=>{const list=await window.tidecodeChatHistory.list();return window.tidecodeChatHistory.read(list.value[0].id)})
 assert.equal(firstSaved.value.at(-1).live.usage.inputTokens,1000,'Provider usage remains recorded internally')
 const rect=await js(()=>{const n=[...document.querySelectorAll('[data-context-indicator]')].find(el=>el.getClientRects().length),r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})
 if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
 await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...rect,button:'none',buttons:0})
 const tooltip=await until(()=>js(()=>{const el=[...document.querySelectorAll('[role=tooltip]')].find(el=>el.matches(':popover-open')&&el.querySelector('[data-context-breakdown]'));return el&&{rows:[...el.querySelector('[data-context-breakdown]').children].map(row=>row.firstElementChild.textContent),text:el.textContent}}),'Context estimate tooltip')
 assert.deepEqual(tooltip.rows,['Chat history','System','Preflight'])
 assert.doesNotMatch(tooltip.text,/Last API input/)
 await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1,button:'none',buttons:0})
 const second=await begin('Stop unfinished response',2)
 await until(async()=>await count()>second.usedTokens+1300,'Live unfinished reasoning counted')
 await label('Stop response')
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Send message"]')),'Stopped response retained')
 assert.equal(await count(),second.usedTokens,'Stop restores retained request estimate')
 const saved=await js(async()=>{const list=await window.tidecodeChatHistory.list();return window.tidecodeChatHistory.read(list.value[0].id)})
 assert.ok(saved.ok)
 assert.equal(saved.value.at(-1).live.status,'cancelled')
 assert.equal(saved.value.at(-1).live.contextEstimate.usedTokens,second.usedTokens,'Stopped context persisted')
 await win.webContents.reload()
 await until(async()=>await count()===second.usedTokens,'Reload restores retained estimate')
 // Simulate a saved estimate from the previous app version, which stored
 // only the admitted input (not the last completed output).
 const {DatabaseSync}=require('node:sqlite')
 const db=new DatabaseSync(path.join(home,'.tidecode','chats.sqlite'))
 const stale={...second,systemTokens:second.systemTokens+second.preflightTokens,usedTokens:first.usedTokens}
 delete stale.preflightTokens
 stale.conversationTokens=stale.usedTokens-stale.systemTokens
 db.prepare('UPDATE turns SET context_json=? WHERE run_id=?').run(JSON.stringify(stale),saved.value.at(-1).live.id)
 db.close()
 await win.webContents.reload()
 const repaired=await until(async()=>{const n=await count();return n>first.usedTokens+700&&n<second.usedTokens+200?n:false},'Legacy history preview repaired from actual replay')
 assert.ok(repaired>stale.usedTokens)
 await fill('Finish after Stop');await label('Send message')
 await until(()=>requests.length===3,'Third provider request')
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Send message"]')),'Third response completed')
 console.log('PASS: native live reasoning and answer growth, exact initial fixed breakdown, Stop rollback and persistence, reload, repaired legacy estimate, and no replay of unfinished reasoning')
 // A terminal AI failure is captured once, independent of Chat/Editor view.
 await js(()=>{window.failureEvents=[];window.tidecodeAi.onRunEvent(event=>{if(event.type==='error')window.failureEvents.push(event)})})
 await fill('Fail the next synthetic provider request');await label('Send message')
 const failure=await until(()=>js(()=>window.failureEvents[0]),'Final synthetic provider error')
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Send message"]')),'Failed response retained')
 await label('Settings')
 await until(()=>js(()=>{const n=[...document.querySelectorAll('button')].find(n=>n.textContent.trim()==='Editor View'&&n.getClientRects().length);if(!n)return false;n.click();return true}),'Editor View settings')
 await until(()=>js(()=>{const n=[...document.querySelectorAll('button')].find(n=>n.textContent.trim()==='Back to app'&&n.getClientRects().length);if(!n)return false;n.click();return true}),'Back to app')
 await click('button[aria-label^="Notifications"]')
 await until(()=>js(message=>{const feed=document.querySelector('[aria-label="Notification center"]');return feed?.textContent.includes(message)&&feed.querySelectorAll('[data-severity="error"]').length===1},failure.message),'AI error available in Editor notifications')
 console.log('PASS: final synthetic AI error retains one notification across Chat and Editor views')

 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
setTimeout(()=>{console.error('Live context native smoke timed out');app.exit(1)},120000).unref()
