const { app, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
delete process.env.VITE_DEV_SERVER_URL
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-scroll-'))
const home = path.join(scratch, 'home'), profile = path.join(scratch, 'profile')
fs.mkdirSync(home); fs.mkdirSync(profile)
app.setPath('home', home); app.setPath('userData', profile)
const thread = {id:'scroll-fixture',title:'Scroll fixture',projectId:'chats',providerProfileId:'fixture-provider',updatedAt:Date.now(),pinned:false,archived:false}
const count = Number(process.env.TIDECODE_SCROLL_TURNS || '160')
const messages = Array.from({length:count}, (_,i)=>{
  const id = 'scroll-turn-'+i
  const text=['Example '+id,'This message retains its code, links, **bold text** and selection. Native scrolling should stay smooth.','A second paragraph for scroll height.','~~~ts','const value'+i+' = "'+'example '.repeat(15)+'"','console.log(value'+i+')','~~~','- Example line one\n- Example line two','[Link](https://example.com)'].join('\n\n')
  return [{role:'user',text:'Show '+id,turnId:id},{role:'assistant',text,turnId:id,live:{id,status:'completed',reasoning:'Reasoning for '+id,model:'fixture',startedAt:1700000000000,reasoningStartedAt:1700000000100,finishedAt:1700000001000}}]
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
  const opening=new Promise(resolve=>app.once('browser-window-created',(_,win)=>{
    win.hide(); win.setSize(1280,800); win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load',()=>resolve(win))
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await opening, cdp=win.webContents.debugger
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  async function until(fn){const deadline=Date.now()+20000;while(Date.now()<deadline){const value=await js(fn);if(value)return value;await wait(20)}throw Error('Timed out: '+fn)}
  await until(()=>!!document.querySelector('[aria-label="Conversation history"] button'))
  await js(()=>[...document.querySelectorAll('[aria-label="Conversation history"] button')].find(el=>el.textContent.trim()==='Scroll fixture').click())
  await until(()=>!!document.querySelector('[aria-label="Conversation"] article[aria-label="Assistant"] [data-response-body]'))
  await wait(1400)
  const initial=await js(()=>{const el=document.querySelector('[aria-label="Conversation"]'); const rect=el.getBoundingClientRect();return {x:Math.round(rect.x+12),y:Math.round(rect.y+rect.height*.5),top:el.scrollTop,range:el.scrollHeight-el.clientHeight,count:el.querySelectorAll('article').length}})
  assert.equal(initial.count,count*2); assert.ok(Math.abs(initial.range-initial.top)<=2)
  cdp.attach('1.3'); await cdp.sendCommand('Performance.enable')
  // Real native wheel input, stationary pointer over the transcript. The
  // renderer records the actual frame intervals and main-thread long tasks.
  await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:initial.x,y:initial.y})
  await wait(250)
  const metrics=async()=>Object.fromEntries((await cdp.sendCommand('Performance.getMetrics')).metrics.map(metric=>[metric.name,metric.value]))
  async function scroll(label,delta,steps){
    await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]')
      const state={frames:[],scrolls:0,last:performance.now(),longTasks:0}
      function frame(now){state.frames.push(now-state.last);state.last=now;state.raf=requestAnimationFrame(frame)}
      state.raf=requestAnimationFrame(frame)
      state.scroll=()=>state.scrolls++
      area.addEventListener('scroll',state.scroll,{passive:true})
      state.observer=new PerformanceObserver(list=>{state.longTasks+=list.getEntries().length})
      state.observer.observe({entryTypes:['longtask']})
      window.scrollMeasure=state
    })
    const before=await metrics(), started=performance.now()
    for(let i=0;i<steps;i++){
      await cdp.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',x:initial.x,y:initial.y,deltaX:0,deltaY:delta})
      await wait(8)
    }
    await wait(300)
    const after=await metrics()
    const renderer=await js(()=>{
      const state=window.scrollMeasure,area=document.querySelector('[aria-label="Conversation"]')
      cancelAnimationFrame(state.raf);state.observer.disconnect();area.removeEventListener('scroll',state.scroll)
      const intervals=state.frames.slice(1).sort((a,b)=>a-b)
      return {scrolls:state.scrolls,frames:intervals.length,p50:intervals[Math.floor(intervals.length*.50)],p95:intervals[Math.floor(intervals.length*.95)],max:intervals.at(-1),over24:intervals.filter(x=>x>24).length,longTasks:state.longTasks,top:area.scrollTop,range:area.scrollHeight-area.clientHeight}
    })
    console.log(JSON.stringify({label,elapsedMs:Math.round(performance.now()-started),...renderer,...Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount'].map(key=>[key,Math.round((after[key]-before[key])*1000)/1000]))}))
    assert.ok(renderer.scrolls>steps/4,'Native wheel scrolling did not occur')
    return renderer
  }
  const up=await scroll('up',-180,100)
  assert.ok(initial.top-up.top>8000)
  assert.ok(await js(()=>!!document.querySelector('button[aria-label="Jump to latest"]')||[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Jump to latest'))))
  const down=await scroll('down',180,95)
  assert.ok(down.top>up.top+7000)
  await js(()=>{const area=document.querySelector('[aria-label="Conversation"]'); area.scrollTop=0})
  await wait(300)
  assert.ok(await js(()=>document.querySelector('[aria-label="Conversation"]')?.scrollTop<2))
  const selected=await js(()=>{const el=document.querySelector('[aria-label="Messages"]');const range=document.createRange();range.selectNodeContents(el);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);const text=selection.toString();selection.removeAllRanges();return text.includes('Show scroll-turn-0')&&text.includes('Example scroll-turn-'+(el.querySelectorAll('article').length/2-1))})
  assert.ok(selected,'Entire transcript retains native selection')
  await js(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Jump to latest')).click())
  await until(()=>{const area=document.querySelector('[aria-label="Conversation"]');return Math.abs(area.scrollHeight-area.clientHeight-area.scrollTop)<=2})
  console.log('PASS: real wheel scrolling, bottom follow, Jump to latest, and native full transcript selection')
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
app.on('quit',()=>{try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-scroll-'))fs.rmSync(target,{recursive:true,force:true})}catch{}})
