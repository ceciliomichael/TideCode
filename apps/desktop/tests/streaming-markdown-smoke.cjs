const {app, BrowserWindow, dialog, ipcMain}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot=fs.realpathSync(os.tmpdir())
const scratch=fs.mkdtempSync(path.join(tempRoot,'tidecode-streamed-markdown-'))
const home=path.join(scratch,'home'),profile=path.join(scratch,'profile'),project=path.join(scratch,'Alpha')
for(const folder of [home,profile,project])fs.mkdirSync(folder)
app.setPath('home',home);app.setPath('userData',profile)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
const key='fixture-deepseek-key'
// Feed precise, held chunks through the actual preload/renderer event path.
// Provider smoothing would otherwise coalesce the very intermediate states
// this visual regression is intended to measure. Everything is isolated.
let startRequest
const register=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,callback)=>register(channel,(event,...args)=>{
  if(channel==='tidecode:ai:start'){
    startRequest=args[0]
    return {ok:true,value:{text:startRequest.text}}
  }
  if(channel==='tidecode:ai:cancel'){
    assert.equal(args[0],startRequest.id)
    event.sender.send('tidecode:ai:run-event',{type:'cancelled',id:startRequest.id,at:Date.now()})
    return {ok:true}
  }
  return callback(event,...args)
})
global.fetch=async(input,init)=>{
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+key)
  assert.equal(String(input),'https://api.deepseek.com/v1/models')
  return new Response(JSON.stringify({object:'list',data:[{id:'deepseek-flash',name:'DeepSeek-V4.1-Flash',context_window:1048576,max_output_tokens:393216,input_modalities:['text','image'],output_modalities:['text'],effort:{supported_levels:['low','high','max'],default_level:'high'}}]}),{headers:{'content-type':'application/json'}})
}
async function until(fn,label){
  const deadline=performance.now()+20000
  while(performance.now()<deadline){const value=await fn();if(value)return value;await wait(60)}
  throw Error('Timed out: '+label)
}
app.once('quit',()=>{
  try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-streamed-markdown-'))fs.rmSync(target,{recursive:true,force:true})}catch{}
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
  await click('button','Back to app')
  await label('Add project')
  await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.innerText.includes('Start a conversation in Alpha')),'project selected')
  const editor=process.argv.includes('--editor')
  if(editor){
    await label('Settings')
    await until(()=>js(()=>{
      const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('General')&&el.getClientRects().length)
      if(!item)return false;item.click();return true
    }),'General')
    await click('button','Editor View')
    await click('button','Back to app')
    await until(()=>js(()=>[...document.querySelectorAll('textarea[aria-label="Message"]')].some(el=>el.getClientRects().length)),'Editor conversation opened')
  }
  const baseline=process.argv.includes('--baseline')
  await fill('Message','Slow Markdown fixture');await label('Send message')
  await until(()=>!!startRequest,'run started')
  const send=(type,fields={})=>win.webContents.send('tidecode:ai:run-event',{type,id:startRequest.id,at:Date.now(),...fields})
  const stream={append(delta){if(Object.hasOwn(delta,'reasoning_content'))send('reasoning',{delta:delta.reasoning_content});else send('text',{delta:delta.content})},finish(){send('completed')}}
  const snapshot=()=>js(()=>{
    const body=[...document.querySelectorAll('[data-response-body]')].find(el=>el.getClientRects().length)
    const reasoning=[...document.querySelectorAll('[data-activity-kind="reasoning"]')].find(el=>el.getClientRects().length)
    const describe=el=>el?{height:el.getBoundingClientRect().height,content:el.innerText,headings:[...el.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h=>[h.tagName,h.textContent]),headingAnchors:[...el.querySelectorAll('h1 button,h2 button,h3 button,h4 button,h5 button,h6 button')].length,links:[...el.querySelectorAll('a')].map(a=>a.href),table:!!el.querySelector('table'),codeBlocks:[...el.querySelectorAll('[data-code-block]')].map(code=>({height:code.getBoundingClientRect().height,static:code.querySelector('[data-code-viewer]')?.dataset.codeViewer==='static'})),diagrams:el.querySelectorAll('[data-diagram-title]').length,streaming:!!el.querySelector('[data-markdown-streaming="true"]')}:null
    return {body:describe(body),reasoning:describe(reasoning)}
  })
  const seen=async(text,kind='body')=>until(async()=>{const state=await snapshot();return state[kind]?.content.includes(text)?state[kind]:false},text)
  const append=async(text,marker,kind='body')=>{stream.append(kind==='reasoning'?{reasoning_content:text}:{content:text});return seen(marker,kind)}
  await append('Reasoning explanation stays a normal paragraph.\n','Reasoning explanation','reasoning')
  stream.append({reasoning_content:'- '});await wait(1000)
  const reasonDraft=(await snapshot()).reasoning
  if(!baseline)assert.equal(reasonDraft.headings.length,0,'No provisional Setext heading while reasoning')
  await append('Reason bullet.\n','Reason bullet','reasoning')
  const first='A long ordinary paragraph should not change into a larger heading while the model types a list. It needs to keep its natural line wrapping on a narrow panel.'
  const plain=await append(first+'\n',first)
  stream.append({content:'- '});await wait(1200)
  const partial=(await snapshot()).body
  if(process.argv.includes('--cancel')){
    assert.equal(partial.streaming,true)
    assert.equal(partial.headings.length,0)
    await label('Stop response')
    const settled=await until(async()=>{
      const value=(await snapshot()).body
      return value&&!value.streaming&&value.headings.some(([tag])=>tag==='H2')?value:false
    },'cancel settles exact partial Markdown source')
    assert.ok(settled.content.includes(first))
    assert.equal(settled.headingAnchors,0)
    console.log('PASS: Stop response restores the normal renderer for the exact incomplete source')
    app.exit(0);return
  }
  const bullet=await append('First item.\n\n','First item.')
  console.log(JSON.stringify({baseline,editor,plain:{height:plain.height,headings:plain.headings},partial:{height:partial.height,headings:partial.headings,content:partial.content},bullet:{height:bullet.height,headings:bullet.headings},reasoningDraft:reasonDraft?.headings}))
  if(baseline){assert.ok(partial.headings.some(([tag])=>tag==='H2'),'Reproduced unstable Setext heading');stream.finish();app.exit(0);return}
  assert.equal(partial.headings.length,0,'Do not expand ordinary paragraph into provisional heading')
  assert.equal(partial.height,plain.height,'No provisional heading layout jump')
  let value=await append('# Finished heading\n\n','Finished heading')
  assert.equal(value.headingAnchors,0,'Chat headings have no section link control')
  await append('See [the guide](https://example.com/very-long-','the guide')
  await wait(1000);value=(await snapshot()).body
  assert.ok(!value.content.includes('https://example.com/very-long-'),'Unfinished link URL not displayed as raw long text')
  value=await append('destination) for details.\n\n','for details.')
  assert.ok(value.links.includes('https://example.com/very-long-destination'),'Completed link remains a real link')
  await append('| Name | Value |\n','Name | Value')
  stream.append({content:'| --- | --- '});await wait(1000);value=(await snapshot()).body
  assert.equal(value.table,false,'A delimiter row still being typed is not a settled table')
  value=await append('|\n| Atlas | 42 |\n\n','Atlas')
  assert.equal(value.table,true,'Complete GFM table renders')
  value=await append('~~~ts filename=sample.ts\nconst message = "hello";\n','const message')
  assert.equal(value.codeBlocks.at(-1)?.static,true,'Open fence remains a static code surface')
  const codeHeight=value.codeBlocks.at(-1).height
  value=await append('console.log(message);\n','console.log(message)')
  assert.ok(value.codeBlocks.at(-1).height>=codeHeight,'Code surface grows with lines')
  await append('~~~\n\n~~~mermaid\ngraph TD\n  A --> B\n','A --> B')
  value=(await snapshot()).body
  assert.equal(value.diagrams,0,'No diagram renderer while its fence remains open')
  await append('~~~\n\nFinal message.\n','Final message.')
  await until(()=>js(()=>{
    const area=[...document.querySelectorAll('[aria-label="Conversation"]')].find(el=>el.getClientRects().length)
    return area&&Math.abs(area.scrollHeight-area.clientHeight-area.scrollTop)<=2
  }),'bottom-follow stays at latest')
  stream.finish()
  await until(()=>js(()=>[...document.querySelectorAll('button[aria-label="Send message"]')].some(el=>el.getClientRects().length)),'turn complete')
  value=(await snapshot()).body
  assert.equal(value.streaming,false,'Completion restores canonical Markdown')
  assert.equal(value.headingAnchors,0)
  assert.equal(value.table,true)
  assert.ok(value.links.includes('https://example.com/very-long-destination'))
  assert.ok(value.content.includes('Final message.'))
  console.log('PASS: slow native IPC stream, reasoning and answer, no provisional Setext expansion, heading links absent, link/table/code/diagram and exact finished text')
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
