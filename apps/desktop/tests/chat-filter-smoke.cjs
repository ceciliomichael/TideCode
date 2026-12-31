const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const parent = fs.realpathSync(tmpdir())
const scratch = fs.mkdtempSync(path.join(parent, 'tidecode-chat-filter-'))
const home = path.join(scratch, 'home'), profile = path.join(scratch, 'profile')
const alpha = path.join(scratch, 'Alpha'), beta = path.join(scratch, 'Beta')
for (const folder of [home, profile, alpha, beta]) fs.mkdirSync(folder)
fs.writeFileSync(path.join(alpha, 'alpha.txt'), 'alpha fixture')
fs.writeFileSync(path.join(beta, 'beta.txt'), 'beta fixture')
app.setPath('home', home); app.setPath('userData', profile); app.setName('TideCode Chat Filter Fixture')
app.on('browser-window-created', (_, window) => window.setOpacity(0))
let picked = alpha
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
global.fetch = async (input, init) => {
  const href = typeof input === 'string' ? input : input.url || String(input)
  assert.equal(href, 'http://127.0.0.1:5555/v1/chat/completions')
  const body = JSON.parse(init.body)
  const chunk = (delta, finish_reason = null) => ({ id: 'filter-fixture', object: 'chat.completion.chunk', created:1, model:body.model, choices:[{ index:0, delta, finish_reason }] })
  return new Response([chunk({ role:'assistant', content:'Fixture answer.' }), chunk({}, 'stop')].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n', { headers:{ 'content-type':'text/event-stream' } })
}
async function until(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) { const value = await fn(); if (value) return value; await wait(75) }
  throw Error('Timed out: ' + label)
}
app.once('quit', () => {
  try { const target = fs.realpathSync(scratch); if (path.dirname(target) === parent && path.basename(target).startsWith('tidecode-chat-filter-')) fs.rmSync(target, { recursive:true, force:true }) } catch { /* Windows may retain a disposable fixture handle. */ }
})
app.whenReady().then(async () => {
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const win = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('index.html')), 'main window')
  win.setSize(1280, 800)
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const click = (selector, text) => until(() => js((s,t) => { const node=[...document.querySelectorAll(s)].find(e => e.getClientRects().length && (!t || e.textContent.trim()===t)); if (!node) return false; node.click(); return true }, selector, text), text || selector)
  const label = name => click('button[aria-label="' + name + '"]')
  const filter = name => until(() => js(name => !!document.querySelector('button[aria-label="' + name + '"]'),name),name)
  const content = text => until(() => js(text => document.querySelector('[aria-label="Conversation"]')?.innerText.includes(text),text),'conversation '+text)
  const nav = name => until(() => js(name => {const node=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith(name));if(!node)return false;node.click();return true},name),name)
  const projectPicker = id => click('[data-command-id="'+id+'"]')
  const getThreads = () => js(async () => (await window.tidecodeChatHistory.list()).value)
  const savedState = () => {try{return JSON.parse(fs.readFileSync(path.join(home,'.tidecode','workspace-state.json'),'utf8'))}catch{return {}}}
  await until(() => js(() => document.body.innerText.includes('Start a conversation')), 'initial app')
  await label('Add project'); await until(() => js(() => document.body.innerText.includes('Start a conversation in Alpha')), 'Alpha added')
  picked = beta; await label('Add project'); await until(() => js(() => document.body.innerText.includes('Start a conversation in Beta')), 'Beta added')
  const projects = await js(async () => (await window.tidecodeProjects.listProjects()).value)
  const a = projects.find(project => project.name === 'Alpha'), b = projects.find(project => project.name === 'Beta')
  assert.ok(a && b)
  const providerId = await js(async () => {
    const added=await window.tidecodeAi.saveCustomProvider({name:'Local',baseURL:'http://127.0.0.1:5555/v1',apiKey:'',discovery:'manual',models:['fixture-model']})
    if(!added.ok)throw Error(added.message)
    const provider=(await window.tidecodeAi.state()).value.customProviders[0]
    const enabled=await window.tidecodeAi.setModelEnabled('fixture-model',true,provider.id);if(!enabled.ok)throw Error(enabled.message)
    return provider.id
  })
  for(const project of [a,b]){
    const id=randomUUID(), run=randomUUID(), text='Saved '+project.name+' conversation'
    const start=await js((id,run,project,profileId,text)=>window.tidecodeAi.start({id:run,threadId:id,projectId:project,title:text,profileId,model:'fixture-model',text,approvalMode:'Manual'}),id,run,project.id,providerId,text)
    assert.ok(start.ok, start.message)
    await until(()=>js(async id=>{const result=await window.tidecodeChatHistory.read(id);return result.ok&&result.value.some(message=>message.live?.status==='completed')},id),'saved '+project.name)
  }
  win.webContents.reload(); await filter('Projects: Beta')
  await label('Projects: Beta'); await projectPicker(a.id); await filter('Projects: Alpha')
  await click('button','Saved Alpha conversation'); await content('Saved Alpha conversation')
  await label('Filter threads'); await click('[role="menuitem"]','All threads'); await filter('Projects (All threads)'); await content('Saved Alpha conversation')
  await label('New chat'); await click('[data-command-id]','New thread in...'); await projectPicker(b.id)
  await filter('Projects (All threads)'); await until(()=>js(()=>document.body.innerText.includes('Start a conversation in Beta')),'Beta draft retains All threads')
  await js(()=>{const field=[...document.querySelectorAll('textarea[aria-label="Message"]')].find(e=>e.getClientRects().length);field.focus()}); await win.webContents.insertText('New Beta from All threads'); await label('Send message')
  await content('Fixture answer.'); await filter('Projects (All threads)')
  const threads=await getThreads(), newThread=threads.find(th=>th.title==='New Beta from All threads'); assert.equal(newThread?.projectId,b.id)
  await until(()=>{const state=savedState();return state.activeChatId===newThread.id&&state.chatFilterId==='all'&&state.projectId===b.id},'independent filter & project persisted')
  win.webContents.reload(); await filter('Projects (All threads)'); await content('New Beta from All threads')
  await label('Projects (All threads)'); await projectPicker(a.id); await filter('Projects: Alpha'); await content('New Beta from All threads')
  await label('Settings'); await nav('General'); await click('button','Editor View'); await click('button','Back to app')
  await until(()=>js(()=>document.querySelector('[aria-label="Project files"]')?.innerText.includes('beta.txt')),'Editor keeps Beta workspace')
  await label('Settings'); await nav('General'); await click('button','Chat View'); await click('button','Back to app')
  await filter('Projects: Alpha'); await content('New Beta from All threads')
  console.log('PASS: Chat View list filter, saved thread, new-draft project, reload, and Editor workspace are independent')
  app.quit()
}).catch(error=>{console.error(error);app.exit(1)})
setTimeout(()=>{console.error('Chat filter smoke timed out');app.exit(1)},100000).unref()
