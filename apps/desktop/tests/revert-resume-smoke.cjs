const assert = require('node:assert/strict')
const electron = require('electron')
const { app, BrowserWindow } = typeof electron === 'string' ? {} : electron
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, rmSync, renameSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const stage = process.env.TIDECODE_REVERT_STAGE
const tempRoot = realpathSync(tmpdir())
const projectId = 'd818f2a7-95b4-4cc1-96a2-1c09f72198bc'
const threadId = 'd818f2a7-95b4-4cc1-96a2-1c09f72198bd'
const turnId = 'd818f2a7-95b4-4cc1-96a2-1c09f72198be'
const otherThread = 'd818f2a7-95b4-4cc1-96a2-1c09f72198bf'
const otherTurn = 'd818f2a7-95b4-4cc1-96a2-1c09f72198c0'
const draft = { text: 'Edit @main.ts', mentions: [{start:5,end:13,label:'@main.ts',path:'src/main.ts',kind:'file'}] }
const edited = draft.text + ' revised before quitting'
const initial = 'const answer = 42;'
const changed = 'const answer = 43;'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const sha = value => createHash('sha256').update(value).digest('hex')

function fixture(location) {
  const resolved = realpathSync(location)
  assert.equal(path.dirname(resolved), tempRoot)
  assert.match(path.basename(resolved), /^tidecode-revert-resume-/)
  return resolved
}

async function seed(location) {
  const { registerHooks } = require('node:module')
  registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}}})
  const { ChatStore } = await import('../electron/chat/chatStore.ts')
  const { captureSnapshot } = await import('../electron/ai/codeMode/rollback.ts')
  const root = path.join(location,'project'), home = path.join(location,'home')
  const settings = path.join(home,'.tidecode','v2')
  mkdirSync(settings,{recursive:true});mkdirSync(path.join(root,'src'),{recursive:true})
  writeFileSync(path.join(settings,'projects.json'),JSON.stringify({version:1,projects:[{id:projectId,root}]}))
  writeFileSync(path.join(settings,'workspace-state.json'),JSON.stringify({version:1,view:'editor',layout:{editorChatOpen:true},projectId,projectTabs:[],activeChatId:threadId,editorChatTabs:[{projectId,tabs:[{id:threadId,draft:false},{id:otherThread,draft:false}],active:threadId}]}))
  const store = new ChatStore(home, async()=>root)
  const file = path.join(root,'src/main.ts')
  try {
    await store.begin({id:turnId,threadId,projectId,title:'Revert resume fixture',profileId:'fixture',model:'fixture',text:'Edit @src/main.ts',draft})
    writeFileSync(file,initial)
    const before = await captureSnapshot(root,'src/main.ts')
    const preview={id:'fixture-op',kind:'edit',path:'src/main.ts',summary:'Edit main.ts',files:[{path:'src/main.ts',addedLines:1,removedLines:1}],diffs:[{filename:'src/main.ts',oldContent:initial,newContent:changed,status:'modified'}]}
    const receipt={id:preview.id,kind:'mutation',action:'edit',path:preview.path,label:'Edited src/main.ts',files:preview.files,addedLines:1,removedLines:1}
    await store.beginMutation(turnId,root,preview,sha(initial),sha(changed),receipt,before)
    writeFileSync(file,changed)
    await store.finishMutation(turnId,preview.id,'applied',receipt,await captureSnapshot(root,'src/main.ts'))
    await store.checkpoint(turnId,'Done with fixture.','',1,null,{id:turnId,type:'completed'})
    await store.begin({id:otherTurn,threadId:otherThread,projectId,title:'Other plain conversation',profileId:'fixture',model:'fixture',text:'Other message'})
    const otherFile=path.join(root,'src/other.ts')
    writeFileSync(otherFile,'other initial')
    const otherBefore=await captureSnapshot(root,'src/other.ts')
    const otherPreview={...preview,id:'fixture-other-op',path:'src/other.ts',files:[{path:'src/other.ts',addedLines:1,removedLines:1}],diffs:[]}
    const otherReceipt={...receipt,id:otherPreview.id,path:otherPreview.path,files:otherPreview.files}
    await store.beginMutation(otherTurn,root,otherPreview,sha('other initial'),sha('other changed'),otherReceipt,otherBefore)
    writeFileSync(otherFile,'other changed')
    await store.finishMutation(otherTurn,otherPreview.id,'applied',otherReceipt,await captureSnapshot(root,'src/other.ts'))
    await store.checkpoint(otherTurn,'Other reply.','',1,null,{id:otherTurn,type:'completed'})
  } finally { await store.close() }
}

