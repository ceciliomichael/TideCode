const { app, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
delete process.env.VITE_DEV_SERVER_URL
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-scroll-anchor-test-'))
const home = path.join(scratch, 'home'), profile = path.join(scratch, 'profile')
fs.mkdirSync(home); fs.mkdirSync(profile)
app.setPath('home', home); app.setPath('userData', profile)
const thread = {id:'scroll-fixture',title:'Scroll fixture',projectId:'chats',providerProfileId:'fixture-provider',updatedAt:Date.now(),pinned:false,archived:false}
const messages = Array.from({length:6}, (_,i)=>{
  const id = 'scroll-turn-'+i
  const source = Array.from({length:25}, (_,j)=>`const value${i}_${j} = "${'wide code '.repeat(15)}";`).join('\n')
  const columns = Array.from({length:8},(_,j)=>`Very wide column heading ${j+1}`)
  const table = `|${columns.join('|')}|\n|${columns.map(()=> '---').join('|')}|\n|${columns.map((_,j)=>`long value ${j+1} ${'wide '.repeat(6)}`).join('|')}|`
  const text = `Wide code ${i}\n\n~~~js\n${source}\n~~~\n\n${table}\n\nA trailing paragraph for scroll.`
  return [{role:'user',text:'Show '+id,turnId:id},{role:'assistant',text,turnId:id,live:{id,status:'completed',reasoning:'',model:'fixture',startedAt:1700000000000,finishedAt:1700000001000}}]
}).flat()
const register=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,callback)=>register(channel,(event,...args)=>{
  if(channel==='tidecode:chat:list') return {ok:true,value:[thread]}
  if(channel==='tidecode:chat:read' && args[0]===thread.id) return {ok:true,value:messages}
  return callback(event,...args)
})
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function run(){
  await app.whenReady()
  const ready=new Promise(resolve=>app.once('browser-window-created',(_,win)=>{
    win.hide(); win.setSize(1280,900); win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load',()=>resolve(win))
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await ready, cdp=win.webContents.debugger
  cdp.attach('1.3')
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  async function until(fn){const deadline=Date.now()+20000;while(Date.now()<deadline){const value=await js(fn);if(value)return value;await wait(20)}throw Error('Timed out: '+fn)}
  await until(()=>!!document.querySelector('[aria-label="Conversation history"] button'))
  await js(()=>[...document.querySelectorAll('[aria-label="Conversation history"] button')].find(el=>el.textContent.trim()==='Scroll fixture').click())
  await until(()=>!!document.querySelector('[aria-label="Conversation"] [data-code-block] pre'))
  for (const zoom of [1,1.25,1.5]){
    win.webContents.setZoomFactor(zoom)
    await wait(120)
    const outerPoint=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();return{x:Math.floor(a.left+16),y:Math.floor(a.top+a.height/2)}})
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...outerPoint})
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',...outerPoint,deltaX:0,deltaY:-600})
    await until(()=>document.querySelector('[aria-label="Conversation"]').getAttribute('data-chat-following')==='false')
    const point=await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]'), pre=area.querySelectorAll('[data-code-block] pre')[2]
      pre.scrollIntoView({block:'center',inline:'nearest'}); pre.scrollLeft=0
      const r=pre.getBoundingClientRect(),a=area.getBoundingClientRect();
      return {x:Math.round(r.left+Math.min(40,r.width/2)),y:Math.round(Math.max(a.top+20,Math.min(a.bottom-20,r.top+Math.min(60,r.height/2))))}
    })
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...point})
    await until(()=>!!document.querySelector('[data-code-block] [data-ss-scrollbar-thumb="horizontal"]'))
    const geometry=await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]'), h=document.querySelector('[data-code-block] [data-ss-scrollbar-thumb="horizontal"]'), block=h.closest('[data-code-block]'), pre=block.querySelector('pre');
      const b=pre.getBoundingClientRect(),thumb=h.getBoundingClientRect(), old=area.scrollTop
      area.scrollTop=old+38
      // Deliberately measure before any scroll event or requestAnimationFrame can run.
      // The scrollbar must move exactly with its code surface immediately.
      const b2=pre.getBoundingClientRect(),thumb2=h.getBoundingClientRect()
      return {delta:area.scrollTop-old,codeShift:b2.bottom-b.bottom,thumbShift:thumb2.bottom-thumb.bottom,wallGap:thumb.bottom-b.bottom,host:h.parentElement.parentElement===block,space:pre.offsetHeight-pre.clientHeight}
    })
    console.log(JSON.stringify({zoom,geometry})); assert.ok(geometry.host,JSON.stringify(geometry));assert.ok(geometry.delta>20,JSON.stringify(geometry))
    assert.ok(Math.abs(geometry.thumbShift-geometry.codeShift)<1,JSON.stringify(geometry))
    assert.ok(Math.abs(geometry.wallGap)<1,JSON.stringify(geometry));assert.ok(geometry.space<=1,JSON.stringify(geometry))
    // Hover the conversation (not the inner code scroller), then verify its
    // vertical overlay is owned by the stationary viewport and follows wheels.
    const p=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();return{x:Math.floor(a.left+16),y:Math.floor(a.top+a.height/2)}})
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...p})
    await until(()=>!!document.querySelector('[data-ss-scrollbar-host]:has(> [aria-label="Conversation"]) > [data-ss-scrollbar-layer] [data-ss-scrollbar-thumb="vertical"]'))
    const before=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]'),v=document.querySelector('[data-ss-scrollbar-host]:has(> [aria-label="Conversation"]) > [data-ss-scrollbar-layer] [data-ss-scrollbar-thumb="vertical"]');return{top:a.scrollTop,y:v.getBoundingClientRect().top}})
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',...p,deltaX:0,deltaY:300})
    await wait(200)
    const after=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]'),v=document.querySelector('[data-ss-scrollbar-host]:has(> [aria-label="Conversation"]) > [data-ss-scrollbar-layer] [data-ss-scrollbar-thumb="vertical"]');return{top:a.scrollTop,y:v.getBoundingClientRect().top}})
    assert.ok(after.top>before.top&&after.y>before.y,JSON.stringify({before,after}))
    console.log(JSON.stringify({zoom,...geometry,verticalScroll:after.top-before.top,verticalThumbShift:after.y-before.y}))
    const tablePoint=await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]'),table=area.querySelectorAll('table')[2],scroll=table.parentElement
      table.scrollIntoView({block:'center',inline:'nearest'});scroll.scrollLeft=0
      const r=scroll.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
    })
    await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...tablePoint})
    await until(()=>[...document.querySelectorAll('[data-ss-scrollbar-thumb="horizontal"]')].some(h=>h.parentElement.parentElement.querySelector('table')&&!h.parentElement.parentElement.querySelector('[data-code-block]')))
    const tableGeometry=await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]'),table=area.querySelectorAll('table')[2],scroll=table.parentElement,host=table.closest('[data-ss-scrollbar-host]'),thumb=host.querySelector('[data-ss-scrollbar-thumb="horizontal"]')
      const b=scroll.getBoundingClientRect(),h=thumb.getBoundingClientRect();area.scrollTop+=30
      return{codeShift:scroll.getBoundingClientRect().bottom-b.bottom,thumbShift:thumb.getBoundingClientRect().bottom-h.bottom,wallGap:h.bottom-b.bottom,local:thumb.parentElement.parentElement===host,gutter:scroll.offsetHeight-scroll.clientHeight}
    })
    assert.ok(tableGeometry.local&&Math.abs(tableGeometry.codeShift)>20&&Math.abs(tableGeometry.thumbShift-tableGeometry.codeShift)<1&&Math.abs(tableGeometry.wallGap)<1&&tableGeometry.gutter===0,JSON.stringify(tableGeometry))
    console.log(JSON.stringify({zoom,tableGeometry}))
  }
  console.log('PASS: real chat Markdown nested scrollbar stays attached synchronously, no gutter, native wheel updates, three zoom levels')
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
app.on('quit',()=>{try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-scroll-anchor-test-'))fs.rmSync(target,{recursive:true,force:true})}catch{}})
