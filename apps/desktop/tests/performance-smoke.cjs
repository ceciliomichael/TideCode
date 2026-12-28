const { app, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

delete process.env.VITE_DEV_SERVER_URL
const verify = process.argv.includes('--verify-warmup')
const stress = process.argv.includes('--stress')
const searchBenchmark = process.argv.includes('--search-benchmark')
const resizeBenchmark = process.argv.includes('--resize-benchmark')
const retention = process.argv.includes('--retention')
const memoryExtended = process.argv.includes('--memory-extended')
const memoryConnected = process.argv.includes('--memory-connected')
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
if(resizeBenchmark) {
  const profileDir=path.join(home,'.tidecode','v2')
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

const memoryThreads=(chatMemory||readonlyMemory)?Array.from({length:5},(_,i)=>({id:'memory-chat-'+i,title:'Memory chat '+i,projectId:'chats',providerProfileId:'fixture-provider',updatedAt:Date.now()-i,pinned:false,archived:false})):[]
const historyReads=new Map()
function memoryMessages(thread){
  return Array.from({length:20},(_,i)=>{
    const id=thread.id+'-'+i
    const code=readonlyMemory?typescript('readonlyFixture'):'const '+id.replaceAll('-','_')+' = "'+('quite long example '.repeat(8))+'";'
    const text='Example '+id+'\n\n~~~ts\n'+code+'\n~~~'
    return [{role:'user',text:'Show example '+id,turnId:id},{role:'assistant',text,turnId:id,live:{id,status:'completed',reasoning:('Reasoning '+id+' ').repeat(3000),model:'fixture',startedAt:1700000000000,reasoningStartedAt:1700000000100,finishedAt:1700000001000}}]
  }).flat()
}
const register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, callback) => register(channel, (event, ...args) => {
  if (memoryConnected && channel === 'tidecode:ai:state') return {ok:true,value:{activeId:'memory-profile',profiles:[{id:'memory-profile',label:'Fixture',connected:true,planEnabled:false}],models:[{id:'gpt-6.1-sol',name:'GPT-6.1 Sol',profileId:'memory-profile',enabled:true,efforts:['medium'],contextWindowTokens:272000}]}}
  if ((chatMemory||readonlyMemory) && channel === 'tidecode:chat:list') return {ok:true,value:memoryThreads}
  if ((chatMemory||readonlyMemory) && channel === 'tidecode:chat:read') {const thread=memoryThreads.find(item=>item.id===args[0]);if(thread){historyReads.set(thread.id,(historyReads.get(thread.id)||0)+1);return {ok:true,value:memoryMessages(thread)}}}
  if (resizeChat && channel === 'tidecode:chat:list') return {ok:true,value:[resizeChat]}
  if (resizeChat && channel === 'tidecode:chat:read' && args[0]===resizeChat.id) return {ok:true,value:resizeMessages}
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
  const opened = new Promise(resolve => app.once('browser-window-created', (_, win) => {
    win.hide()
    win.setSize(1280, 800)
    win.webContents.setBackgroundThrottling(false)
    const loaded = new Promise((done, reject) => {
      win.webContents.once('did-finish-load', done)
      win.webContents.once('did-fail-load', (_, code, reason) => reject(Error(code + ': ' + reason)))
    })
    resolve({ win, loaded })
  }))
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
  if (verify) {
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
