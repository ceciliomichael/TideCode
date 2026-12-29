const { app, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
delete process.env.VITE_DEV_SERVER_URL

const restore = process.argv.includes('--restore')
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-editor-open-'))
const project = path.join(scratch, 'Editor fixture')
const home = path.join(scratch, 'home')
const profile = path.join(scratch, 'profile')
for (const folder of [project, home, profile]) fs.mkdirSync(folder)
app.setPath('home', home)
app.setPath('userData', profile)
fs.mkdirSync(path.join(project, 'folder'))
fs.writeFileSync(path.join(project, 'photo.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/1sAAAAASUVORK5CYII=', 'base64'))
for (const name of ['alpha','beta']) {
  fs.writeFileSync(path.join(project, name+'.ts'), Array.from({length:800}, (_,i)=>'export const '+name+'Probe'+i+' = '+i+';').join('\n'))
}
if (restore) {
  const profileDir=path.join(home,'.tidecode','v2')
  fs.mkdirSync(profileDir,{recursive:true})
  const projectId='9d11d291-e620-4c43-a712-5d31da7246a0'
  fs.writeFileSync(path.join(profileDir,'projects.json'), JSON.stringify({version:1,projects:[{id:projectId,root:fs.realpathSync(project)}]}))
  fs.writeFileSync(path.join(profileDir,'workspace-state.json'), JSON.stringify({version:1,view:'editor',layout:{editorSection:'explorer'},projectId,projectTabs:[{projectId,tabs:['alpha.ts'],active:'alpha.ts'}]}))
}
dialog.showOpenDialog = async () => ({ canceled:false, filePaths:[project] })
const reads = []
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, handler) => handle(channel, (event,...args)=>{
  if(channel==='tidecode:projects:document') reads.push(args[1])
  return handler(event,...args)
})
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
function memory() {
  const metrics=app.getAppMetrics()
  const mib=n=>Math.round(n/1024)
  return {appMiB:mib(metrics.reduce((a,m)=>a+(m.memory.privateBytes??0),0)),rendererMiB:mib(metrics.filter(m=>m.type==='Tab').reduce((a,m)=>a+(m.memory.privateBytes??0),0))}
}

async function main() {
  await app.whenReady()
  const opened=new Promise(resolve=>app.once('browser-window-created',(_,win)=>{
    win.hide(); win.setSize(1280,800); win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load',()=>resolve(win))
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await opened
  const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const until=async(fn,...args)=>{
    const end=performance.now()+12_000
    while(performance.now()<end) { const value=await js(fn,...args); if(value)return value; await wait(8) }
    throw Error('Timed out: '+fn+' '+JSON.stringify(args))
  }
  const click=async(selector,title)=>await until((selector,title)=>{
    const button=[...document.querySelectorAll(selector)].find(node=>node.getClientRects().length&&(!title||node.textContent.trim()===title))
    if(!button)return false
    button.click(); return true
  },selector,title)
  const row=name=>'[data-ss-explorer-row="'+name+'"]'
  const cdp=win.webContents.debugger
  cdp.attach('1.3'); await cdp.sendCommand('Network.enable')
  const resources=[]
  cdp.on('message',(_,method,args)=>{if(method==='Network.requestWillBeSent') resources.push(args.request.url)})
  if (restore) {
    const first=await until(()=>{
      const line=[...document.querySelectorAll('main .monaco-editor .view-line')].find(el=>el.getClientRects().length&&el.textContent.includes('alphaProbe0'))
      return line&&{elapsedMs:Math.round(performance.now()),colors:new Set([...line.querySelectorAll('span')].map(el=>getComputedStyle(el).color)).size}
    })
    assert.ok(first.colors>1,'restored source is syntax-colored at first visible paint')
    assert.ok(reads.includes('alpha.ts'),'restored source was read')
    console.log(JSON.stringify({restore:true,first,reads,opened:memory()}))
    return
  }
  const initial=memory()
  const warm=await until(()=>performance.getEntriesByName('tidecode:editor-warm-ready').at(-1)?.startTime)
  assert.deepEqual(reads,[],'Startup prewarm must not read project files')
  assert.equal(await js(()=>document.querySelectorAll('.monaco-editor').length),0,'Startup does not mount a hidden editor')
  await wait(100)
  const primed=memory()
  await click('button[aria-label="New chat"]')
  await click('[data-command-id="settings"]')
  await click('button','Editor View')
  await click('button','Back to app')
  await click('button[aria-label="Projects"]')
  await click('[data-command-id="add-project"]')
  await until(selector=>document.querySelector(selector)?.getClientRects().length,row('alpha.ts'))
  assert.deepEqual(reads,[],'Project selection does not read document contents')
  const first=await js(async selector=>{
    const started=performance.now(), timeout=started+8000
    const target=document.querySelector(selector)
    target.click()
    return await new Promise((resolve,reject)=>{
      const frame=()=>{
        const line=[...document.querySelectorAll('main .monaco-editor .view-line')].find(el=>el.getClientRects().length&&el.textContent.includes('alphaProbe0'))
        if(line)resolve({elapsedMs:Math.round(performance.now()-started),colors:new Set([...line.querySelectorAll('span')].map(el=>getComputedStyle(el).color)).size})
        else if(performance.now()>timeout)reject(Error('No first viewport'))
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  },row('alpha.ts'))
  assert.ok(first.colors>1,'first visible source frame is syntax-colored')
  assert.ok(reads.some(name=>name==='alpha.ts'),'real document read occurred after selecting file')
  await wait(600)
  const openedMemory=memory()
  console.log(JSON.stringify({startupWarmMs:Math.round(warm),first,initial,primed,opened:openedMemory,reads}))
}
app.on('quit',()=>{
  const target=fs.realpathSync(scratch)
  if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-editor-open-')) {
    try { fs.rmSync(target,{recursive:true,force:true}) } catch { /* Electron may still hold its disposable profile. */ }
  }
})
main().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})