function launch(location, phase) {
  return new Promise((resolve,reject)=>{
    const executable = process.env.TIDECODE_TEST_ELECTRON || electron
    assert.equal(typeof executable,'string')
    const child=spawn(executable,[__filename],{env:{...process.env,TIDECODE_REVERT_STAGE:phase,TIDECODE_REVERT_HOME:location},windowsHide:true,stdio:'inherit'})
    const timeout=setTimeout(()=>{child.kill();reject(new Error('Revert restart timed out: '+phase))},45_000)
    child.once('error',error=>{clearTimeout(timeout);reject(error)})
    child.once('exit',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error('Revert restart failed: '+phase+' ('+code+')'))})
  })
}

async function runStage(location) {
  const home=path.join(location,'home'), profile=path.join(location,'profile')
  mkdirSync(profile,{recursive:true})
  app.setPath('home',home);app.setPath('userData',profile)
  if(stage==='conflict'||stage==='multi-resume'){
    // The fixture's substitute Recycle Bin is confined to its own temp root.
    // Assert preservation of the displaced bytes without touching the real bin.
    const target=path.join(location,'project','src',stage==='multi-resume'?'other.ts':'main.ts')
    electron.shell.trashItem=async entry=>{
      assert.equal(realpathSync(entry),realpathSync(target))
      renameSync(entry,path.join(location,stage==='multi-resume'?'displaced-other.ts':'displaced-main.ts'))
    }
  }
  delete process.env.VITE_DEV_SERVER_URL
  await app.whenReady()
  const opened = new Promise(resolve=>app.once('browser-window-created',(_event,win)=>{
    win.hide();win.setSize(1280,800);win.webContents.setBackgroundThrottling(false)
    const loaded = new Promise((done,reject)=>{
      win.webContents.once('did-finish-load',done)
      win.webContents.once('did-fail-load',(_event,code,description)=>reject(new Error(code+': '+description)))
    })
    resolve({win,loaded})
  }))
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const {win,loaded}=await opened
  await loaded
  const js=code=>win.webContents.executeJavaScript(code)
  const until=async(code,label)=>{
    for(let i=0;i<180;i++){if(await js(code))return;await wait(50)}
    throw new Error(label+'\n'+await js('document.body.innerText'))
  }
  const edit='document.querySelector(\'textarea[aria-label="Edit message"]\')'
  const file=path.join(location,'project','src','main.ts')
  await until('!!document.querySelector(\'[aria-label="Workspace activity"]\')','Editor view restored')
  if(!['multi-resume','archive-resume'].includes(stage))await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Done with fixture.')",'Original conversation restored')
  if(stage==='write'||stage==='write-again'){
    await until("!!document.querySelector('button[data-revert-turn]')",'True Revert is available')
    await js("document.querySelector('button[data-revert-turn]').click()")
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Revert prepared the inline editor')
    assert.equal(readFileSync(file,'utf8'),initial)
    assert.equal(await js(edit+'.value'),draft.text)
    await js(edit+'.focus();'+edit+'.setSelectionRange('+edit+'.value.length,'+edit+'.value.length)')
    await win.webContents.insertText(' revised before quitting')
    await until(edit+'.value==='+JSON.stringify(edited),'Edited draft contains new text')
    // Quit immediately to exercise the backend's final draft flush.
  }else if(stage==='resume'){
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Revert preview resumes in the same conversation')
    assert.equal(readFileSync(file,'utf8'),initial,'Startup must not redo the stable preview')
    assert.equal(await js(edit+'.value'),edited,'Unsent text survives full Electron exit')
    assert.deepEqual(await js("Array.from(document.querySelectorAll('mark[data-kind]')).map(mark=>[mark.textContent,mark.dataset.kind])"),[['@main.ts','file']])
    const pending=(await js('window.tidecodeAi.pendingReverts()')).value
    assert.equal(pending.length,1);assert.equal(pending[0].resumable,true)
    assert.deepEqual(pending[0].draft,{...draft,text:edited})
    assert.equal((await js('window.tidecodeChatHistory.read('+JSON.stringify(threadId)+')')).value.length,2,'Original conversation history remains')
    const otherTab="document.querySelector('[data-tab-id="+JSON.stringify(otherThread)+"]')"
    const owningTab="document.querySelector('[data-tab-id="+JSON.stringify(threadId)+"]')"
    await until('!!'+otherTab,'Other tab is available')
    await js(otherTab+'.click()')
    await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Other reply.')",'Other conversation selected')
    const otherBubble="document.querySelector('[aria-label=Conversation] article[aria-label=You][data-editable=true] [data-user-surface]')"
    await until('!!'+otherBubble,'Other saved message is independently editable')
    await js(otherBubble+'.click()')
    await until('!!'+edit,'Other message opens inline editor while revert remains in first tab')
    assert.equal(await js(edit+'.value'),'Other message')
    await js(edit+'.focus();'+edit+'.setSelectionRange('+edit+'.value.length,'+edit+'.value.length)')
    await win.webContents.insertText(' changed')
    await until(edit+'.value==="Other message changed"','Other edit draft is independent')
    await js(edit+'.focus();'+edit+".dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    await until('!'+edit,'Cancel other inline edit without affecting the first revert')
    assert.equal(readFileSync(file,'utf8'),initial)
    assert.equal((await js('window.tidecodeAi.pendingReverts()')).value[0].id,pending[0].id)
    await js("document.querySelector('[aria-label=Conversation] button[data-revert-turn]').click()")
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Second simultaneous revert is independently available')
    assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,2)
    assert.equal(readFileSync(path.join(location,'project','src','other.ts'),'utf8'),'other initial')
    writeFileSync(path.join(location,'project','src','other.ts'),'other external')
    await js("document.querySelector('[data-tab-id="+JSON.stringify(threadId)+"]').closest('[data-active]').querySelector('button[aria-label^=Close]').click()")
    await until('!'+owningTab,'Close reverted first chat without redoing')
    assert.equal(readFileSync(file,'utf8'),initial)
  }else if(stage==='multi-resume'){
    const owningTab="document.querySelector('[data-tab-id="+JSON.stringify(threadId)+"]')"
    await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Other reply.')",'Last selected chat restored')
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Second preview restored')
    assert.equal(await js('!!'+owningTab),false,'Closed reverted chat is not resurrected')
    assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,2)
    await js(edit+'.focus();'+edit+".dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    await until('!'+edit,'Second preview redone independently')
    assert.equal(readFileSync(path.join(location,'project','src','other.ts'),'utf8'),'other changed')
    assert.equal(readFileSync(path.join(location,'displaced-other.ts'),'utf8'),'other external')
    assert.equal(readFileSync(file,'utf8'),initial)
    await js("document.querySelector('button[aria-label=\"Chat history\"]').click()")
    await until("!!document.querySelector('[data-command-id=\"thread-"+threadId+"\"]')",'Closed chat available in history')
    await js("document.querySelector('[data-command-id=\"thread-"+threadId+"\"]').click()")
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'First preview returns after navigating back')
    assert.equal(await js(edit+'.value'),edited,'Original preview draft unchanged')
    assert.equal(readFileSync(file,'utf8'),initial)
    // Escape uses the actual editor dismissal path to redo the workspace.
    await js(edit+'.focus();'+edit+".dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    await until('!'+edit,'Resumed preview dismisses via Escape')
    assert.equal(readFileSync(file,'utf8'),changed,'Dismissal safely reapplies the original change')
    assert.deepEqual((await js('window.tidecodeAi.pendingReverts()')).value,[])
  }else if(stage==='archive'){
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'First revert is active')
    const command=id=>"[data-command-id="+JSON.stringify(id)+"]"
    await js("document.querySelector('button[aria-label=\"Chat history\"]').click()")
    await until("!!document.querySelector("+JSON.stringify(command('archive-thread-'+threadId))+")",'Archive action available')
    await js("document.querySelector("+JSON.stringify(command('archive-thread-'+threadId))+").click()")
    await until("(async()=>{const r=await window.tidecodeChatHistory.list();return r.value.some(t=>t.id==="+JSON.stringify(threadId)+"&&t.archived)})()",'Archive persisted')
    assert.equal(readFileSync(file,'utf8'),initial)
    assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,1)
    await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Other reply.')",'Peer tab selected')
    await js("document.querySelector('[aria-label=Conversation] button[data-revert-turn]').click()")
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Peer independently reverted')
  }else if(stage==='archive-resume'){
    const command=id=>"[data-command-id="+JSON.stringify(id)+"]"
    const clickCommand=async id=>{const selector=JSON.stringify(command(id));await until("!!document.querySelector("+selector+")",'Menu action '+id);await js("document.querySelector("+selector+").click()")}
    const openHistory=()=>js("document.querySelector('button[aria-label=\"Chat history\"]').click()")
    await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Other reply.') && !!"+edit,'Peer remains selected after restart')
    await openHistory()
    await clickCommand('history-view')
    await clickCommand('thread-'+threadId)
    await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Done with fixture.')",'Open archived chat')
    assert.equal(await js('!!'+edit),false,'Archived preview is parked')
    assert.equal(readFileSync(file,'utf8'),initial)
    await until("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Restore thread')",'Restore action available')
    await js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Restore thread').click()")
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Restored chat resumes its preview')
    assert.equal(await js(edit+'.value'),edited)
    assert.equal(readFileSync(file,'utf8'),initial)
    await openHistory()
    await clickCommand('archive-thread-'+threadId)
    await until("(async()=>{const r=await window.tidecodeChatHistory.list();return r.value.some(t=>t.id==="+JSON.stringify(threadId)+"&&t.archived)})()",'Archive again')
    // History may remain open for archive actions; ensure archive filter.
    if(!await js("!!document.querySelector('[data-command-id=history-view]')"))await openHistory()
    await clickCommand('history-view')
    await clickCommand('delete-thread-'+threadId)
    await until("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Delete permanently')",'Permanent deletion confirmation')
    await js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Delete permanently').click()")
    await until("(async()=>{const r=await window.tidecodeChatHistory.list();return !r.value.some(t=>t.id==="+JSON.stringify(threadId)+")})()",'Deleted archived reverted chat')
    const pending=(await js('window.tidecodeAi.pendingReverts()')).value
    assert.deepEqual(pending.map(x=>x.threadId),[otherThread])
    assert.equal(readFileSync(file,'utf8'),initial,'Archive/delete must not redo')
    assert.equal(readFileSync(path.join(location,'project','src','other.ts'),'utf8'),'other initial')
  }else if(stage==='interrupted'){
    const pending=(await js('window.tidecodeAi.pendingReverts()')).value
    assert.deepEqual(pending,[],'Startup completes safe recovery of an interrupted undo transaction')
    assert.equal(await js('!!'+edit),false)
    assert.equal(readFileSync(file,'utf8'),changed,'Only an interrupted transaction is automatically redone')
  }else if(stage==='conflict'||stage==='multi-resume'){
    await until("!!document.querySelector('[data-revert-preview=true]') && !!"+edit,'Changed workspace retains the verified stable preview')
    assert.equal(readFileSync(file,'utf8'),'external conflict','Startup does not overwrite external modifications')
    const pending=(await js('window.tidecodeAi.pendingReverts()')).value
    assert.equal(pending.length,1);assert.equal(pending[0].state,'preview');assert.equal(pending[0].resumable,true)
    await js(edit+'.focus();'+edit+".dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    await until('!'+edit,'Explicit dismissal restores the pre-revert workspace')
    assert.equal(readFileSync(file,'utf8'),changed)
    assert.equal(readFileSync(path.join(location,'displaced-main.ts'),'utf8'),'external conflict','Displaced later file was recycled')
    assert.deepEqual((await js('window.tidecodeAi.pendingReverts()')).value,[])
  }
  console.log('PASS: revert restart '+stage)
}

