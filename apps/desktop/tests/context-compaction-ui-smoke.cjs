const {app, BrowserWindow, dialog, ipcMain}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot=fs.realpathSync(os.tmpdir())
const scratch=fs.mkdtempSync(path.join(tempRoot,'tidecode-compaction-ui-'))
const home=path.join(scratch,'home'),profile=path.join(scratch,'profile'),project=path.join(scratch,'Alpha')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
const key='fixture-deepseek-key'
const starts=[], queue=[]
let persistedThread, persistedMessages, persistedActivity, queuedSnapshot
let reloadHistory=false
const register=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,callback)=>register(channel,(event,...args)=>{
  if(channel==='tidecode:ai:start'){
    const request=args[0]; starts.push(request)
    if(request.followUpId){const index=queue.findIndex(item=>item.id===request.followUpId);if(index>=0)queue.splice(index,1)}
    return {ok:true,value:{text:request.text}}
  }
  if(channel==='tidecode:ai:follow-ups')return {ok:true,value:queue}
  if(channel==='tidecode:ai:enqueue-follow-up'){
    const [runId,input]=args,run=starts.find(item=>item.id===runId)
    assert.ok(run)
    const entry={...input,runId,threadId:run.threadId,projectId:run.projectId,profileId:run.profileId,model:input.model??run.model,approvalMode:input.approvalMode??run.approvalMode}
    queue.push(entry);queuedSnapshot=structuredClone(entry.contextCompaction)
    return {ok:true,value:entry}
  }
  if(reloadHistory&&channel==='tidecode:chat:list')return {ok:true,value:[persistedThread]}
  if(reloadHistory&&channel==='tidecode:chat:read'&&args[0]===persistedThread.id)return {ok:true,value:persistedMessages}
  if(reloadHistory&&channel==='tidecode:chat:read-activity'&&args[0]===persistedThread.id)return {ok:true,value:persistedActivity}
  return callback(event,...args)
})
global.fetch=async(input,init)=>{
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+key)
  assert.equal(String(input),'https://api.deepseek.com/v1/models')
  const model=(id,name)=>({id,name,context_window:1048576,max_output_tokens:393216,input_modalities:['text'],output_modalities:['text'],effort:{supported_levels:['low','high','max'],default_level:'high'}})
  return new Response(JSON.stringify({object:'list',data:[model('deepseek-flash','DeepSeek Flash fixture'),model('deepseek-v4-pro','DeepSeek Pro fixture')]}),{headers:{'content-type':'application/json'}})
}
async function until(fn,label){
  const deadline=performance.now()+20000
  while(performance.now()<deadline){const value=await fn();if(value)return value;await wait(60)}
  throw Error('Timed out: '+label)
}
app.once('quit',()=>{
  try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-compaction-ui-'))fs.rmSync(target,{recursive:true,force:true})}catch{}
})
app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
  win.setSize(1000,710)
  win.webContents.setBackgroundThrottling(false)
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
  await label('Settings')
  await until(()=>js(()=>{
    const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Providers')&&el.getClientRects().length)
    if(!item)return false;item.click();return true
  }),'Providers')
  await click('[data-provider="deepseek"] button','Connect')
  await fill('DeepSeek API key',key);await click('dialog[open] button','Connect')
  await until(()=>js(()=>!document.querySelector('dialog[open]')&&document.querySelector('[data-provider="deepseek"]')?.innerText.includes('Connected')),'provider connected')
  const nav=name=>until(()=>js(name=>{
    const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith(name)&&el.getClientRects().length)
    if(!item)return false;item.click();return true
  },name),name)
  const choose=async(name,text)=>{
    await wait(180)
    await click('dialog[open] [role="combobox"][aria-label="'+name+'"]')
    try{await until(()=>js(text=>{const option=[...document.querySelectorAll('[role="option"]')].find(el=>el.getClientRects().length&&el.textContent.trim().includes(text));if(!option)return false;option.click();return true},text),name+' '+text)}
    catch(error){console.log('picker state',await js(()=>({options:[...document.querySelectorAll('[role="option"]')].filter(el=>el.getClientRects().length).map(el=>el.textContent),dialog:document.querySelector('dialog[open]')?.innerText})));throw error}
  }
  const settings=()=>js(()=>JSON.parse(localStorage.getItem('tidecode.app-settings.v1')??'{}'))
  const config=async()=>{await nav('Configurations');await label('Configure context compaction')}
  await nav('Configurations')
  const cards=await until(()=>js(()=>{
    const names=['Configure Git commit and pull request','Configure context compaction']
    if(!names.every(name=>document.querySelector('button[aria-label="'+name+'"]')))return false
    return names.map(name=>{
      const button=document.querySelector('button[aria-label="'+name+'"]')
      const card=button?.closest('[data-variant="outline"]')
      const rect=card?.getBoundingClientRect()
      return {top:rect?.top,bottom:rect?.bottom,border:card?getComputedStyle(card).borderTopWidth:null,count:card?.querySelectorAll(':scope > button').length}
    })
  }),'Configuration card layout')
  assert.ok(cards.every(card=>card.count===1&&parseFloat(card.border)>0),'Independent outlined configuration cards: '+JSON.stringify(cards))
  assert.ok(Math.abs(cards[1].top-cards[0].bottom-10)<0.1,'Matching card spacing')
  await config()
  assert.ok(await js(()=>document.querySelector('dialog[open]').innerText.includes('Use chat model')))
  assert.ok(await js(()=>document.querySelector('dialog[open]').innerText.includes('older context is sent to that provider')))
  await choose('Compaction threshold','Absolute tokens')
  await fill('Threshold (tokens)','1024');await fill('Retain recent context (tokens)','5000')
  assert.equal(await js(()=>[...document.querySelectorAll('dialog[open] button')].find(el=>el.textContent.trim()==='Save')?.disabled),true,'Invalid absolute threshold is not saved')
  await fill('Retain recent context (tokens)','512');await fill('Threshold (tokens)','8192')
  await choose('Summary model','DeepSeek Pro fixture')
  await choose('Reasoning effort','Max')
  await click('dialog[open] button','Save')
  const original=await until(async()=>{const value=(await settings()).contextCompaction;return value?.thresholdMode==='tokens'?value:false},'compaction preferences stored')
  assert.equal(original.enabled,true);assert.equal(original.thresholdTokens,8192);assert.equal(original.retainTokens,512);assert.equal(original.model.modelId,'deepseek-v4-pro');assert.equal(original.model.effort,'max')
  await label('Configure Git commit and pull request')
  assert.ok(await js(()=>document.querySelector('dialog[open]').innerText.includes('Blank commits use staged changes only')))
  await label('Close dialog')
  await click('button','Back to app')
  await win.webContents.reload()
  await until(()=>js(()=>JSON.parse(localStorage.getItem('tidecode.app-settings.v1')??'{}').contextCompaction?.thresholdTokens===8192),'settings persisted after reload')
  await label('Add project')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.innerText.includes('Start a conversation in Alpha')),'project selected')
  await fill('Message','Compaction UI fixture');await label('Send message')
  await until(()=>starts.length===1,'first start captured')
  assert.deepEqual(starts[0].contextCompaction,original)
  const send=(request,type,fields={},at=Date.now())=>win.webContents.send('tidecode:ai:run-event',{id:request.id,type,at,...fields})
  const request=starts[0], started=Date.now()
  const estimate=usedTokens=>({usedTokens,conversationTokens:usedTokens-1200,systemTokens:1200,contextWindowTokens:16384,characterEstimate:true,canonicalSystemEstimate:true})
  const context=async(tokens)=>until(()=>js(tokens=>[...document.querySelectorAll('[data-context-indicator]')].some(el=>el.getClientRects().length&&Number(el.dataset.contextUsed)===tokens),tokens),'context ring '+tokens)
  send(request,'context',{estimate:estimate(12000)});await context(12000)
  send(request,'reasoning',{delta:'First thinking segment.'},started+10)
  await until(()=>js(()=>!!document.querySelector('[data-activity-kind="reasoning"] [data-running="true"]')),'reasoning started')
  send(request,'compacting',{},started+110)
  await until(()=>js(()=>!!document.querySelector('[data-compacting-context]')&&!document.querySelector('[data-activity-kind="reasoning"] [data-running="true"]')),'dedicated compaction status and reasoning stopped')
  await fill('Message','Queued next message');await label('Queue message')
  await until(()=>queue.length===1,'follow-up queued')
  assert.deepEqual(queuedSnapshot,original,'follow-up captures current preferences')
  await label('Settings');await config();await choose('Automatic compaction','Off');await click('dialog[open] button','Save')
  const off=await until(async()=>{const value=(await settings()).contextCompaction;return value?.enabled===false?value:false},'changed global preferences while active')
  assert.equal(off.enabled,false)
  await click('button','Back to app');await context(12000)
  const receipt={id:'fixture-compaction',kind:'compaction',label:'Context compacted',beforeTokens:12000,afterTokens:3500,model:'DeepSeek Pro fixture',summary:'Older workspace facts preserved.',at:started+1010}
  send(request,'context',{estimate:estimate(3500)},started+1010);send(request,'tool',{receipts:[receipt]},started+1010)
  await context(3500)
  await until(()=>js(()=>!document.querySelector('[data-compacting-context]')&&!!document.querySelector('[data-activity-kind="compaction"]')),'summary receipt replaces loading status')
  await click('[data-activity-kind="compaction"] button')
  await until(()=>js(()=>document.querySelector('[aria-label="Compaction summary"]')?.innerText.includes('Older workspace facts preserved.')),'expand summary')
  send(request,'reasoning',{delta:'Second thinking segment.'},started+1100)
  await until(()=>js(()=>[...document.querySelectorAll('[data-worked-steps] > [data-activity-kind]')].map(el=>el.dataset.activityKind).join(',')==='reasoning,compaction,reasoning'),'exact chronological activity boundaries')
  send(request,'text',{delta:'Compaction fixture complete.'},started+1200)
  await until(()=>js(()=>document.querySelector('[data-response-body]')?.innerText.includes('Compaction fixture complete.')),'final assistant response')
  send(request,'completed',{},started+1300)
  await until(()=>starts.length===2,'queued turn starts')
  assert.deepEqual(starts[1].contextCompaction,original,'queued continuation retains original configuration despite changed settings')
  send(starts[1],'text',{delta:'Queued turn complete.'});send(starts[1],'completed')
  const reasoning='First thinking segment.Second thinking segment.'
  const split='First thinking segment.'.length
  const reasoningSegments=[{start:0,end:split,startedAt:started+10,finishedAt:started+110,receiptIndex:0},{start:split,end:reasoning.length,startedAt:started+1100,finishedAt:started+1200,receiptIndex:1}]
  persistedThread={id:request.threadId,title:'Compaction UI fixture',projectId:request.projectId,providerProfileId:request.profileId,updatedAt:started+1300,pinned:false,archived:false}
  persistedMessages=[{role:'user',text:request.text,turnId:request.id},{role:'assistant',text:'Compaction fixture complete.',turnId:request.id,live:{id:request.id,status:'completed',activityDeferred:true,reasoning:'',model:request.model,startedAt:started,finishedAt:started+1300,contextEstimate:estimate(3500)}}]
  persistedActivity={reasoning,reasoningSegments,toolReceipts:[receipt]}
  reloadHistory=true
  await win.webContents.reload()
  await until(()=>js(()=>[...document.querySelectorAll('[aria-label="Conversation history"] button')].some(el=>el.textContent.includes('Compaction UI fixture'))),'reloaded history')
  await click('[aria-label="Conversation history"] button','Compaction UI fixture')
  await until(()=>js(()=>document.querySelector('[data-response-body]')?.innerText.includes('Compaction fixture complete.')),'reopened response')
  await context(3500)
  await click('[data-activity-kind="work"] button')
  await click('[data-activity-kind="compaction"] button')
  await until(()=>js(()=>document.querySelector('[aria-label="Compaction summary"]')?.innerText.includes('Older workspace facts preserved.')),'deferred history reveals saved compaction')
  console.log('PASS: native configuration model/effort/threshold/validation/reload, pinned queued settings, actual live compacting status, context drop, chronological marker and deferred history')
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
