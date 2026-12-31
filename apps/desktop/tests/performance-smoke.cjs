const { app, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

delete process.env.VITE_DEV_SERVER_URL
const verify = process.argv.includes('--verify-warmup')
const plainEngine = process.argv.includes('--plain-engine')
const typingBenchmark = process.argv.includes('--typing-benchmark')
const idleProbe = process.argv.includes('--idle-probe')
const hiddenWorkers = process.argv.includes('--hidden-workers')
const stress = process.argv.includes('--stress')
const searchBenchmark = process.argv.includes('--search-benchmark')
const resizeBenchmark = process.argv.includes('--resize-benchmark')
const retention = process.argv.includes('--retention')
const memoryExtended = process.argv.includes('--memory-extended')
const streamBenchmark = process.argv.includes('--stream-benchmark')
const currentCommand = process.argv.includes('--current-command-only')
const commandItemLayout = process.argv.includes('--command-item-layout-only')
const longEditor = process.argv.includes('--long-editor-anchor') || currentCommand || commandItemLayout
const longHistory = process.argv.includes('--long-history') || longEditor
const imageHoverMemory = process.argv.includes('--image-hover-memory')
const lazyActivityUi = process.argv.includes('--lazy-activity-ui')
const diffSnapshotUi = process.argv.includes('--diff-snapshot-ui')
let diffSnapshotReads = 0
let lazyActivityReads = 0
const historyCount = currentCommand || commandItemLayout ? 5 : longHistory ? 500 : streamBenchmark ? 100 : 20
const memoryConnected = process.argv.includes('--memory-connected') || streamBenchmark || idleProbe
const chatMemory = process.argv.includes('--chat-memory')
const readonlyMemory = process.argv.includes('--readonly-memory')
const assertMemory = process.argv.includes('--assert-memory-improved')
const languageMemory = process.argv.includes('--language-memory')
const began = performance.now()
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-perf-'))
const folder = path.join(scratch, 'Performance fixture')
const home = path.join(scratch, 'home')
const profile = path.join(scratch, 'profile')
for (const dir of [folder, home, profile]) fs.mkdirSync(dir)
app.setPath('home', home)
app.setPath('userData', profile)

function typescript(prefix) {
  return Array.from({ length: 800 }, (_, i) => 'export const ' + prefix + i + ' = ' + i + ';').join('\n')
}
fs.writeFileSync(path.join(folder, 'alpha.ts'), typescript('alphaProbe'))
fs.writeFileSync(path.join(folder, 'beta.ts'), typescript('betaProbe'))
if(hiddenWorkers){fs.writeFileSync(path.join(folder,'diagnostics.ts'),'const diagnosticProbe: number = \"not a number\";\n');fs.writeFileSync(path.join(folder,'plain.txt'),'Plain idle fixture')}
if (plainEngine) fs.writeFileSync(path.join(folder,'large.txt'),'PlainProbe first line\n'+'plain fixture line\n'.repeat(120000))
const typingSource = typingBenchmark ? 'TypingProbe first line\n' + 'a typical editable source line with some text\n'.repeat(32000) : ''
if (typingBenchmark) fs.writeFileSync(path.join(folder,'typing.txt'),typingSource)
if(languageMemory){
  fs.writeFileSync(path.join(folder,'style.css'),'body { color: #000; }')
  fs.writeFileSync(path.join(folder,'data.json'),'{"memory": true}')
  fs.writeFileSync(path.join(folder,'page.html'),'<html><body>memory fixture</body></html>')
}
fs.writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nLABEL sample=\\"true\\"\n')
const nested = path.join(folder, 'collapsed')
fs.mkdirSync(nested)
fs.writeFileSync(path.join(nested, 'untouched.rs'), 'pub const COLLAPSED: usize = 42;\n')
if (stress || searchBenchmark || resizeBenchmark) {
  const many = path.join(folder, 'many')
  fs.mkdirSync(many)
  for (let i = 0; i < 2100; i++) {
    fs.writeFileSync(path.join(many, 'sample' + String(i).padStart(4, '0') + '.txt'),
      i === 2099 ? 'tidecode_probe_single_hit\n' : 'ordinary fixture\n')
  }
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(folder, 'stress' + i + '.ts'), typescript('stress' + i + 'Probe'))
}
if (resizeBenchmark) {
  const git = (...args) => require('node:child_process').execFileSync('git', ['-c','core.hooksPath=NUL','-c','commit.gpgsign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args], {cwd:folder,stdio:'ignore'})
  fs.writeFileSync(path.join(folder,'.gitignore'),'many/\n')
  git('init','-q')
  git('add','alpha.ts','beta.ts','Dockerfile','.gitignore')
  git('commit','-qm','Initial fixture')
  for(let i=0;i<8;i++) {
    fs.writeFileSync(path.join(folder,'history.txt'),'fixture revision '+i+'\n')
    git('add','history.txt');git('commit','-qm','Fixture revision '+i)
  }
  for(let i=0;i<140;i++) fs.writeFileSync(path.join(folder,'change'+String(i).padStart(3,'0')+'.txt'),'untracked change\n')
}
if (retention) {
  for (let group=0; group<3; group++) {
    const dir=path.join(folder,'retention-'+group); fs.mkdirSync(dir)
    for(let i=0;i<10;i++) fs.writeFileSync(path.join(dir,`warm-${group}-${i}.ts`),typescript(`warm${group}_${i}_`))
  }
}
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
const reads = { documents: [], directories: [] }
const resizeProjectId='9d11d291-e620-4c43-a712-5d31da7246a0'
const emptyProjectId='9d11d291-e620-4c43-a712-5d31da7246a1'
const resizeChat=resizeBenchmark ? {id:'perf-chat-thread',title:'Resize benchmark chat',projectId:resizeProjectId,providerProfileId:'fixture-provider',updatedAt:Date.now(),pinned:false,archived:false} : undefined
if(resizeBenchmark||longEditor) {
  const profileDir=path.join(home,'.tidecode')
  fs.mkdirSync(profileDir,{recursive:true})
  const emptyFolder=path.join(scratch,'Empty fixture')
  fs.mkdirSync(emptyFolder)
  fs.writeFileSync(path.join(profileDir,'projects.json'), JSON.stringify({version:1,projects:[{id:resizeProjectId,root:fs.realpathSync(folder)},{id:emptyProjectId,root:fs.realpathSync(emptyFolder)}]}))
}
const resizeMessages = resizeBenchmark ? Array.from({length:22},(_,i)=>{
  const id='perf-turn-'+i
  const text='## Analysis '+i+'\n\n'+('The file handles a workspace operation and preserves existing data. This paragraph represents a typical explanation, with several words that reflow when a panel gets narrower.\n\n').repeat(3)+'- First finding\n- Second finding\n\n~~~ts\nconst fixture = "example";\n~~~'
  return [{role:'user',text:'Explain implementation '+i,turnId:id},{role:'assistant',text,turnId:id,live:{id,status:'completed',reasoning:'Fixture summary',model:'fixture',startedAt:1700000000000,finishedAt:1700000001000}}]
}).flat() : []

const memoryThreads=(chatMemory||readonlyMemory||streamBenchmark||longHistory||imageHoverMemory||diffSnapshotUi)?Array.from({length:longEditor?2:streamBenchmark||longHistory||imageHoverMemory||diffSnapshotUi?1:5},(_,i)=>({id:'memory-chat-'+i,title:'Memory chat '+i,projectId:longEditor?resizeProjectId:'chats',providerProfileId:streamBenchmark?'memory-profile':'fixture-provider',updatedAt:Date.now()-i,pinned:false,archived:false})):[]
const historyReads=new Map()
function memoryMessages(thread){
  if(diffSnapshotUi){const receipts=['first','second'].map(name=>({id:name,kind:'mutation',action:'edit',label:'Edited '+name+'.txt',path:name+'.txt',files:[{path:name+'.txt',addedLines:1,removedLines:1}],addedLines:1,removedLines:1}));return [{role:'user',turnId:'diff-fixture',text:'Edit two files'},{role:'assistant',text:'Updated both files',turnId:'diff-fixture',live:{id:'diff-fixture',model:'fixture',status:'completed',reasoning:'',startedAt:1,finishedAt:2,toolReceipts:receipts}}]}
  if(imageHoverMemory) return [{role:'user',turnId:'image-fixture',text:'@large.png',draft:{text:'@large.png',mentions:[{start:0,end:10,label:'@large.png',path:'@attachments/large.png',kind:'file'}]}}]
  return Array.from({length:longEditor&&thread.id.endsWith('-1')?5:historyCount},(_,i)=>{
    const id=thread.id+'-'+i
    const code=readonlyMemory?typescript('readonlyFixture'):'const '+id.replaceAll('-','_')+' = "'+('quite long example '.repeat(8))+'";'
    const text='Example '+id+'\n\n'+(longHistory?('This is a long transcript fixture with an ordinary paragraph and **important text**. It retains all content, links, and selections.\n\n').repeat(3):'')+'~~~ts\n'+code+'\n~~~'
    return [{role:'user',text:'Show example '+id,turnId:id},{role:'assistant',text,turnId:id,live:{id,status:'completed',reasoning:('Reasoning '+id+' ').repeat(streamBenchmark||longHistory?10:3000),model:'fixture',startedAt:1700000000000,reasoningStartedAt:1700000000100,finishedAt:1700000001000}}]
  }).flat()
}
const streamReasoning=Array.from({length:100},(_,i)=>' thought '+i)
const streamText=Array.from({length:500},(_,i)=>' token '+i)
const streamExpected=streamText.join('')
const streamPayload=[...streamReasoning.map(delta=>({type:'reasoning',delta})),{type:'working'},...streamText.map(delta=>({type:'text',delta})),{type:'completed',usage:{inputTokens:128,outputTokens:600}}]
const register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, callback) => register(channel, (event, ...args) => {
  if(streamBenchmark&&channel==='tidecode:ai:start'){
    const request=args[0]
    let index=0
    const send=()=>{
      if(event.sender.isDestroyed())return
      const part=streamPayload[index++]
      event.sender.send('tidecode:ai:run-event',{...part,id:request.id,at:Date.now()})
      if(index<streamPayload.length)setTimeout(send,2)
    }
    setTimeout(send,25)
    return {ok:true,value:{text:request.text}}
  }
  if (memoryConnected && channel === 'tidecode:ai:state') return {ok:true,value:{activeId:'memory-profile',profiles:[{id:'memory-profile',label:'Fixture',connected:true,planEnabled:false}],models:[{id:'gpt-6.1-sol',name:'GPT-6.1 Sol',profileId:'memory-profile',enabled:true,efforts:['medium'],contextWindowTokens:272000}]}}
  if (imageHoverMemory && channel==='tidecode:chat:attachment-preview') {const bytes=fs.readFileSync(process.env.TIDECODE_TEST_LARGE_PNG);return {ok:true,value:process.argv.includes('--binary-attachment-preview')?{mime:'image/png',bytes:Uint8Array.from(bytes).buffer}:'data:image/png;base64,'+bytes.toString('base64')}}
  if ((chatMemory||readonlyMemory||streamBenchmark||longHistory||imageHoverMemory||diffSnapshotUi) && channel === 'tidecode:chat:list') return {ok:true,value:memoryThreads}
  if ((chatMemory||readonlyMemory||streamBenchmark||longHistory||imageHoverMemory||diffSnapshotUi) && channel === 'tidecode:chat:read') {const thread=memoryThreads.find(item=>item.id===args[0]);if(thread){historyReads.set(thread.id,(historyReads.get(thread.id)||0)+1);return {ok:true,value:memoryMessages(thread)}}}
  if (resizeChat && channel === 'tidecode:chat:list') return {ok:true,value:[resizeChat]}
  if (resizeChat && channel === 'tidecode:chat:read' && args[0]===resizeChat.id) return {ok:true,value:resizeMessages}
  if(diffSnapshotUi&&channel==='tidecode:ai:read-tool-diff'){
    diffSnapshotReads++
    const name=args[1], common='unchanged content to preserve on reopen\n'.repeat(32000)
    return {ok:true,value:{filename:name+'.txt',oldContent:'Old_'+name+'\n'+common,newContent:'New_'+name+'\n'+common,status:'modified'}}
  }
  if (channel === 'tidecode:chat:read-activity') lazyActivityReads++
  if (channel === 'tidecode:projects:directory') reads.directories.push(args[1] ?? '')
  if (channel === 'tidecode:projects:document') reads.documents.push(args[1])
  return callback(event, ...args)
})
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const ms = from => Math.round(performance.now() - from)
function memory() {
  const rows = app.getAppMetrics()
  const total = filter => Math.round(rows.filter(filter).reduce((sum, row) =>
    sum + (row.memory.privateBytes ?? row.memory.workingSetSize), 0) / 1024)
  return { appMiB: total(() => true), rendererMiB: total(row => row.type === 'Tab') }
}
function cleanup() {
  try {
    const target = fs.realpathSync(scratch)
    if (path.dirname(target) === tempRoot && path.basename(target).startsWith('tidecode-perf-')) {
      fs.rmSync(target, { recursive: true, force: true })
    }
  } catch { /* Windows may still be closing the isolated profile. */ }
}
app.on('quit', cleanup)

async function run() {
  await app.whenReady()
  if(lazyActivityUi){
    const {registerHooks}=require('node:module')
    registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw error}}})
    const {ChatStore}=await import(pathToFileURL(path.join(__dirname,'../electron/chat/chatStore.ts')).href)
    const store=new ChatStore(home)
    try {
      await store.begin({id:'activity-fixture-run',threadId:'activity-fixture-chat',projectId:'chats',title:'Lazy activity fixture',profileId:'fixture',model:'fixture',text:'Inspect file'})
      const reasoning='Exact hidden reasoning fixture.\n\n'.repeat(200)
      const receipt={id:'activity-fixture-receipt',kind:'read',label:'Read fixture.ts',path:'fixture.ts',text:'Exact read payload.\n'.repeat(300),startLine:1,endLine:300}
      await store.appendToolReceipt('activity-fixture-run',receipt)
      await store.checkpoint('activity-fixture-run','Visible final answer',reasoning,10,1,{id:'activity-fixture-run',type:'completed'})
    }finally{await store.close()}
  }
  const opened = new Promise(resolve => {
    const onWindow = (_, win) => {
      win.setOpacity(0)
      win.webContents.once('did-finish-load', () => {
        if (!win.webContents.getURL().includes('/index.html')) return
        app.removeListener('browser-window-created', onWindow)
        win.hide()
        win.setSize(1280, 800)
        win.webContents.setBackgroundThrottling(false)
        resolve({ win, loaded: Promise.resolve() })
      })
    }
    app.on('browser-window-created', onWindow)
  })
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const { win, loaded } = await opened
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const until = async (fn, ...args) => {
    const end = performance.now() + 12_000
    while (performance.now() < end) {
      const result = await js(fn, ...args)
      if (result) return result
      await wait(8)
    }
    throw Error('Timed out waiting for ' + fn + ' with ' + JSON.stringify(args))
  }
  const click = async (selector, text = null) => {
    assert.ok(await js((selector, text) => {
      const item = [...document.querySelectorAll(selector)]
        .find(node => node.getClientRects().length && (text === null || node.textContent.trim() === text))
      item?.click()
      return !!item
    }, selector, text), 'Missing click target: ' + selector + ' ' + (text ?? ''))
  }
  const label = name => click('button[aria-label="' + name + '"]')
  const explored = '[aria-label="Project files"] button'
  const entry = name => until((selector, title) => [...document.querySelectorAll(selector)]
    .some(el => el.getClientRects().length && el.textContent.trim() === title), explored, name)
  const chunks = new Map()
  if (verify || plainEngine) {
    win.webContents.debugger.attach('1.3')
    win.webContents.debugger.on('message', (_, method, args) => {
      if (method !== 'Network.requestWillBeSent' || !args.request.url.startsWith('file:')) return
      const name = path.basename(new URL(args.request.url).pathname)
      chunks.set(name, (chunks.get(name) ?? 0) + 1)
    })
    await win.webContents.debugger.sendCommand('Network.enable')
  }
  function loadedGrammar(name) {
    return [...chunks.keys()].some(asset => asset.startsWith(name + '-') && asset.endsWith('.js'))
  }
  async function waitForGrammar(name) {
    const end = performance.now() + 10_000
    while (!loadedGrammar(name) && performance.now() < end) await wait(12)
    assert.ok(loadedGrammar(name), name + ' grammar not seen in production resource requests: ' + [...chunks.keys()])
  }
  async function openColored(name, marker) {
    const started = performance.now()
    await js((selector, name, marker) => {
      window.__tidecodePerfFirstPaint = undefined
      const entry = [...document.querySelectorAll(selector)].find(el => el.textContent.trim() === name)
      if (!entry) throw Error('Missing ' + name)
      const deadline = performance.now() + 8000
      const observe = () => {
        const line = [...document.querySelectorAll('main .monaco-editor .view-line')]
          .find(el => el.getClientRects().length && el.textContent.includes(marker))
        if (line) {
          window.__tidecodePerfFirstPaint = {
            colors: new Set([...line.querySelectorAll('span')].map(el => getComputedStyle(el).color)).size,
          }
        } else if (performance.now() < deadline) requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
      entry.click()
    }, explored, name, marker)
    const observed = await until(() => window.__tidecodePerfFirstPaint)
    if (verify) assert.ok(observed.colors > 1, 'First visible ' + name + ' frame must be highlighted')
    await js(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return ms(started)
  }

  await loaded
  await until(() => !!document.querySelector('textarea[aria-label="Message"]'))
  const startupMs = ms(began)
  await wait(450)
  const chat = memory()
  if(memoryConnected){
    await until(()=>Number(document.querySelector('[data-context-indicator]')?.dataset.contextUsed)>0)
    const tokenizerWarm=memory();await wait(7000);console.log(JSON.stringify({tokenizerWarm,tokenizerIdle:memory()}))
    if(assertMemory){
      if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
      await win.webContents.debugger.sendCommand('Page.enable')
      await win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:`const NativeWorker=window.Worker;window.contextWorkerStarts=0;window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);if(String(url).includes('contextTokenizer'))window.contextWorkerStarts++}}`})
      const reloaded = new Promise(resolve=>win.webContents.once('did-finish-load',resolve))
      win.webContents.reload()
      await reloaded
      await until(()=>Number(document.querySelector('[data-context-indicator]')?.dataset.contextUsed)>0)
      await wait(500)
      assert.equal(await js(()=>window.contextWorkerStarts),0,'Cached exact system estimate avoids allocating a worker on blank restart')
      console.log(JSON.stringify({cachedBlankRestart:memory(),contextWorkers:0}));return
    }
  }
  if(diffSnapshotUi){
    await click('[aria-label="Conversation history"] button','Memory chat 0')
    await until(()=>!!document.querySelector('[data-activity-kind="work"] > button'))
    await click('[data-activity-kind="work"] > button')
    const open=async name=>{await js(name=>[...document.querySelectorAll('[data-chat-diff-action]')].find(button=>button.textContent.includes('Edited '+name+'.txt')).click(),name);await until(marker=>[...document.querySelectorAll('[data-editor-chat-diff] .modified .view-line')].some(line=>line.textContent.includes(marker)),'New_'+name)}
    await open('first')
    await open('second')
    await until(()=>![...document.querySelectorAll('[data-warm-diff]')].some(el=>el.dataset.warmDiff.includes('first.txt')))
    await wait(800)
    assert.equal(diffSnapshotReads,2)
    const target=await js(()=>[...document.querySelectorAll('[data-tab-id]')].find(el=>el.dataset.tabId.includes('first.txt'))?.dataset.tabId)
    assert.ok(target,'Cold first diff still has a tab')
    await click('[data-tab-id='+JSON.stringify(target)+']')
    await until(()=>[...document.querySelectorAll('[data-editor-chat-diff] .modified .view-line')].some(line=>line.textContent.includes('New_first')))
    assert.equal(diffSnapshotReads,2,'Cold diff rehydrates its own snapshot rather than rereading current disk or history')
    console.log(JSON.stringify({diffSnapshotUi:{reads:diffSnapshotReads,memory:memory()}}))
    return
  }
  if(lazyActivityUi){
    await click('[aria-label="Conversation history"] button','Lazy activity fixture')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Visible final answer'))
    const summary=await js(()=>window.tidecodeChatHistory.read('activity-fixture-chat',true))
    assert.equal(summary.value[1].live.activityDeferred,true)
    assert.equal(summary.value[1].live.reasoning,'')
    assert.equal(lazyActivityReads,0)
    const work='[data-activity-kind="work"] > button'
    await click(work)
    await until(()=>document.querySelector('[data-worked-steps]')?.textContent.includes('Read fixture.ts'))
    assert.equal(lazyActivityReads,1)
    await click('[data-activity-kind="reasoning"] > button')
    await until(()=>document.querySelector('[data-worked-steps]')?.textContent.includes('Exact hidden reasoning fixture'))
    await click(work)
    await until(()=>!document.querySelector('[data-worked-steps]'))
    await click(work)
    await until(()=>document.querySelector('[data-worked-steps]')?.textContent.includes('Read fixture.ts'))
    assert.equal(lazyActivityReads,2,'Closed details released; reopening loads original again')
    const detail=await js(()=>window.tidecodeChatHistory.readActivity('activity-fixture-chat','activity-fixture-run'))
    assert.equal(detail.value.reasoning,'Exact hidden reasoning fixture.\n\n'.repeat(200))
    assert.equal(detail.value.toolReceipts[0].text,'Exact read payload.\n'.repeat(300))
    console.log('PASS: native collapsed history omits heavy activity, opens exact reasoning and receipt, and releases details on collapse')
    return
  }
  if(imageHoverMemory){
    await click('[aria-label="Conversation history"] button','Memory chat 0')
    await until(()=>!!document.querySelector('[data-image-reference]'))
    await wait(500)
    const before=memory(), started=performance.now()
    await js(()=>document.querySelector('[data-image-reference]').focus({preventScroll:true}))
    await until(()=>[...document.querySelectorAll('img')].some(img=>img.alt==='large.png'&&img.complete&&img.naturalWidth>0))
    await wait(400)
    // Force real image paint in the hidden production window; simply waiting
    // for an image load event does not guarantee a decoded bitmap was painted.
    const box=await js(()=>{const r=[...document.querySelectorAll('img')].find(img=>img.alt==='large.png').getBoundingClientRect();return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2),width:1,height:1}})
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
    const shot=await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',clip:{...box,scale:1},fromSurface:true})
    const pixel=require('electron').nativeImage.createFromBuffer(Buffer.from(shot.data,'base64')).toBitmap()
    assert.ok(Math.abs(pixel[0]-190)<=24&&Math.abs(pixel[1]-100)<=24&&Math.abs(pixel[2]-29)<=24,'Painted tooltip shows the actual fixture color: '+pixel.subarray(0,4).toString('hex'))
    await wait(300)
    const size=await js(()=>{const img=[...document.querySelectorAll('img')].find(img=>img.alt==='large.png');return {naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,width:img.width,height:img.height}})
    const hovered=memory()
    await js(()=>document.querySelector('[data-image-reference]').blur())
    await until(()=>![...document.querySelectorAll('img')].some(img=>img.alt==='large.png'))
    await wait(600)
    console.log(JSON.stringify({imageHover:{before,hovered,after:memory(),elapsedMs:ms(started),size,pixel:pixel.subarray(0,4).toString('hex')}}))
    return
  }
  async function assertDescriptiveCommandLayout() {
    const dimensions=await js(()=>{const dialog=document.querySelector('dialog[open]'),results=dialog.querySelector('[data-command-results]'),row=dialog.querySelector('[data-command-id="thread-memory-chat-0"]');return {width:parseFloat(getComputedStyle(dialog).width),expected:Math.min(720,innerWidth-32),maxHeight:parseFloat(getComputedStyle(results).maxHeight),glyph:!!row.querySelector('svg.lucide-message-circle')}})
    assert.ok(Math.abs(dimensions.width-dimensions.expected)<1&&dimensions.maxHeight<=480&&dimensions.glyph,JSON.stringify(dimensions))
    const icon=await js(()=>{const row=document.querySelector('[data-command-id="thread-memory-chat-0"]'),svg=row?.querySelector('svg');return {width:svg&&parseFloat(getComputedStyle(svg).width),height:svg&&parseFloat(getComputedStyle(svg).height),description:!!row?.querySelector('[data-command-description]')}})
    assert.deepEqual(icon,{width:14,height:14,description:true})
    const twoLineLayout=await js(()=>{const row=document.querySelector('[data-command-id="thread-memory-chat-0"]'),icon=row.querySelector('[data-command-icon]').getBoundingClientRect(),label=row.querySelector('[data-command-label]').getBoundingClientRect(),description=row.querySelector('[data-command-description]').getBoundingClientRect();return {left:Math.abs(icon.left-description.left),center:Math.abs(icon.top+icon.height/2-label.top-label.height/2),below:description.top-icon.bottom}})
    assert.ok(twoLineLayout.left<1&&twoLineLayout.center<1&&twoLineLayout.below>=-.5,JSON.stringify(twoLineLayout))
  }
  if(commandItemLayout){
    await label('New chat')
    await until(()=>!!document.querySelector('[data-command-id="thread-memory-chat-0"] [data-command-description]'))
    await assertDescriptiveCommandLayout()
    const pathLayout=()=>js(()=>{
      const row=document.querySelector('[data-command-id="thread-memory-chat-0"]')
      const middle=row.querySelector('[data-command-middle-description]'), [prefix,suffix]=middle.children
      const end=suffix.firstElementChild.getBoundingClientRect(), box=suffix.getBoundingClientRect()
      return {text:middle.textContent,description:row.getAttribute('aria-description'),prefixClipped:prefix.scrollWidth>prefix.clientWidth+1,
        prefixEllipsis:getComputedStyle(prefix).textOverflow,suffixClipped:end.width>box.width+1,suffixAtRight:Math.abs(end.right-box.right)<1}
    })
    const expectedPath=fs.realpathSync(folder)
    await js(()=>{document.querySelector('dialog[open]').style.width='min(900px, 95vw)'})
    const wide=await pathLayout()
    assert.equal(wide.text,expectedPath,'Absolute workspace path shown, not project name')
    assert.ok(wide.description.includes(expectedPath),'Complete path remains accessible')
    assert.ok(!wide.prefixClipped&&!wide.suffixClipped,JSON.stringify(wide))
    await js(()=>{document.querySelector('dialog[open]').style.width='320px'})
    const narrow=await pathLayout()
    assert.equal(narrow.text,expectedPath)
    assert.ok(narrow.prefixClipped&&narrow.suffixClipped&&narrow.suffixAtRight&&narrow.prefixEllipsis==='ellipsis',JSON.stringify(narrow))
    await js(()=>{document.querySelector('dialog[open]').style.width=''})
    const single=await js(()=>{const row=document.querySelector('[data-command-id="settings"]'),icon=row.querySelector('[data-command-icon]').getBoundingClientRect(),label=row.querySelector('[data-command-label]').getBoundingClientRect();return {primary:!!row.querySelector('[data-command-primary]'),offset:Math.abs(icon.top+icon.height/2-label.top-label.height/2),description:!!row.querySelector('[data-command-description]')}})
    assert.ok(!single.primary&&!single.description&&single.offset<1,JSON.stringify(single))
    await click('[data-command-id="settings"]')
    await click('button','Editor View')
    await click('button','Back to app')
    await until(()=>!!document.querySelector('nav[aria-label="Workspace activity"]'))
    await label('Projects')
    await click('[data-command-id="'+resizeProjectId+'"]')
    await label('Chat history')
    await until(()=>!!document.querySelector('[data-command-id="thread-memory-chat-0"]'))
    assert.ok(await js(()=>{const row=document.querySelector('[data-command-id="thread-memory-chat-0"]'),pin=document.querySelector('[data-command-id="pin-thread-memory-chat-0"]'),archive=document.querySelector('[data-command-id="archive-thread-memory-chat-0"]');return row.querySelector('[data-command-icon] svg.lucide-message-circle')&&!row.querySelector('[data-command-primary]')&&pin?.querySelector('svg')&&archive?.querySelector('svg')&&pin.getBoundingClientRect().height===row.getBoundingClientRect().height&&archive.getBoundingClientRect().height===row.getBoundingClientRect().height}))
    console.log('PASS: Chat recent descriptions beneath title icon, absolute paths with responsive middle truncation, single-line command alignment, and Editor history actions.')
    return
  }
  if(longEditor){
    let chatSpacing, chatExplorerStyle
    const readExplorerStyle=()=>js(()=>{
      const row=[...document.querySelectorAll('[aria-label="Project files"] button')].find(e=>e.getClientRects().length&&e.textContent.trim()==='alpha.ts')
      const style=getComputedStyle(row)
      return {height:style.height,fontSize:style.fontSize,lineHeight:style.lineHeight,color:style.color}
    })
    const readMessageSpacing=()=>js(()=>{
      const list=document.querySelector('[aria-label="Conversation"] [role=log]')
      const user=list.querySelector('article[aria-label="You"]')
      const assistant=list.querySelector('article[aria-label="Assistant"]')
      const body=assistant.querySelector('[data-response-body]')
      const userRect=user.getBoundingClientRect(), assistantRect=assistant.getBoundingClientRect()
      const listStyle=getComputedStyle(list), assistantStyle=getComputedStyle(assistant)
      return {padding:listStyle.padding,gap:listStyle.gap,
        rowInset:Math.round(assistantRect.left-userRect.left),
        contentInset:Math.round(body.getBoundingClientRect().left-userRect.left),
        widthInset:Math.round(userRect.width-assistantRect.width),
        assistantPadding:assistantStyle.paddingInline, lineHeight:assistantStyle.lineHeight,
        userPadding:getComputedStyle(user.querySelector('[data-user-surface]')).padding}
    })
    if(currentCommand){
      const rail='[role=separator][aria-label="Resize sidebar"]'
      await until(selector=>!!document.querySelector(selector),rail)
      assert.equal(await js(selector=>document.querySelector(selector).getAttribute('aria-valuemin'),rail),'240')
      await js(selector=>document.querySelector(selector).dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true})),rail)
      await until(()=>Math.abs(document.querySelector('[data-sidebar-panel]').getBoundingClientRect().width-240)<1)
      await until(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.layout?.chatSidebarWidth===240)
      await click('[aria-label="Conversation history"] button','Memory chat 0')
      await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-4'))
      const dimensions=await js(()=>{
        const convo=document.querySelector('[aria-label="Conversation"]')
        return {messages:convo.querySelector('[role=log]').getBoundingClientRect().width,
          footer:document.querySelector('textarea[aria-label="Message"]').closest('footer')?.getBoundingClientRect().width,
          cap:getComputedStyle(convo).getPropertyValue('--chat-width').trim()}
      })
      assert.equal(dimensions.cap,'560px')
      chatSpacing=await readMessageSpacing()
      assert.equal(chatSpacing.padding,'14px 2px')
      assert.equal(chatSpacing.contentInset,9)
      assert.ok(dimensions.messages<=560 && dimensions.footer<=560,JSON.stringify(dimensions))
      if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
      const point=await js(()=>{
        const user=document.querySelector('[aria-label="Conversation"] article[aria-label="You"]:last-of-type') ||
          [...document.querySelectorAll('[aria-label="Conversation"] article[aria-label="You"]')].at(-1)
        user.scrollIntoView({block:'center'})
        const row=user.getBoundingClientRect(), bubble=user.querySelector('[data-user-surface]').getBoundingClientRect()
        return {x:Math.round(row.right-18),y:Math.round(bubble.top+bubble.height/2),turn:user.dataset.turnId,bubbleRight:bubble.right}
      })
      assert.ok(point.x>point.bubbleRight)
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y,buttons:0,button:'none'})
      await until(turn=>{
        const row=document.querySelector('[aria-label="You"][data-turn-id="'+turn+'"]')
        const actions=row?.nextElementSibling?.querySelector('[class*="responseActions"]')
        return row?.matches(':hover') && actions && getComputedStyle(actions).opacity==='1'
      },point.turn)
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1,buttons:0,button:'none'})
      await until(turn=>{
        const row=document.querySelector('[aria-label="You"][data-turn-id="'+turn+'"]')
        const actions=row?.nextElementSibling?.querySelector('[class*="responseActions"]')
        return actions&&getComputedStyle(actions).opacity==='0'
      },point.turn)
      await label('New chat')
      await assertDescriptiveCommandLayout()

      await win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
      await until(()=>!document.querySelector('dialog[open]'))
      console.log('PASS: Chat View narrower column, persisted 240px sidebar, full user-row hover and two-line icon')
      assert.ok(await js(()=>!document.querySelector('button[aria-label="Explorer"],button[aria-label="Search"]')))
      await label('Open side panel')
      await until(()=>document.querySelector('[aria-label="Source Control panel"]')?.getClientRects().length)
      const openPanel=async name=>{await label('Open panels');await until(()=>document.querySelector('[role="menu"][aria-label="Open panels"]')?.getClientRects().length);await click('[role="menuitem"]',name)}
      const controls=await js(()=>['Open panels','Collapse side panel'].map(label=>{
        const el=document.querySelector('button[aria-label="'+label+'"]'), rect=el.getBoundingClientRect(), glyph=el.querySelector('svg').getBoundingClientRect()
        return {size:[rect.width,rect.height],glyph:[glyph.width,glyph.height],center:rect.top+rect.height/2,glyphCenter:glyph.top+glyph.height/2}
      }))
      assert.deepEqual(controls[0].size,[26,26])
      assert.deepEqual(controls[0].glyph,[16,16])
      assert.deepEqual(controls[0],controls[1],'Plus and collapse have identical scale and vertical alignment')
      assert.ok(await js(()=>!document.querySelector('button[aria-label="Terminal"]')))
      await label('Open panels')
      await until(()=>document.querySelector('[role="menu"][aria-label="Open panels"]')?.getClientRects().length)
      const menuScale=await js(()=>{
        const menu=document.querySelector('[role="menu"][aria-label="Open panels"]')
        return {width:menu.getBoundingClientRect().width,items:[...menu.querySelectorAll('[role="menuitem"]')].map(item=>({
          height:item.getBoundingClientRect().height,font:getComputedStyle(item).fontSize,icon:item.querySelector('svg').getBoundingClientRect().height
        }))}
      })
      assert.ok(menuScale.width>=148 && menuScale.width<=160,JSON.stringify(menuScale))
      assert.equal(menuScale.items.length,4)
      assert.ok(menuScale.items.every(item=>item.height>=26&&item.height<=28&&item.font==='12px'&&item.icon===14),JSON.stringify(menuScale))
      await click('[role="menuitem"]','Explorer')
      await entry('alpha.ts')
      chatExplorerStyle=await readExplorerStyle()
      assert.equal(chatExplorerStyle.height,'32px')
      assert.equal(await js(()=>document.querySelector('[data-tab-id="chat-explorer"]').getAttribute('aria-pressed')),'true')
      await click(explored,'alpha.ts')
      await until(()=>document.querySelector('[aria-label="File panel"] .monaco-editor')?.getClientRects().length)
      await openPanel('Search')
      await until(()=>document.activeElement?.getAttribute('aria-label')==='Search project files')
      await js(()=>{
        const input=document.querySelector('input[aria-label="Search project files"]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'betaProbe799')
        input.dispatchEvent(new Event('input',{bubbles:true}))
      })
      await until(()=>document.querySelector('button[aria-label^="beta.ts, line 800,"]')?.getClientRects().length)
      await click('button[aria-label^="beta.ts, line 800,"]')
      await until(()=>document.querySelector('[aria-label="File panel"] [data-tab-id="beta.ts"][aria-pressed="true"]') && document.querySelector('[aria-label="File panel"] .view-lines')?.textContent.includes('betaProbe799'))
      await label('Search tab')
      await until(()=>document.querySelector('input[aria-label="Search project files"]').value==='betaProbe799')
      await label('Explorer tab')
      await entry('alpha.ts')
      await label('Search tab')
      await until(()=>document.querySelector('input[aria-label="Search project files"]').value==='betaProbe799')
      await label('Close Search tab')
      await until(()=>!document.querySelector('[data-tab-id="chat-search"]'))
      await openPanel('Search')
      await until(()=>document.querySelector('input[aria-label="Search project files"]').value==='')
      await label('Source Control tab')
      await until(()=>document.querySelector('[aria-label="Source Control panel"]')?.getClientRects().length)
      await openPanel('Terminal')
      await until(()=>document.querySelector('section[aria-label="Terminal"]:not([hidden])')?.getClientRects().length)
      await openPanel('Hide terminal')
      await until(()=>!document.querySelector('section[aria-label="Terminal"]:not([hidden])')?.getClientRects().length)
      await label('Collapse side panel')
      await until(()=>!document.querySelector('button[aria-label="Open panels"]'))
      console.log('PASS: aligned compact panel menu, Explorer/Search tabs, real file and search navigation, terminal toggle and collapse')

    }
    await label('New chat')
    await click('[data-command-id="settings"]')
    await click('button', 'Editor View')
    await click('button', 'Back to app')
    await until(() => !!document.querySelector('nav[aria-label="Workspace activity"]'))
    await label('Projects')
    await click('[data-command-id="'+resizeProjectId+'"]')
    await entry('alpha.ts')
    const openThread=async id=>{await label('Chat history');await until(id=>!!document.querySelector('[data-command-id="thread-'+id+'"]'),id);await click('[data-command-id="thread-'+id+'"]')}
    if(currentCommand){
      assert.deepEqual(await readExplorerStyle(),chatExplorerStyle,'Explorer has the same row styling in both views')
      const close=async()=>{await win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await until(()=>!document.querySelector('dialog[open]'))}
      const assertCurrent=async(id,history=false)=>{
        await until(id=>!!document.querySelector('dialog[open] [data-command-id="'+id+'"][aria-current="true"]'),id)
        const result=await js((id,history)=>{
          const row=document.querySelector('dialog[open] [data-command-id="'+id+'"]')
          const style=getComputedStyle(row,history?'::before':null)
          const probe=document.createElement('span');probe.style.backgroundColor='var(--ss-selected)';row.append(probe)
          const expected=getComputedStyle(probe).backgroundColor;probe.remove()
          return {count:document.querySelectorAll('dialog[open] [aria-current="true"]').length,background:style.backgroundColor,expected,end:style.insetInlineEnd}
        },id,history)
        assert.equal(result.count,1)
        assert.equal(result.background,result.expected,'Current destination has persistent selected background')
        if(history)assert.equal(result.end,'-60px','History highlight spans both action columns')
      }
      if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
      const assertHover=async(current,other,history=false)=>{
        const bounds=await js((id,other,history)=>{
          const current=document.querySelector('dialog[open] [data-command-id="'+id+'"]')
          const row=document.querySelector('dialog[open] [data-command-id="'+other+'"]')
          const a=current.getBoundingClientRect(), b=row.getBoundingClientRect()
          return {x:Math.round(b.left+b.width*.35),y:Math.round(b.top+b.height*.5),gap:Math.max(b.top-a.bottom,a.top-b.bottom)}
        },current,other,history)
        assert.ok(Math.abs(bounds.gap-4)<1,'Rows have a four-pixel gap: '+bounds.gap)
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:bounds.x,y:bounds.y,button:'none',buttons:0})
        const state=await until((id,history)=>{
          const row=document.querySelector('dialog[open] [data-command-id="'+id+'"]')
          if(!row.matches(':hover'))return false
          const probe=document.createElement('span');probe.style.backgroundColor='var(--ss-hover)';row.append(probe)
          const expected=getComputedStyle(probe).backgroundColor;probe.remove()
          const background=getComputedStyle(row,history?'::before':null).backgroundColor
          return background===expected&&{background,expected}
        },other,history)
        assert.equal(state.background,state.expected)
        await assertCurrent(current,history)
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1,button:'none',buttons:0})
        await until((id,history)=>{const row=document.querySelector('dialog[open] [data-command-id="'+id+'"]');return !row.matches(':hover')&&(history?getComputedStyle(row,'::before').content==='none':getComputedStyle(row).backgroundColor==='rgba(0, 0, 0, 0)')},other,history)
      }
      await label('Projects');await assertCurrent(resizeProjectId);await assertHover(resizeProjectId,emptyProjectId);await click('[data-command-id="'+emptyProjectId+'"]')
      await label('Projects');await assertCurrent(emptyProjectId);await click('[data-command-id="'+resizeProjectId+'"]')
      await entry('alpha.ts')
      await openThread('memory-chat-0')
      await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-4'))
      assert.deepEqual(await readMessageSpacing(),chatSpacing,'Chat View and Editor View have matching message geometry')
      console.log('PASS: shared compact message spacing and alignment in both views')
      await label('Chat history');await assertCurrent('thread-memory-chat-0',true);await assertHover('thread-memory-chat-0','thread-memory-chat-1',true);await close()
      await openThread('memory-chat-1')
      await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-1-4'))
      await label('Chat history');await assertCurrent('thread-memory-chat-1',true);await close()
      await click('[aria-label="Open chats"] [data-tab-id="memory-chat-0"]')
      await label('Chat history');await assertCurrent('thread-memory-chat-0',true);await assertHover('thread-memory-chat-0','thread-memory-chat-1',true);await close()
      await label('Settings')
      assert.ok(await js(()=>!document.body.textContent.includes('Ctrl-drag scrolling')))
      assert.ok(await js(async ()=>!Object.hasOwn((await window.tidecodeSettings.read()).value,'ctrlDragScroll')))
      await click('button','Back to app')
      await label('Settings')
      await click('[aria-label="Theme"] button','Dark')
      await click('button','Back to app')
      await until(()=>document.documentElement.dataset.theme==='dark')
      await label('Projects');await assertCurrent(resizeProjectId);await assertHover(resizeProjectId,emptyProjectId);await close()
      await label('Chat history');await assertCurrent('thread-memory-chat-0',true);await assertHover('thread-memory-chat-0','thread-memory-chat-1',true);await close()
      console.log('PASS: project and chat current highlight follows switching; retired gesture preference absent')
      return
    }
    await openThread('memory-chat-0')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-499'))
    await js(()=>{const a=document.querySelector('[aria-label="Conversation"]');const target=a.querySelector('[data-turn-id="memory-chat-0-250"][aria-label="You"]');a.scrollTop+=target.getBoundingClientRect().top-a.getBoundingClientRect().top+10})
    await wait(500)
    const anchor=()=>js(()=>{const a=document.querySelector('[aria-label="Conversation"]');const top=a.getBoundingClientRect().top;const row=[...a.querySelectorAll(':scope > [role="log"] > article')].find(row=>row.getBoundingClientRect().bottom>top);return {turn:row?.dataset.turnId,role:row?.getAttribute('aria-label'),offset:row?.getBoundingClientRect().top-top}})
    const before=await anchor()
    assert.equal(before.turn,'memory-chat-0-250','Fixture starts at known detached turn')
    await js(()=>{const now=Date.now.bind(Date),later=window.setTimeout.bind(window);let offset=0;Date.now=()=>now()+offset;window.advanceRetentionClock=()=>{offset+=300100};window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args)})
    await openThread('memory-chat-1')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-1-4'))
    await js(()=>{window.advanceRetentionClock();Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>"visible"});window.dispatchEvent(new Event("focus"))})
    await wait(300)
    await until(()=>!document.querySelector('[data-chat-tab-content="memory-chat-0"]'))
    await click('[aria-label="Open chats"] [data-tab-id="memory-chat-0"]')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-499'))
    await wait(700)
    const after=await anchor()
    assert.equal(after.turn,before.turn,'Evicted long transcript restores exact visible turn')
    assert.equal(after.role,before.role,'Evicted long transcript restores exact message')
    assert.ok(Math.abs(after.offset-before.offset)<3,JSON.stringify({before,after}))
    console.log(JSON.stringify({longEditorAnchor:{before,after,historyReads:Object.fromEntries(historyReads)}}))
    return
  }
  if(longHistory){
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
    await win.webContents.debugger.sendCommand('Performance.enable')
    const metrics=async()=>Object.fromEntries((await win.webContents.debugger.sendCommand('Performance.getMetrics')).metrics.map(item=>[item.name,item.value]))
    const initial=await metrics(), started=performance.now()
    await click('[aria-label="Conversation history"] button','Memory chat 0')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-499'))
    await until(()=>document.querySelectorAll('[aria-label="Conversation"] article').length===1000)
    await wait(600)
    const opened=await metrics(), openMs=ms(started), openMemory=memory()
    const bottom=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]');return {distance:a.scrollHeight-a.clientHeight-a.scrollTop,height:a.scrollHeight}})
    assert.ok(bottom.distance<=2,'Initial long history follows latest')
    // Select entire log natively, preserving all text even when offscreen.
    const selected=await js(()=>{const log=document.querySelector('[aria-label="Messages"]');const range=document.createRange();range.selectNodeContents(log);const s=getSelection();s.removeAllRanges();s.addRange(range);const text=s.toString();s.removeAllRanges();return text.includes('Example memory-chat-0-0')&&text.includes('Example memory-chat-0-499')})
    assert.ok(selected,'Native selection sees both ends of transcript')
    for(let step=1;step<=8;step++) {await js(step=>{const a=document.querySelector('[aria-label="Conversation"]');a.scrollTop=(a.scrollHeight-a.clientHeight)*(1-step/8)},step);await wait(100)}
    await wait(500)
    const top=await js(()=>{const a=document.querySelector('[aria-label="Conversation"]');return {top:a.scrollTop,content:a.querySelector('article')?.textContent}})
    assert.ok(top.top<=2&&top.content.includes('Show example memory-chat-0-0'),'First historical turn is reachable')
    const scrolled=await metrics(), scrolledMemory=memory()
    await click('button','Jump to latest')
    await until(()=>{const a=document.querySelector('[aria-label="Conversation"]');return a.scrollHeight-a.clientHeight-a.scrollTop<=2})
    const extract=(a,b)=>Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleCount','LayoutCount','Nodes','JSHeapUsedSize'].map(k=>[k,Math.round((b[k]-a[k])*1000)/1000]))
    console.log(JSON.stringify({longHistory:{openMs,openMemory,scrolledMemory,initialBottom:bottom,openMetrics:extract(initial,opened),scrollMetrics:extract(opened,scrolled)}}))
    return
  }
  if(streamBenchmark){
    await click('[aria-label="Conversation history"] button','Memory chat 0')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example memory-chat-0-99'))
    await wait(1000)
    await js(()=>{
      const area=document.querySelector('[aria-label="Conversation"]')
      window.streamPaints=0;window.streamLongTasks=0
      window.streamMutations=new MutationObserver(records=>{if(records.some(r=>!r.target.parentElement?.closest('[data-ss-scrollbar-layer]')))window.streamPaints++})
      window.streamMutations.observe(area,{subtree:true,childList:true,characterData:true})
      const observer=new PerformanceObserver(list=>{window.streamLongTasks+=list.getEntries().length})
      observer.observe({entryTypes:['longtask']});window.streamLongObserver=observer
      const field=document.querySelector('textarea[aria-label="Message"]')
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,'Stream benchmark')
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
    await win.webContents.debugger.sendCommand('Performance.enable')
    const metrics=async()=>Object.fromEntries((await win.webContents.debugger.sendCommand('Performance.getMetrics')).metrics.map(item=>[item.name,item.value]))
    const before=await metrics(),started=performance.now()
    await until(()=>!!document.querySelector('button[aria-label="Send message"]:not(:disabled)'))
    await label('Send message')
    await until(expected=>document.querySelector('[aria-label="Conversation"] article[aria-label="Assistant"]:last-child [data-response-body]')?.textContent.trim()===expected.trim()&&!!document.querySelector('button[aria-label="Send message"]'),streamExpected)
    const elapsed=performance.now()-started,after=await metrics()
    const observed=await js(()=>{window.streamMutations.disconnect();window.streamLongObserver.disconnect();return {mutationDeliveries:window.streamPaints,longTasks:window.streamLongTasks,assistantRows:document.querySelectorAll('[aria-label="Conversation"] article[aria-label="Assistant"]').length}})
    const metricsDelta=Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration','LayoutCount','RecalcStyleCount'].map(key=>[key,Math.round((after[key]-before[key])*1000)/1000]))
    console.log(JSON.stringify({stream:{events:streamPayload.length,elapsedMs:Math.round(elapsed),...observed,metricsDelta,memory:memory()}}))
    return
  }
  if(readonlyMemory){
    await js(()=>{const NativeWorker=window.Worker;window.readonlyWorkers=[];window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);window.readonlyWorkers.push(String(url))}}})
    await click('[aria-label="Conversation history"] button','Memory chat 0')
    await until(()=>[...document.querySelectorAll('[data-code-block] .monaco-editor .view-line')].some(el=>el.textContent.includes('readonlyFixture0')))
    await wait(1000)
    const bottomViewers=await js(()=>[...document.querySelectorAll('[data-code-block] .monaco-editor')].map(el=>el.closest('article')?.dataset.turnId))
    assert.ok(bottomViewers.length>0)
    await js(()=>{document.querySelector('[aria-label="Conversation"]').scrollTop=0})
    await wait(6000)
    const topViewers=await js(()=>[...document.querySelectorAll('[data-code-block] .monaco-editor')].map(el=>el.closest('article')?.dataset.turnId))
    assert.ok(topViewers.length>0&&bottomViewers.every(id=>!topViewers.includes(id)),'Offscreen large chat viewers released their editor instances')
    const workers=await js(()=>window.readonlyWorkers)
    const colors=await js(()=>{const line=[...document.querySelectorAll('[data-code-block] .monaco-editor .view-line')].find(el=>el.textContent.includes('readonlyFixture0'));return new Set([...line.querySelectorAll('span')].map(el=>getComputedStyle(el).color)).size})
    assert.ok(colors>1,'Read-only code keeps syntax colors')
    assert.ok(!workers.some(url=>url.includes('ts.worker')),'Read-only code never allocates a TypeScript semantic worker')
    console.log(JSON.stringify({readonlySyntaxColors:colors,workers,bottomViewers:bottomViewers.length,topViewers:topViewers.length,memory:memory()}))
    return
  }
  if(chatMemory){
    const selectThread=async i=>{
      await click('[aria-label="Conversation history"] button','Memory chat '+i)
      await until(id=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Example '+id+'-19'),'memory-chat-'+i)
    }
    await selectThread(0)
    await until(()=>document.querySelectorAll('[data-code-block]').length===20)
    // Visit every part of the conversation. The old code viewer permanently
    // mounted Monaco instances for each fenced snippet brought near the viewport.
    for(let step=0;step<=12;step++){
      await js(step=>{const view=document.querySelector('[aria-label="Conversation"]');view.scrollTop=(view.scrollHeight-view.clientHeight)*(1-step/12)},step)
      await wait(120)
    }
    await wait(700)
    const codeViewers=await js(()=>({blocks:document.querySelectorAll('[data-code-block]').length,monaco:document.querySelectorAll('[data-code-block] .monaco-editor').length,static:document.querySelectorAll('[data-code-viewer="static"]').length}))
    const afterCodeScroll=memory()
    if(assertMemory){
      assert.equal(codeViewers.static,20);assert.equal(codeViewers.monaco,0)
      await js(()=>{const block=document.querySelector('[data-code-block]');block.scrollIntoView({block:'center'});block.style.width='175px'})
      await until(()=>{const pre=document.querySelector('[data-code-block] pre');return pre&&pre.scrollWidth>pre.clientWidth})
      const height=await js(()=>document.querySelector('[data-code-block] pre').scrollHeight)
      await click('[data-code-block] button[aria-label="Word wrap"]')
      await until(before=>{const pre=document.querySelector('[data-code-block] pre');return pre&&pre.scrollWidth<=pre.clientWidth+1&&pre.scrollHeight>before},height)
      await click('[data-code-block] button[aria-label="Word wrap"]')
      await until(()=>{const pre=document.querySelector('[data-code-block] pre');return pre&&pre.scrollWidth>pre.clientWidth})
      await until(()=>[...document.querySelectorAll('[data-code-block] pre span')].some(el=>el.style.getPropertyValue('--ss-code-light')))
    }
    for(let i=1;i<5;i++)await selectThread(i)
    const afterHistoryVisits=memory()
    await selectThread(0)
    if(assertMemory)assert.equal(historyReads.get(memoryThreads[0].id),2,'Old inactive history is rehydrated under budget pressure')
    console.log(JSON.stringify({chat,codeViewers,afterCodeScroll,afterHistoryVisits,afterReopen:memory(),historyReads:Object.fromEntries(historyReads)}))
    return
  }
  await label('New chat')
  await click('[data-command-id="settings"]')
  await click('button', 'Editor View')
  await click('button', 'Back to app')
  await until(() => !!document.querySelector('nav[aria-label="Workspace activity"]'))
  await label('Projects')
  const beforeProject = performance.now()
  await click('[data-command-id="add-project"]')
  await entry('alpha.ts')
  const projectMs = ms(beforeProject)
  await wait(1500)
  const idleProject = memory()
  if(hiddenWorkers){
    await js(()=>{const Native=window.Worker;window.hiddenWorkerRecords=[];window.Worker=class extends Native{constructor(url,options){super(url,options);this.record={url:String(url),terminated:false};window.hiddenWorkerRecords.push(this.record)}terminate(){this.record.terminated=true;return super.terminate()}}})
    await entry('diagnostics.ts');await openColored('diagnostics.ts','diagnosticProbe')
    await until(()=>!!document.querySelector('main .monaco-editor .squiggly-error'))
    const uri=await js(()=>document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri)
    await wait(600)
    const active=memory()
    await entry('plain.txt');await openColored('plain.txt','Plain')
    await wait(6500)
    const hidden=memory(), hiddenRecords=await js(()=>window.hiddenWorkerRecords.slice())
    assert.ok(hiddenRecords.some(item=>item.url.includes('ts.worker')),'Actual TS worker started')
    const released=hiddenRecords.filter(item=>item.url.includes('ts.worker')).every(item=>item.terminated)
    if(process.argv.includes('--assert-hidden-worker-release'))assert.ok(released,'Hidden retained TypeScript model frees idle worker')
    await click('[data-tab-id="diagnostics.ts"]')
    await until(()=>!!document.querySelector('main .monaco-editor .squiggly-error'))
    assert.equal(await js(()=>document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri),uri,'Original model survived while worker was closed')
    const records=await js(()=>window.hiddenWorkerRecords.slice())
    if(released)assert.ok(records.some(item=>item.url.includes('ts.worker')&&!item.terminated),'Diagnostics restart after reactivation')
    console.log(JSON.stringify({hiddenWorkers:{active,hidden,released,records,restored:memory()}}))
    return
  }
  if (idleProbe) {
    async function sample(label) {
      await wait(2500)
      const before = new Map(app.getAppMetrics().map(row=>[row.pid,row.cpu.cumulativeCPUUsage??0]))
      await wait(5000)
      return {label,memory:memory(),cpu:app.getAppMetrics().map(row=>({type:row.type,cpuSeconds:Math.round(((row.cpu.cumulativeCPUUsage??0)-(before.get(row.pid)??0))*1000)/1000,privateMiB:Math.round((row.memory.privateBytes??row.memory.workingSetSize)/1024)}))}
    }
    const projectIdle=await sample('project')
    await openColored('alpha.ts','alphaProbe0')
    const fileIdle=await sample('file')
    console.log(JSON.stringify({idleProbe:[projectIdle,fileIdle]}))
    return
  }
  if (plainEngine) {
    await entry('large.txt')
    const plainMs=await openColored('large.txt','PlainProbe')
    await wait(1200)
    const plainResources=[...chunks.keys()],plainMemory=memory()
    const plainColor=await js(()=>getComputedStyle(document.querySelector('main .monaco-editor .view-line span span')??document.querySelector('main .monaco-editor .view-line')).color)
    await openColored('alpha.ts','alphaProbe0')
    await wait(600)
    const codeColors=await js(()=>new Set([...document.querySelectorAll('main .monaco-editor .view-line span[class]')].map(el=>getComputedStyle(el).color)).size)
    assert.ok(codeColors>1,'Later syntax file still receives actual distinct token colors')
    const coreBeforeCode=plainResources.some(name=>name.startsWith('core-'))
    const coreAfterCode=[...chunks.keys()].some(name=>name.startsWith('core-'))
    console.log(JSON.stringify({plainEngine:{plainMs,plainMemory,plainColor,coreBeforeCode,coreAfterCode,codeColors}}))
    assert.equal(coreAfterCode,true,'Syntax view loads TextMate on demand')
    return
  }
  if (typingBenchmark) {
    await entry('typing.txt')
    await openColored('typing.txt','TypingProbe')
    await wait(600)
    if(!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    await win.webContents.debugger.sendCommand('Performance.enable')
    const metrics = async () => Object.fromEntries((await win.webContents.debugger.sendCommand('Performance.getMetrics')).metrics.map(item=>[item.name,item.value]))
    await js(()=>document.querySelector('main .monaco-editor [role="textbox"]').focus())
    const initial = await metrics(), initialMemory = memory(), timings=[]
    for(let i=1;i<=20;i++) {
      const start=performance.now()
      await win.webContents.insertText('x')
      await until(marker=>[...document.querySelectorAll('main .monaco-editor .view-line')].some(el=>el.getClientRects().length&&el.textContent.includes(marker)), 'x'.repeat(i)+'TypingProbe')
      timings.push(ms(start))
      await wait(30)
    }
    const after = await metrics()
    await wait(1000)
    assert.equal(fs.readFileSync(path.join(folder,'typing.txt'),'utf8'),'x'.repeat(20)+typingSource,'Autosave preserves all bytes after rapid edits')
    console.log(JSON.stringify({typing:{bytes:typingSource.length,edits:20,medianMs:timings.slice().sort((a,b)=>a-b)[10],p95Ms:timings.slice().sort((a,b)=>a-b)[18],initialMemory,finalMemory:memory(),scriptSeconds:after.ScriptDuration-initial.ScriptDuration,taskSeconds:after.TaskDuration-initial.TaskDuration}}))
    return
  }
  if (resizeBenchmark) {
    await openColored('alpha.ts', 'alphaProbe0')
    await click(explored, 'many')
    await entry('sample0000.txt')
    await wait(1200)
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    const cdp = win.webContents.debugger
    await cdp.sendCommand('Performance.enable')
    const sendMouse = (type, x, y, pressed) => cdp.sendCommand('Input.dispatchMouseEvent', {
      type, x: Math.round(x), y: Math.round(y), button: pressed || type === 'mouseReleased' ? 'left' : 'none',
      buttons: pressed ? 1 : 0, ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
    })
    const measures = []
    async function measureResize(scenario, separator = 'Resize sidebar', reverse = false) {
    for (let run = 0; run < 3; run++) {
      const bounds = await js(separator => {
        const layout = document.querySelector('nav[aria-label="Workspace activity"]').parentElement
        const handle = layout.querySelector('[aria-label="'+separator+'"]')
        const panel = document.getElementById(handle.getAttribute('aria-controls'))
        const rect = handle.getBoundingClientRect()
        const edge = panel.getBoundingClientRect()
        const x=Math.round((separator==='Resize AI chat'?edge.left:edge.right)+4)
        const y=[.48,.25,.75].map(f=>Math.round(rect.top+rect.height*f)).find(y=>document.elementFromPoint(x,y)===handle)
        return {x,y:y ?? Math.round(rect.top+rect.height*.48),hit:y!==undefined,width: edge.width,
          min: Number(handle.getAttribute('aria-valuemin')), max: Number(handle.getAttribute('aria-valuemax') || (separator==='Resize AI chat'?innerWidth*.5:180+innerWidth*.12))}
      }, separator)
      if (!bounds.hit) {
        console.log(JSON.stringify({scenario,skipped:'divider not hit-testable in fixture',bounds}))
        if (process.argv.includes('--verify-resize')) assert.ok(bounds.hit,'Divider reachable: '+separator)
        return
      }
      await sendMouse('mouseMoved', bounds.x, bounds.y, false)
      await sendMouse('mousePressed', bounds.x, bounds.y, true)
      await until(separator=>document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="'+separator+'"]').dataset.dragging==='true',separator)
      await js(() => {
        const layout = document.querySelector('nav[aria-label="Workspace activity"]').parentElement
        const samples = [], changes = {count:0}, observed = new MutationObserver(records=>changes.count+=records.length)
        observed.observe(layout,{attributes:true,attributeFilter:['style']})
        let last=performance.now(), frame
        const tick=time=>{samples.push(time-last);last=time;frame=requestAnimationFrame(tick)}
        frame=requestAnimationFrame(tick)
        window.finishResizeMeasurement=()=>{cancelAnimationFrame(frame);observed.disconnect();return {samples,styleChanges:changes.count}}
      })
      const before = (await cdp.sendCommand('Performance.getMetrics')).metrics
      const started = performance.now()
      const count = 120, interval = 7, moves = []
      const target = run%2 ? bounds.min+25 : bounds.max-25
      for(let i=0;i<count;i++) {
        const untilTime = started + i*interval
        if (untilTime > performance.now()) await wait(untilTime-performance.now())
        const next = i===count-1 ? target : bounds.min + (bounds.max-bounds.min)*(0.5+0.46*Math.sin(i*Math.PI/12))
        moves.push(sendMouse('mouseMoved',bounds.x+(next-bounds.width)*(reverse?-1:1),bounds.y,true))
      }
      await Promise.all(moves)
      const duration = ms(started)
      const sampled = await js(()=>window.finishResizeMeasurement())
      await sendMouse('mouseReleased',bounds.x+(target-bounds.width)*(reverse?-1:1),bounds.y,false)
      await until(separator=>document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="'+separator+'"]').dataset.dragging!=='true',separator)
      await wait(80)
      const actual = await js(separator=>{
        const handle=document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="'+separator+'"]')
        return document.getElementById(handle.getAttribute('aria-controls')).getBoundingClientRect().width
      },separator)
      const finalWidthError = Math.round(Math.abs(actual-target)*10)/10
      if (process.argv.includes('--verify-resize')) assert.ok(finalWidthError<=3,'Final drag width: '+actual+' vs '+target)
      const after = (await cdp.sendCommand('Performance.getMetrics')).metrics
      const diff=name=>Math.round((after.find(m=>m.name===name).value-before.find(m=>m.name===name).value)*1000)/1000
      const sorted=sampled.samples.filter(t=>t>0).sort((a,b)=>a-b)
      measures.push({scenario,duration,finalWidthError,frames:sorted.length,p95FrameMs:Math.round(sorted[Math.floor((sorted.length-1)*.95)]*10)/10,
        maxFrameMs:Math.round(sorted.at(-1)*10)/10,framesOver25ms:sorted.filter(t=>t>25).length,widthWrites:sampled.styleChanges,
        scriptSeconds:diff('ScriptDuration'),layoutSeconds:diff('LayoutDuration'),recalcSeconds:diff('RecalcStyleDuration'),layoutCount:diff('LayoutCount')})
      await wait(300)
    }
      console.log(JSON.stringify({scenario,measures:measures.filter(m=>m.scenario===scenario)}))
    }
    await measureResize('Explorer + empty chat')
    await label('Search')
    await measureResize('Blank Search + empty chat')
    if (process.argv.includes('--verify-resize')) {
      const emptyGeometry=()=>js(()=>{
        const scope=document.querySelector('[data-search-empty]'), group=scope.firstElementChild
        const a=scope.getBoundingClientRect(), b=group.getBoundingClientRect()
        return {width:group.offsetWidth,height:group.offsetHeight,paintedWidth:b.width,scale:parseFloat(getComputedStyle(group).scale),centerError:Math.abs((a.left+a.right-b.left-b.right)/2)}
      })
      const moveTo = async key => {
        await js(key=>document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="Resize sidebar"]').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})),key)
        await wait(100)
      }
      await moveTo('Home');const narrow=await emptyGeometry()
      await until(()=>!!document.querySelector('[aria-label="More search options"]'))
      assert.ok(await js(()=>!!document.querySelector('[aria-label="Match case"]')&&!document.querySelector('[aria-label="Use regular expression"]')))
      await label('More search options')
      await until(()=>!!document.querySelector('[aria-label="Use regular expression"]')?.getClientRects().length)
      assert.ok(await js(()=>document.querySelectorAll('[aria-label="Match case"]').length===1))
      await label('Use regular expression')
      assert.ok(await js(()=>{const button=document.querySelector('[aria-label="Use regular expression"]');return button.textContent.trim()==='Use regular expression'&&button.getAttribute('aria-pressed')==='true'&&!button.querySelector('svg')}),'Overflow uses text-only active toggle, without check/on copy')
      await label('More search options')
      await label('Show replace')
      await until(()=>!!document.querySelector('[aria-label="Preserve case"]')?.getClientRects().length)
      assert.ok(await js(()=>!document.querySelector('[aria-label="More replacement options"]')))
      await label('Preserve case')
      await moveTo('End');const wide=await emptyGeometry()
      await until(()=>document.querySelector('[aria-label="Use regular expression"]')?.getAttribute('aria-pressed')==='true'&&document.querySelector('[aria-label="Preserve case"]')?.getAttribute('aria-pressed')==='true')
      await label('Use regular expression');await label('Preserve case');await label('Hide replace')
      assert.equal(narrow.width,wide.width,'Empty Search has fixed intrinsic width')
      assert.equal(narrow.height,wide.height,'Empty Search text does not reflow')
      assert.ok(narrow.scale<wide.scale && Math.abs(wide.scale-1)<.01 && narrow.centerError<1 && wide.centerError<1,JSON.stringify({narrow,wide}))
      console.log(JSON.stringify({emptySearch:{narrow,wide}}))
      if (process.argv.includes('--resize-ui-only')) {
        console.log('PASS: fixed empty-state scaling and progressive text-only Search overflow')
        return
      }
    }
    await js(()=>{
      const input=document.querySelector('[aria-label="Search project files"]')
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,'ordinary')
      input.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await until(()=>document.querySelector('[aria-label="Workspace search"] [role=status]')?.textContent.includes('500 matches'))
    await measureResize('500 Search matches + empty chat')
    await label('Explorer')
    await wait(500)
    await label('Chat history')
    await until(()=>!!document.querySelector('[data-command-id="thread-perf-chat-thread"]'))
    await click('[data-command-id="thread-perf-chat-thread"]')
    await until(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Analysis 21'))
    await wait(1200)
    if (!await js(selector=>[...document.querySelectorAll(selector)].some(el=>el.textContent.trim()==='sample0000.txt'&&el.getClientRects().length),explored)) await click(explored,'many')
    await entry('sample0000.txt')
    await measureResize('Explorer + 44 chat messages')
    await label('Source Control')
    await until(()=>!!document.querySelector('[data-source-commit]')&&document.body.textContent.includes('change139.txt'))
    await measureResize('Source Control + 44 chat messages')
    await measureResize('Resize AI chat + populated Source Control','Resize AI chat',true)
    if (process.argv.includes('--verify-resize')) {
      await label('Projects')
      await click('[data-command-id="'+emptyProjectId+'"]')
      await until(()=>!!document.querySelector('[data-source-empty]'))
      const sourceGeometry=()=>js(()=>{
        const scope=document.querySelector('[data-source-empty]'), group=scope.firstElementChild
        const a=scope.getBoundingClientRect(),b=group.getBoundingClientRect()
        return {height:group.offsetHeight,scale:parseFloat(getComputedStyle(group).scale),centerError:Math.abs((a.left+a.right-b.left-b.right)/2)}
      })
      await js(()=>document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="Resize sidebar"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true})))
      await wait(100);const narrow=await sourceGeometry()
      await js(()=>document.querySelector('nav[aria-label="Workspace activity"]').parentElement.querySelector('[aria-label="Resize sidebar"]').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true})))
      await wait(100);const wide=await sourceGeometry()
      assert.ok(narrow.height===wide.height&&narrow.scale<wide.scale&&wide.scale===1&&narrow.centerError<1&&wide.centerError<1,JSON.stringify({narrow,wide}))
      assert.ok(await js(()=>!document.querySelector('[aria-label="Source Control"] [aria-label="Working changes"]')))
      await label('Explorer')
      await until(()=>!!document.querySelector('[data-empty-project=true] [data-explorer-entry=""]'))
      const geometry=await js(()=>{
        const row=document.querySelector('[data-empty-project=true] [data-explorer-entry=""]'),list=row.closest('[data-empty]')
        const a=row.getBoundingClientRect(),b=list.getBoundingClientRect()
        return {x:a.right-12,y:a.top+a.height/2,blankY:a.bottom+50,rowWidth:a.width,listWidth:b.width,background:getComputedStyle(list).backgroundColor}
      })
      assert.ok(Math.abs(geometry.rowWidth-geometry.listWidth)<1,JSON.stringify(geometry))
      await sendMouse('mouseMoved',geometry.x,geometry.y,false); await wait(180)
      assert.ok(await js(()=>{const row=document.querySelector('[data-empty-project=true] [data-explorer-entry=""]');return row.matches(':hover')&&getComputedStyle(row).backgroundColor!=='rgba(0, 0, 0, 0)'}),'Empty-project row has full-width hover')
      await sendMouse('mouseMoved',geometry.x,geometry.blankY,false); await wait(180)
      assert.equal(await js(()=>getComputedStyle(document.querySelector('[data-empty-project=true] [data-empty]')).backgroundColor),geometry.background,'Hover does not fill blank Explorer space')
      console.log('PASS: Source Control empty-state scaling; empty Explorer row-only full-width hover')
    }
    console.log(JSON.stringify({fixture:'2100-file Explorer + TypeScript + 500 search matches + 140 Git changes + 44 chat messages',measures}))
    return
  }
  if (searchBenchmark) {
    await label('Search')
    const measurements = []
    for (let i = 0; i < 3; i++) {
      for (const [term, regex, expected] of [
        ['tidecode_probe_single_hit', false, 1], ['tidecode_probe_single_(hit)', true, 1],
        ['absent_xyz', false, 0], ['ordinary', false, 500],
      ]) {
        await js(({ regex }) => {
          const panel = document.querySelector('[aria-label="Workspace search"]')
          const toggle = panel.querySelector('[aria-label="Use regular expression"]')
          if ((toggle.getAttribute('aria-pressed') === 'true') !== regex) toggle.click()
          const input = panel.querySelector('[aria-label="Search project files"]')
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, '')
          input.dispatchEvent(new Event('input', { bubbles: true }))
        }, { regex })
        await until(() => document.querySelector('[aria-label="Workspace search"] [data-search-empty] h3')?.textContent === 'Search project files')
        const before = memory()
        let peak = before.appMiB
        const sampler = setInterval(() => { peak = Math.max(peak, memory().appMiB) }, 75)
        const started = performance.now()
        try {
          await js(term => {
            const input = document.querySelector('[aria-label="Search project files"]')
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, term)
            input.dispatchEvent(new Event('input', { bubbles: true }))
          }, term)
          await until(expected => {
            const panel = document.querySelector('[aria-label="Workspace search"]')
            if (expected === 0) return panel.querySelector('[data-search-empty] h3')?.textContent === 'No matches found.'
            const status = panel.querySelector('[role="status"]')?.textContent ?? ''
            return !panel.querySelector('[aria-busy="true"]') && (expected === 500 ? panel.querySelectorAll('mark').length > 0 && panel.querySelectorAll('mark').length < 80 && !!panel.querySelector('[data-virtualized]') : panel.querySelectorAll('mark').length === expected) && status.includes(String(expected) + (expected === 1 ? ' match' : ' matches'))
          }, expected)
          measurements.push({ term, regex, expected, ms: ms(started), peakAppMiB: peak, beforeAppMiB: before.appMiB })
        } finally { clearInterval(sampler) }
      }
    }
    console.log(JSON.stringify({ fixture: '2100 files plus 14 TypeScript files', measurements, after: memory() }))
    return
  }
  if (verify) {
    await waitForGrammar('typescript')
    await waitForGrammar('dockerfile')
    assert.ok(!loadedGrammar('python') && !loadedGrammar('rust') && !loadedGrammar('yaml'),
      'Do not warm languages absent from the discovered listings')
    assert.deepEqual(reads.documents, [], 'Do not open documents in order to warm syntax')
    assert.ok(!reads.directories.includes('collapsed'), 'Do not scan collapsed folders in order to warm syntax')
  }
  if (retention) await js(() => { const now=Date.now.bind(Date), later=window.setTimeout.bind(window); let offset=0; Date.now=()=>now()+offset; window.advanceRetentionClock=()=>{offset+=300100}; window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args) })
  if(languageMemory)await js(()=>{
    const NativeWorker=window.Worker
    window.workerLifetimes=[]
    window.Worker=class extends NativeWorker{
      constructor(url,options){super(url,options);this.record={url:String(url),terminated:false};window.workerLifetimes.push(this.record)}
      terminate(){this.record.terminated=true;return super.terminate()}
    }
  })
  const firstTsMs = await openColored('alpha.ts', 'alphaProbe0')
  await wait(650)
  const oneTab = memory()
  const firstModel = retention ? await js(() => document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri) : undefined
  const secondTsMs = await openColored('beta.ts', 'betaProbe0')
  const cachedTabsMs = []
  for (let i = 0; i < 8; i++) {
    const name = i % 2 ? 'beta' : 'alpha'
    const started = performance.now()
    await click('[aria-label="Open files"] button[data-tab-id="' + name + '.ts"]')
    await until(marker => [...document.querySelectorAll('main .monaco-editor .view-line')]
      .some(el => el.getClientRects().length && el.textContent.includes(marker)), name + 'Probe0')
    cachedTabsMs.push(ms(started))
  }
  await wait(650)
  console.log(JSON.stringify({ startupMs, projectMs, firstTsMs, secondTsMs, cachedTabsMs, chat, idleProject, oneTab, twoTabs: memory() }))
  if(languageMemory){
    for(const [file,marker] of [['style.css','color'],['data.json','memory'],['page.html','fixture']])await openColored(file,marker)
    await wait(1200)
    const active=await js(()=>window.workerLifetimes)
    for(const language of ['ts','css','json','html'])assert.ok(active.some(item=>item.url.includes(language+'.worker')&&!item.terminated),language+' worker exists')
    for(const file of ['alpha.ts','beta.ts','style.css','data.json','page.html'])await label('Close '+file)
    await wait(6500)
    const closed=await js(()=>window.workerLifetimes)
    for(const language of ['ts','css','json','html'])assert.ok(closed.filter(item=>item.url.includes(language+'.worker')).every(item=>item.terminated),language+' worker released')
    await openColored('data.json','memory')
    await until(()=>window.workerLifetimes.some(item=>item.url.includes('json.worker')&&!item.terminated))
    console.log(JSON.stringify({active,closed,reopened:await js(()=>window.workerLifetimes),memory:memory()}))
    return
  }
  if (verify) {
    const before = reads.documents.length
    const grammarBefore = loadedGrammar('python')
    assert.equal(grammarBefore, false)
    fs.writeFileSync(path.join(folder, 'newly-created.py'), 'def created_probe(x):\n    return x + 1\n')
    await entry('newly-created.py')
    await waitForGrammar('python')
    assert.equal(reads.documents.length, before, 'A new language should warm before the new file is opened')
    await openColored('newly-created.py', 'created_probe')
    assert.ok(!loadedGrammar('rust'), 'Collapsed folder remains cold after an outside create')
    console.log('PASS: Explorer warmed TypeScript, Dockerfile and later Python before opening those files')
  }
  if (retention) {
    if (verify) await label('Close newly-created.py')
    for (let group=0;group<3;group++) {
      await entry('retention-'+group)
      await click(explored,'retention-'+group)
      for(let i=0;i<10;i++) { await entry(`warm-${group}-${i}.ts`); await openColored(`warm-${group}-${i}.ts`,`warm${group}_${i}_0`) }
      await click(explored,'retention-'+group)
    }
    // Diagnostic GC only in this disposable benchmark: report live JS heap
    // alongside private RSS, which allocators need not immediately return.
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    const sampleRetainedMemory=async()=>{
      await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage')
      const heap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage')
      return {...memory(), liveHeapMiB:Math.round(heap.usedSize/1048576)}
    }
    const beforeExpiration = await sampleRetainedMemory()
    await click('[aria-label="Open files"] button[data-tab-id="alpha.ts"]')
    await until(()=>document.querySelector('main .monaco-editor .view-lines')?.textContent.includes('alphaProbe0'))
    assert.equal(await js(()=>document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri),firstModel,'First of 32 visited files stays warm before the deadline')
    await click('[aria-label="Open files"] button[data-tab-id="beta.ts"]')
    const betaModel=await until(()=>{const view=document.querySelector('main .monaco-editor'); return view?.textContent.includes('betaProbe0') && view.dataset.uri})
    await js(()=>window.advanceRetentionClock())
    await wait(1200)
    const afterExpiration=await sampleRetainedMemory()
    assert.equal(await js(()=>document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri),betaModel,'Active editor never expires')
    assert.equal(await js(()=>document.querySelectorAll('[aria-label="Open files"] button[data-tab-id]').length),32,'All tab labels survive expiration')
    await click('[aria-label="Open files"] button[data-tab-id="alpha.ts"]')
    await until(()=>document.querySelector('main .monaco-editor .view-lines')?.textContent.includes('alphaProbe0'))
    assert.notEqual(await js(()=>document.querySelector('main .monaco-editor[data-uri]')?.dataset.uri),firstModel,'Expired editor model is recreated')
    console.log(JSON.stringify({visitedTabs:32,beforeExpiration,afterExpiration,afterReopen:memory()}))
    console.log('PASS: 32 visited tabs retain beyond prior count; idle model expires, active editor/tab labels survive')
  }
  if (stress) {
    for (let i = 0; i < 12; i++) await openColored('stress' + i + '.ts', 'stress' + i + 'Probe0')
    await wait(1000)
    const fourteenTabs = memory()
    for (const name of ['alpha.ts', 'beta.ts', ...Array.from({ length: 12 }, (_, i) => 'stress' + i + '.ts')]) {
      await label('Close ' + name)
    }
    await wait(2000)
    const afterClose = memory()
    if(memoryExtended){await wait(6000);console.log(JSON.stringify({closedEightSeconds:memory(),processes:app.getAppMetrics().map(row=>({type:row.type,privateMiB:Math.round((row.memory.privateBytes??row.memory.workingSetSize)/1024)}))}))}
    const projectId = await js(() => window.tidecodeProjects.listProjects().then(result => result.value[0].id))
    const searches = []
    for (const regex of [false, true, false, true]) {
      const started = performance.now()
      const result = await js((id, regex) => window.tidecodeProjects.searchProject(id, crypto.randomUUID(),
        'tidecode_probe_single_hit', { regex, matchCase: true, wholeWord: false }), projectId, regex)
      assert.ok(result.ok, result.message)
      assert.equal(result.value.matches.length, 1)
      searches.push({ regex, ms: ms(started) })
    }
    console.log(JSON.stringify({ fourteenTabs, afterClose, searches }))
  }
}

run().then(() => app.exit(0), error => { console.error(error); app.exit(1) })