async function run() {
  if(app){await runStage(fixture(process.env.TIDECODE_REVERT_HOME));return app.quit()}
  const location=mkdtempSync(path.join(tempRoot,'tidecode-revert-resume-'))
  try{
    await seed(location)
    await launch(location,'write')
    if(process.argv.includes('--archive-only')){
      await launch(location,'archive')
      await launch(location,'archive-resume')
      console.log('PASS: archive, restore and delete parked revert while peer remains unchanged')
      return
    }
    const layout=path.join(location,'home','.tidecode','v2','workspace-state.json')
    // The rollback journal remains authoritative even if the last layout
    // snapshot was stale when the device exited.
    await launch(location,'resume')
    await launch(location,'multi-resume')
    await launch(location,'write-again')
    // Simulate a crash after the undo published bytes but before the journal
    // committed the preview state. The previous executable has exited.
    const {DatabaseSync}=require('node:sqlite')
    const db=new DatabaseSync(path.join(location,'home','.tidecode','v2','chats.sqlite'))
    try{assert.equal(db.prepare("UPDATE code_reverts SET state='undoing',inflight='src/main.ts'").run().changes,1)}finally{db.close()}
    await launch(location,'interrupted')
    await launch(location,'write-again')
    writeFileSync(path.join(location,'project','src','main.ts'),'external conflict')
    await launch(location,'conflict')
    console.log('PASS: complete Windows exit/reopen resumes editable draft and keeps verified rollback; explicit redo, displaced-file recycling and interrupted recovery verified.')
  }finally{rmSync(fixture(location),{recursive:true,force:true,maxRetries:3,retryDelay:100})}
}
void run().catch(error=>{console.error(error);if(app)app.exit(1);else process.exitCode=1})
