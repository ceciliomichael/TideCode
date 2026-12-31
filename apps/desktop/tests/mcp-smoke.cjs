const {app,BrowserWindow,ipcMain}=require('electron')
const assert=require('node:assert/strict')
const {mkdtempSync,mkdirSync,readFileSync,writeFileSync,realpathSync,rmSync}=require('node:fs')
const path=require('node:path')
const {tmpdir}=require('node:os')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')
const root=mkdtempSync(path.join(tmpdir(),'tidecode-mcp-smoke-'))
const home=path.join(root,'home'),profile=path.join(root,'profile')
mkdirSync(home);mkdirSync(profile)
app.setPath('home',home);app.setPath('userData',profile);app.setName('TideCode MCP Fixture')
app.on('browser-window-created',(_,win)=>win.setOpacity(0))
delete process.env.VITE_DEV_SERVER_URL
app.once('quit',()=>{
  try{
    const target=realpathSync(root),parent=realpathSync(tmpdir())
    if(path.dirname(target)===parent&&path.basename(target).startsWith('tidecode-mcp-smoke-'))rmSync(target,{recursive:true,force:true})
  }catch{/* Windows may still be releasing the test profile. */}
})
async function until(fn,label){
  for(let i=0;i<250;i++){const result=await fn();if(result)return result;await wait(80)}
  throw Error('Timed out: '+label)
}
const held = new Map()
for (const channel of ['tidecode:ai:refresh-models','tidecode:skills:state','tidecode:mcp:state']) {
  let release
  const promise = new Promise(resolve=>{release=resolve})
  held.set(channel,{promise,release,used:false})
}
const register=ipcMain.handle.bind(ipcMain)
let firstAiState=true
ipcMain.handle=(channel,handler)=>register(channel,async(...args)=>{
  if(channel==='tidecode:ai:state'&&firstAiState){
    firstAiState=false
    return {ok:true,value:{profiles:[{id:'fixture',label:'Fixture',connected:true,planEnabled:true}],activeId:'fixture',models:[]}}
  }
  const gate=held.get(channel)
  if(gate&&!gate.used){
    gate.used=true
    await gate.promise
    if(channel==='tidecode:ai:refresh-models')return {ok:true,value:{profiles:[],models:[]}}
  }
  return handler(...args)
})
app.whenReady().then(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
  const win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html')),'desktop window')
  const js=source=>win.webContents.executeJavaScript(source,true)
  const byText=(text,selector='button')=>js(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>el.textContent.trim()===${JSON.stringify(text)})?.click()`)
  const fill=(selector,value)=>js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set;setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`)
  await until(()=>js("!!document.querySelector('button[aria-label=Settings]')"),'settings button')
  win.setSize(1280,800);win.webContents.setZoomFactor(1)
  await until(()=>js("Array.from(document.querySelectorAll('[data-editor-layout=false] main')).some(el=>getComputedStyle(el).getPropertyValue('--chat-width').trim()==='640px'&&el.querySelector('footer')?.getBoundingClientRect().width===640)"),'Chat View 640px composer')
  await js("document.querySelector('button[aria-label=Settings]').click()")
  await until(()=>js('!!document.querySelector(\'[aria-label="Settings navigation"]\')'),'settings navigation')
  async function quietPending(label) {
    const selector = JSON.stringify('[aria-label="'+label+'"]')
    await until(()=>js('document.querySelector('+selector+')?.getAttribute("aria-busy")==="true"'), 'quiet '+label+' pending')
    assert.ok(!await js('document.querySelector('+selector+')?.innerText.trim()'),'No loading or premature empty content in '+label)
  }
  const emptyGeometry=label=>js(`(()=>{const card=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]'),header=card?.querySelector('h3'),body=card?.querySelector('p');if(!card||!header||!body)return null;const b=card.getBoundingClientRect(),h=header.getBoundingClientRect(),d=body.getBoundingClientRect();return {height:b.height,center:(h.top+d.bottom)/2-(b.top+b.height/2),bottom:b.bottom}})()`)
  await js("[...document.querySelectorAll('[aria-label=\"Settings navigation\"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Skills')).click()")
  await quietPending('Skill catalog')
  held.get('tidecode:skills:state').release()
  await until(()=>js('document.body.innerText.includes("No skills yet")'),'Skills empty state baseline')
  const skillsEmpty=await emptyGeometry('Skill catalog')
  await js("[...document.querySelectorAll('[aria-label=\"Settings navigation\"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Models')).click()")
  await quietPending('Model catalog')
  held.get('tidecode:ai:refresh-models').release()
  await until(()=>js('document.body.innerText.includes("No connected providers")'),'confirmed empty model catalog')
  const modelsEmpty=await emptyGeometry('Model catalog')
  assert.ok(Math.abs(modelsEmpty.center)<2&&Math.abs(modelsEmpty.bottom-skillsEmpty.bottom)<2&&Math.abs(modelsEmpty.height-skillsEmpty.height)<2,JSON.stringify({skillsEmpty,modelsEmpty}))
  await js("[...document.querySelectorAll('[aria-label=\"Settings navigation\"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('MCP')).click()")
  await quietPending('MCP catalog')
  held.get('tidecode:mcp:state').release()
  await until(()=>js('document.body.innerText.includes("No MCP servers")'),'MCP empty state')
  const mcpEmpty=await emptyGeometry('MCP catalog')
  assert.ok(Math.abs(mcpEmpty.center)<2&&Math.abs(mcpEmpty.bottom-skillsEmpty.bottom)<2&&Math.abs(mcpEmpty.height-skillsEmpty.height)<2,JSON.stringify({skillsEmpty,mcpEmpty}))
  assert.ok(!await js("Array.from(document.querySelectorAll('main h2')).some(el=>el.textContent==='MCP servers')"),'No redundant page title')
  const method=async label=>{
    await js("document.querySelector('button[aria-label=\"Setup method\"]').click()")
    await until(()=>js("!!document.querySelector('[role=listbox] [role=option]')"),'method menu')
    await byText(label,'[role=option]')
  }
  await byText('Add server')
  await until(()=>js('!!document.querySelector("dialog[open]")'),'add dialog')
  assert.ok(await js("!!document.querySelector('[aria-label=\"Server URL\"]')&&!document.querySelector('[aria-label=\"Startup command\"]')"))
  await fill('[aria-label="Server URL"]','https://example.com/mcp')
  await fill('[aria-label="Access token"]','fixture-secret')
  await byText('Add server','dialog[open] button')
  await until(()=>js('!document.querySelector("dialog[open]")&&document.body.innerText.includes("example.com")'),'URL setup with automatic name')
  const remote=(await js('window.tidecodeMcp.state()')).value.servers[0]
  assert.equal(remote.name,'example.com')
  const remoteConfig=await js(`window.tidecodeMcp.edit(${JSON.stringify(remote.id)})`)
  assert.equal(remoteConfig.value.headers.Authorization,'Bearer fixture-secret')
  await js(`window.tidecodeMcp.remove(${JSON.stringify(remote.id)})`)
  await until(()=>js('document.body.innerText.includes("No MCP servers")'),'remote fixture removed without connecting')
  await byText('Add server')
  await until(()=>js('!!document.querySelector("dialog[open]")'),'local add dialog')
  await method('Run a local server')
  await until(()=>js("!!document.querySelector('[aria-label=\"Startup command\"]')"),'local command')
  await fill('[aria-label="Server name"]','Native fixture')
  await fill('[aria-label="Startup command"]','"'+(process.env.TIDECODE_MCP_TEST_NODE??'node')+'" "'+path.join(__dirname,'fixtures','mcp-server.mjs')+'" --stdio')
  await until(()=>js('[...document.querySelectorAll("dialog[open] button")].some(b=>b.textContent==="Add server"&&!b.disabled)'),'valid form')
  await byText('Add server','dialog[open] button')
  await until(()=>js('!document.querySelector("dialog[open]")&&document.body.innerText.includes("Native fixture")'),'server saved')
  const saved=await js('window.tidecodeMcp.state()')
  assert.equal(saved.value.servers[0].status,'disconnected')
  const id=saved.value.servers[0].id
  await byText('Connect','[data-mcp-server] button')
  await until(()=>js('document.querySelector("[data-mcp-server]")?.innerText.includes("13/13 tools enabled")'),'real MCP connection')
  await byText('Show tools (13)','[data-mcp-server] button')
  await until(()=>js('!!document.querySelector("[aria-label=lookup_weather][aria-pressed=true]")'),'tool chip')
  await js('document.querySelector("[aria-label=lookup_weather]").click()')
  await until(()=>js('!!document.querySelector("[aria-label=lookup_weather][aria-pressed=false]")'),'tool disabled')
  assert.equal((await js('window.tidecodeMcp.state()')).value.servers[0].tools.find(tool=>tool.name==='lookup_weather').enabled,false)
  const encoded=readFileSync(path.join(home,'.tidecode','ai','mcp.enc'))
  assert.ok(!encoded.includes(Buffer.from('Native fixture')),'saved connection is encrypted')
  const chipColors=await js(`(()=>{const active=document.querySelector('[aria-label="Available MCP tools"] button[aria-pressed=true]'),inactive=document.querySelector('[aria-label="Available MCP tools"] button[aria-pressed=false]'),card=document.querySelector('[data-mcp-server]'),button=card.querySelector('button[aria-expanded=true]');return {active:getComputedStyle(active).backgroundColor,inactive:getComputedStyle(inactive).backgroundColor,disclosure:button.getBoundingClientRect().width,card:card.getBoundingClientRect().width}})()`)
  assert.notEqual(chipColors.active,chipColors.inactive,'Enabled tool retains filled theme color')
  assert.ok(chipColors.disclosure<chipColors.card/2,'Tool disclosure fits content instead of filling card')
  await fill('[aria-label="Search MCP tools"]','weather')
  await until(()=>js("document.querySelectorAll('[aria-label=\"Available MCP tools\"] button').length===1"),'search filters tools')
  await fill('[aria-label="Search MCP tools"]','')
  await until(()=>js("document.querySelectorAll('[aria-label=\"Available MCP tools\"] button').length===13"),'all tools returned')
  const sizes=await js(`(()=>{const card=document.querySelector('[data-mcp-server]'),button=[...card.querySelectorAll('button')].find(b=>b.textContent==='Disconnect'),icon=card.querySelector('[aria-label="Refresh tools"]');return {button:button.getBoundingClientRect().height,icon:icon.getBoundingClientRect().height,iconWidth:icon.getBoundingClientRect().width}})()`)
  assert.equal(sizes.button,sizes.icon,'Text and icon controls match height')
  assert.equal(sizes.icon,sizes.iconWidth,'Icon control remains square')
  await until(()=>js("!document.querySelector('[aria-label=\"Refresh tools\"]').disabled"),'refresh control enabled')
  win.webContents.debugger.attach('1.3')
  try{
    await win.webContents.debugger.sendCommand('DOM.enable')
    await win.webContents.debugger.sendCommand('CSS.enable')
    const {root:documentRoot}=await win.webContents.debugger.sendCommand('DOM.getDocument')
    const {nodeId}=await win.webContents.debugger.sendCommand('DOM.querySelector',{nodeId:documentRoot.nodeId,selector:'[aria-label="Refresh tools"]'})
    const capture=()=>js(`(()=>{const el=document.querySelector('[aria-label="Refresh tools"]'),b=el.getBoundingClientRect();return {bg:getComputedStyle(el).backgroundColor,width:b.width,height:b.height,disabled:el.disabled,hover:el.matches(':hover'),token:getComputedStyle(el).getPropertyValue('--ss-hover'),pseudo:getComputedStyle(el,'::before').backgroundColor,compact:!!el.closest('[data-compact-hover]')}})()`)
    const before=await capture()
    await win.webContents.debugger.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['hover']})
    await wait(200)
    const hovered=await capture()
    // Forced :hover in a hidden Electron window may not paint a transitioned
    // color. Check the actual matched rule and stable target geometry instead.
    const rules=await win.webContents.debugger.sendCommand('CSS.getMatchedStylesForNode',{nodeId})
    const hoverRules=rules.matchedCSSRules.filter(item=>item.rule.selectorList.text.includes(':hover'))
    assert.ok(hoverRules.some(item=>item.rule.style.cssProperties.some(prop=>prop.name==='background'||prop.name==='--button-background')),'Hover background rule is present')

    assert.equal(hovered.width,before.width);assert.equal(hovered.height,before.height)
    await win.webContents.debugger.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]})
  } finally{win.webContents.debugger.detach()}
  await wait(150)
  try{writeFileSync(path.join(root,'mcp-native-large.png'),(await win.webContents.capturePage()).toPNG())}catch{/* Headless Windows compositor may not support capture. */}
  win.setSize(680,700);win.webContents.setZoomFactor(1.25);await wait(250)
  const geometry=await js(`(()=>{const card=document.querySelector('[data-mcp-server]'),r=card.getBoundingClientRect();return {card:r.width,overflow:[...card.querySelectorAll('button')].some(b=>{const x=b.getBoundingClientRect();return x.width>0&&(x.right>r.right+1||x.left<r.left-1)})}})()`)
  assert.equal(geometry.overflow,false,JSON.stringify(geometry))
  try{writeFileSync(path.join(root,'mcp-native-narrow.png'),(await win.webContents.capturePage()).toPNG())}catch{/* Geometry is measured from the native renderer. */}
  await byText('Disconnect','[data-mcp-server] button')
  await until(()=>js('document.querySelector("[data-mcp-server]")?.innerText.includes("Disconnected")'),'disconnect')
  await byText('Add server')
  await until(()=>js('!!document.querySelector("dialog[open]")'),'import add dialog')
  await method('Paste configuration (JSON)')
  await until(()=>js('!!document.querySelector("dialog[open] textarea")'),'import dialog')
  const dialogFits=await js("(()=>{const d=document.querySelector('dialog[open]').getBoundingClientRect();return d.left>=0&&d.right<=innerWidth+1&&d.top>=0&&d.bottom<=innerHeight+1})()")
  assert.equal(dialogFits,true,'Import form remains within narrow viewport')
  await fill('dialog[open] textarea',JSON.stringify({mcpServers:{Imported:{command:(process.env.TIDECODE_MCP_TEST_NODE??'node'),args:[path.join(__dirname,'fixtures','mcp-server.mjs'),'--stdio']}}}))
  await byText('Import servers','dialog[open] button')
  await until(()=>js('!document.querySelector("dialog[open]")&&document.body.innerText.includes("Imported")'),'import')
  const snapshot=await js('window.tidecodeMcp.state()')
  assert.equal(snapshot.value.servers.length,2)
  await fill('[aria-label="Search servers"]','imported')
  await until(()=>js('document.querySelectorAll("[data-mcp-server]").length===1&&document.querySelector("[data-mcp-server]").innerText.includes("Imported")'),'server name search')
  await fill('[aria-label="Search servers"]','no-server-matches')
  await until(()=>js('document.body.innerText.includes("No matching servers")'),'server search empty state')
  assert.ok(Math.abs((await emptyGeometry('MCP catalog')).center)<2,'Filtered empty state centered')
  await fill('[aria-label="Search servers"]','')
  await until(()=>js('document.querySelectorAll("[data-mcp-server]").length===2'),'server search reset')

  assert.ok(snapshot.value.servers.every(server=>server.status==='disconnected'))
  await js(`window.tidecodeMcp.remove(${JSON.stringify(id)})`)
  await until(()=>js('document.querySelectorAll("[data-mcp-server]").length===1'),'remove updates UI')
  console.log('PASS: MCP Settings add, connect, real discovery, persistent toggle, filtering, narrow scaling, disconnect, JSON import and remove')
  app.quit()
}).catch(error=>{console.error(error);app.exit(1)})
setTimeout(()=>{console.error('Native MCP smoke timeout');app.exit(1)},90000).unref()
