const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot=fs.realpathSync(os.tmpdir())
const scratch=fs.mkdtempSync(path.join(tempRoot,'tidecode-model-scroll-'))
const home=path.join(scratch,'home'),profile=path.join(scratch,'profile')
fs.mkdirSync(home);fs.mkdirSync(profile)
app.setPath('home',home);app.setPath('userData',profile)
app.once('quit',()=>{
  try {
    const real=fs.realpathSync(scratch)
    if(path.dirname(real)===tempRoot&&path.basename(real).startsWith('tidecode-model-scroll-'))fs.rmSync(real,{recursive:true,force:true})
  } catch {}
})

async function until(fn,label) {
  const deadline=performance.now()+20000
  while(performance.now()<deadline){const value=await fn();if(value)return value;await wait(60)}
  throw Error('Timed out: '+label)
}

app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'desktop window')
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const click=async(selector)=>until(()=>js(selector=>{
    const el=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length&&!el.disabled)
    if(!el)return false
    el.click();return true
  },selector),selector)
  const setQuery=async(query)=>js(query=>{
    const input=document.querySelector('input[aria-label="Search models"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,query)
    input.dispatchEvent(new Event('input',{bubbles:true}))
  },query)
  const inspect=()=>js(()=>{
    const main=document.querySelector('main[aria-label="Settings content"]')
    const list=document.querySelector('[aria-label="Model catalog"]')
    const input=document.querySelector('input[aria-label="Search models"]')
    if(!main||!list||!input)return null
    const mainRect=main.getBoundingClientRect(),listRect=list.getBoundingClientRect()
    return {
      mainScroll:main.scrollHeight-main.clientHeight,mainTop:main.scrollTop,
      listScroll:list.scrollHeight-list.clientHeight,listTop:list.scrollTop,
      listBottom:listRect.bottom,mainBottom:mainRect.bottom,
      searchTop:input.getBoundingClientRect().top,searchBottom:input.getBoundingClientRect().bottom,
      listStart:listRect.top,headerTop:list.firstElementChild.getBoundingClientRect().top,
      height:listRect.height,rowCount:list.querySelectorAll('[data-model-row]').length,
      horizontalOverflow:list.scrollWidth-list.clientWidth,
    }
  })
  const provider=await js(async()=>window.tidecodeAi.saveCustomProvider({
    name:'Fixture catalog',baseURL:'http://localhost:65535/v1',apiKey:'',discovery:'manual',
    models:Array.from({length:80},(_,i)=>'fixture-model-'+String(i+1).padStart(3,'0'))
  }))
  assert.ok(provider.ok,JSON.stringify(provider))
  win.webContents.reload()
  await click('button[aria-label="Settings"]')
  await until(()=>js(()=>{
    const button=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Models')&&el.getClientRects().length)
    if(!button)return false;button.click();return true
  }),'Models')
  await until(async()=>{const state=await inspect();return state?.rowCount===80&&state.height>0},'80 models displayed')
  const cases=[]
  for(const geometry of [{width:1120,height:800,zoom:1},{width:900,height:680,zoom:1.25}]){
    win.setSize(geometry.width,geometry.height);win.webContents.setZoomFactor(geometry.zoom)
    await wait(200)
    await js(()=>{document.querySelector('[aria-label="Model catalog"]').scrollTop=0})
    const before=await inspect()
    assert.ok(before.listScroll>500&&before.mainScroll<2&&before.listBottom<=before.mainBottom&&before.horizontalOverflow<2,JSON.stringify(before))
    assert.ok(before.searchBottom<before.listStart&&before.height>100)
    await js(()=>{document.querySelector('[aria-label="Model catalog"]').scrollTop=1000})
    const after=await inspect()
    assert.ok(after.listTop>500&&after.mainTop===0&&Math.abs(after.searchTop-before.searchTop)<1&&Math.abs(after.listStart-before.listStart)<1,JSON.stringify(after))
    assert.ok(Math.abs(after.headerTop-before.headerTop)<2,'Sticky column header remains visible: '+JSON.stringify(after))
    cases.push({...geometry,height:after.height,listScroll:after.listScroll,mainScroll:after.mainScroll})
    await setQuery('fixture-model-080')
    await until(async()=>{const state=await inspect();return state?.rowCount===1},'filtered model')
    const filtered=await inspect()
    assert.ok(Math.abs(filtered.height-before.height)<1&&filtered.listTop===0&&filtered.mainScroll<2,'Filtering retains fixed card size')
    await setQuery('query-with-no-matches')
    await until(async()=>{const state=await inspect();return state?.rowCount===0},'no matches')
    const empty=await inspect()
    assert.ok(Math.abs(empty.height-before.height)<1&&empty.mainScroll<2,'Empty filter retains fixed card size')
    await setQuery('')
    await until(async()=>{const state=await inspect();return state?.rowCount===80},'full catalog restored')
  }
  console.log('Models settings internal scrollbar verified: '+JSON.stringify(cases))
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
