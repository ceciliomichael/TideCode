const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const parent = fs.realpathSync(tmpdir())
const scratch = fs.mkdtempSync(path.join(parent, 'tidecode-default-chat-model-'))
const home = path.join(scratch, 'home'), profile = path.join(scratch, 'profile'), project = path.join(scratch, 'Sample')
for (const folder of [home, profile, project]) fs.mkdirSync(folder)
app.setPath('home', home); app.setPath('userData', profile); app.setName('TideCode Default Model Fixture')
app.on('browser-window-created', (_, window) => window.setOpacity(0))
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
const requests = []
global.fetch = async (input, init) => {
  const href = typeof input === 'string' ? input : input.url || String(input)
  assert.equal(href, 'http://127.0.0.1:5555/v1/chat/completions')
  const body = JSON.parse(init.body); requests.push(body.model)
  const chunk = (delta, finish_reason = null) => ({ id:'default-fixture', object:'chat.completion.chunk', created:1, model:body.model, choices:[{ index:0, delta, finish_reason }] })
  return new Response([chunk({ role:'assistant', content:'Checked.' }), chunk({}, 'stop')].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n', { headers:{ 'content-type':'text/event-stream' } })
}
async function until(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) { const value = await fn(); if (value) return value; await wait(75) }
  throw Error('Timed out: ' + label)
}
app.once('quit', () => {
  try { const target = fs.realpathSync(scratch); if (path.dirname(target) === parent && path.basename(target).startsWith('tidecode-default-chat-model-')) fs.rmSync(target, { recursive:true, force:true }) } catch { /* Windows can still retain a fixture handle. */ }
})
app.whenReady().then(async () => {
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const win = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('index.html')), 'main window')
  win.setSize(1280, 800)
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const click = (selector, text) => until(() => js((s,t) => { const node=[...document.querySelectorAll(s)].find(e => e.getClientRects().length && (!t || e.textContent.trim()===t)); if (!node) return false; node.click(); return true }, selector, text), text || selector)
  const label = name => click('button[aria-label="' + name + '"]')
  const nav = name => until(() => js(name => { const item=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(item=>item.textContent.startsWith(name));if(!item)return false;item.click();return true },name),name)
  const chosen = () => js(() => [...document.querySelectorAll('button[aria-label="Model"]')].find(e=>e.getClientRects().length)?.innerText)
  const chooseModel = name => until(()=>js(name=>{const option=[...document.querySelectorAll('[role=option]')].find(e=>e.getClientRects().length&&e.querySelector('[data-model-name]')?.textContent.trim()===name);if(!option)return false;option.click();return true},name),'option '+name)
  const expectModel = name => until(async () => (await chosen())?.includes(name), 'model ' + name)
  await until(() => js(() => document.body.innerText.includes('Start a conversation')), 'initial composer')
  const settingsFile=path.join(home,'.tidecode','settings.json')
  const readProfileSettings=()=>JSON.parse(fs.readFileSync(settingsFile,'utf8'))
  const initial=readProfileSettings()
  assert.equal(initial.version,1)
  assert.equal(initial.defaultChatModel,null)
  assert.equal(initial.appearance,'light')
  assert.equal(initial.contextCompaction.thresholdMode,'percent')
  // Simulate stale V2 values in the existing Chromium profile. A new profile's
  // configuration is authoritative even if Electron retained this old key.
  await js(()=>localStorage.setItem('tidecode.app-settings.v1', JSON.stringify({appearance:'dark',defaultChatModel:{profileId:'old',modelId:'old',effort:''},contextCompaction:{thresholdMode:'tokens',thresholdTokens:9999,retainTokens:700}})))
  win.webContents.reload()
  await until(()=>js(()=>document.body.innerText.includes('Start a conversation')&&document.documentElement.dataset.theme==='light'),'fresh profile overrides stale Chromium values')
  assert.deepEqual(readProfileSettings(),initial)

  await label('Add project')
  await until(() => js(() => document.body.innerText.includes('Start a conversation in Sample')), 'sample project')
  const providerId = await js(async () => {
    const added=await window.tidecodeAi.saveCustomProvider({ name:'Local', baseURL:'http://127.0.0.1:5555/v1', apiKey:'', discovery:'manual', models:['alternate-model','default-model'] })
    if(!added.ok)throw Error(added.message)
    const provider=(await window.tidecodeAi.state()).value.customProviders[0]
    for(const id of ['alternate-model','default-model']){const result=await window.tidecodeAi.setModelEnabled(id,true,provider.id);if(!result.ok)throw Error(result.message)}
    return provider.id
  })
  win.webContents.reload()
  await expectModel('alternate-model')
  await label('Settings'); await nav('Models')
  await until(()=>js(()=>document.querySelectorAll('[data-model-row] input[type=checkbox]').length===2),'model checkboxes')
  for(const zoom of [1,1.25,1.5]){
    win.webContents.setZoomFactor(zoom); await wait(150)
    const geometry=await js(()=>[...document.querySelectorAll('[data-model-row]')].map(row=>{
      const input=row.querySelector('input[type=checkbox]'),surface=input.nextElementSibling,check=surface.querySelector('svg'),path=check.querySelector('path')
      const mid=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2}
      const length=path.getTotalLength(),inkCenter=Array.from({length:101},(_,i)=>path.getPointAtLength(length*i/100).y).reduce((sum,y)=>sum+y,0)/101
      return {boxOffset:mid(surface)-mid(row),checkOffset:mid(check)-mid(surface),inkCenter}
    }))
    assert.ok(geometry.every(g=>Math.abs(g.boxOffset)<.05&&Math.abs(g.checkOffset)<.05&&Math.abs(g.inkCenter-7)<.1),JSON.stringify({zoom,geometry}))
  }
  win.webContents.setZoomFactor(1)
  await click('button','Back to app')
  if(process.argv.includes('--checkbox-only')){console.log('PASS: model checkbox row and optical checkmark centers at 100%, 125%, and 150%');app.exit(0);return}
  await label('Settings'); await nav('Configurations'); await label('Configure default chat model')
  await click('dialog[open] [role="combobox"][aria-label="Model"]'); await chooseModel('default-model').catch(async error=>{console.error(await js(()=>[...document.querySelectorAll('[role=option],[role=combobox]')].filter(e=>e.getClientRects().length).map(e=>({role:e.getAttribute('role'),label:e.getAttribute('aria-label'),text:e.innerText})).slice(0,15)));throw error})
  await wait(200) // Let the dialog's opening transition finish.
  const pickerAlignment=await js(()=>{
    const button=document.querySelector('dialog[open] button[aria-label="Model"]')
    const label=button.querySelector(':scope > span'),icon=button.querySelector('svg')
    const b=button.getBoundingClientRect(),l=label.getBoundingClientRect(),i=icon.getBoundingClientRect()
    return {trim:getComputedStyle(label).textBoxTrim,height:b.height,textOffset:l.top+l.height/2-b.top-b.height/2,iconOffset:i.top+i.height/2-b.top-b.height/2}
  })
  assert.ok(pickerAlignment.trim==='trim-both'&&Math.abs(pickerAlignment.textOffset)<.6&&Math.abs(pickerAlignment.iconOffset)<.6&&Math.abs(pickerAlignment.height-36)<.6,JSON.stringify(pickerAlignment))
  await click('dialog[open] button','Save')
  const configured=await until(()=>js(async ()=>(await window.tidecodeSettings.read()).value.defaultChatModel),'default saved')
  assert.deepEqual(configured,{profileId:providerId,modelId:'default-model',effort:''})
  assert.deepEqual(readProfileSettings().defaultChatModel,configured)
  await click('button','Back to app'); await expectModel('default-model')
  // A manual selection overrides only this draft; it doesn't modify the stored default.
  await label('Model'); await chooseModel('alternate-model'); await expectModel('alternate-model')
  await js(()=>{const field=[...document.querySelectorAll('textarea[aria-label="Message"]')].find(e=>e.getClientRects().length);field.focus()})
  await win.webContents.insertText('Use the alternate model once.')
  await label('Send message')
  await until(()=>js(()=>document.body.innerText.includes('Checked.')), 'first model response')
  assert.deepEqual(requests,['alternate-model'])
  const thread=(await js(async()=> (await window.tidecodeChatHistory.list()).value))[0]
  await label('New chat'); await click('[data-command-id]','New thread'); await expectModel('default-model')
  await click('button[aria-label='+JSON.stringify(thread.title)+']'); await expectModel('alternate-model')
  // Restored conversations retain their last used model even after a reload.
  win.webContents.reload(); await expectModel('alternate-model')
  await label('New chat'); await click('[data-command-id]','New thread'); await expectModel('default-model')
  await label('Settings'); await nav('General'); await click('button','Editor View'); await click('button','Back to app')
  await label('New chat'); await expectModel('default-model')
  const saved=await js(async ()=>(await window.tidecodeSettings.read()).value.defaultChatModel)
  assert.deepEqual(saved,configured)
  assert.deepEqual(readProfileSettings().defaultChatModel,configured)
  // Clear the setting and verify the last-used model becomes the new default again.
  await label('Settings'); await nav('Configurations'); await label('Configure default chat model'); await label('Clear model'); await click('dialog[open] button','Save')
  await until(()=>js(async ()=>(await window.tidecodeSettings.read()).value.defaultChatModel===null),'default cleared')
  assert.equal(readProfileSettings().defaultChatModel,null)
  await click('button','Back to app'); await expectModel('alternate-model')
  console.log('PASS: default chat model is configurable, applies to new Chat/Editor drafts, survives reload, and allows manual overrides without changing the default')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })
setTimeout(() => { console.error('Default chat model smoke timed out'); app.exit(1) }, 100000).unref()
