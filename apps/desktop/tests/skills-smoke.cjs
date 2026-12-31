const {app,BrowserWindow,dialog,shell}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const {setTimeout:wait}=require('node:timers/promises')
delete process.env.VITE_DEV_SERVER_URL
const parent=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(parent,'tidecode-skills-smoke-'))
const home=path.join(root,'home'),profile=path.join(root,'profile'),project=path.join(root,'project'),source=path.join(root,'import')
for(const dir of [home,profile,project,source])fs.mkdirSync(dir)
fs.mkdirSync(path.join(source,'references'))
fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: brand-design\ndescription: Design with a branded palette.\n---\nFollow the exact BRAND_INSTRUCTION in references/colors.md.\n')
fs.writeFileSync(path.join(source,'references','colors.md'),'BRAND_PALETTE: midnight blue.\n')
app.setPath('home',home);app.setPath('userData',profile)
process.env.HOME=home;process.env.USERPROFILE=home
let picked=project
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[picked]})
const opened=[]
shell.openPath=async folder=>{opened.push(folder);return ''}
const model='skills-fixture',url='http://127.0.0.1:18451/v1/chat/completions'
const requests=[]
function stream(delta,finish){
  const chunk=(delta,finish_reason)=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}]})+'\n\n'
  return new Response(chunk(delta,null)+chunk({},finish)+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
}
function exec(id,code){return stream({tool_calls:[{index:0,id,type:'function',function:{name:'exec',arguments:JSON.stringify({code})}}]},'tool_calls')}
global.fetch=async(input,init)=>{
  assert.equal(String(input),url)
  const body=JSON.parse(init.body);requests.push(body)
  const json=JSON.stringify(body.messages)
  const count=requests.length
  if(count===1){
    assert.match(json,/skill_list/);assert.doesNotMatch(json,/skill_load/)
    assert.doesNotMatch(json,/BRAND_INSTRUCTION|BRAND_PALETTE/)
    return exec('find-skill','return tools.skill_list(query="brand")')
  }
  if(count===2){
    assert.match(json,/@skills\/codex--brand-design\/SKILL.md/);assert.match(json,/\(\d+ lines\)/);assert.doesNotMatch(json,/GLOBAL_INSTRUCTION|GLOBAL_PALETTE/)
    return exec('read-skill','return tools.read(path="@skills/codex--brand-design/SKILL.md")')
  }
  if(count===3){
    assert.match(json,/GLOBAL_INSTRUCTION/);assert.doesNotMatch(json,/GLOBAL_PALETTE/)
    return exec('read-resource','return tools.read(path="@skills/codex--brand-design/references/colors.md")')
  }
  assert.equal(count,4);assert.match(json,/GLOBAL_PALETTE: midnight blue/)
  return stream({content:'I will use midnight blue.'},'stop')
}
async function until(fn,label){const end=performance.now()+20000;while(performance.now()<end){const result=await fn();if(result)return result;await wait(60)}throw Error('Timed out: '+label)}
app.once('quit',()=>{try{const target=fs.realpathSync(root);if(path.dirname(target)===parent&&path.basename(target).startsWith('tidecode-skills-smoke-'))fs.rmSync(target,{recursive:true,force:true})}catch{}})
app.whenReady().then(async()=>{
 await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'window')
 const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
 const click=(selector,text)=>until(()=>js((selector,text)=>{const node=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length&&!el.disabled&&(!text||el.textContent.trim()===text));if(!node)return false;node.click();return true},selector,text),text??selector)
 const label=name=>click('button[aria-label="'+name+'"]')
 const nav=name=>until(()=>js(name=>{const node=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith(name));if(!node)return false;node.click();return true},name),name)
 const fill=(name,value)=>until(()=>js((name,value)=>{const input=[...document.querySelectorAll('input,textarea')].find(el=>el.getAttribute('aria-label')===name&&el.getClientRects().length);if(!input||input.disabled)return false;Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return true},name,value),name)
 const state=async()=>{const r=await js(()=>window.tidecodeSkills.state());assert.ok(r.ok,JSON.stringify(r));return r.value}
 await label('Settings');await nav('Skills')
 await until(()=>js(()=>document.body.innerText.includes('No skills yet')),'skill empty state')
 const assertCentered=async()=>{
   const geometry=await js(()=>{
     const card=document.querySelector('[aria-label="Skill catalog"]')
     const title=card.querySelector('h3').getBoundingClientRect(),subtitle=card.querySelector('p').getBoundingClientRect(),bounds=card.getBoundingClientRect()
     return {offset:Math.abs((title.top+subtitle.bottom)/2-(bounds.top+bounds.bottom)/2),height:bounds.height}
   })
   assert.ok(geometry.height>100&&geometry.offset<2,'Empty content vertically centered: '+JSON.stringify(geometry))
 }
 await assertCentered()

 await click('button','Add skill');await fill('Skill name','writing');await fill('Skill description','Write clear text.');await fill('Skill instructions','Use short sentences.\n')
 await click('dialog[open] button','Add skill')
 await until(()=>js(()=>!document.querySelector('dialog[open]')&&document.querySelectorAll('[data-skill-row]').length===1),'created skill')
 assert.equal((await state()).skills[0].enabled,true)
 picked=source;await click('button','Import folder')
 await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===2),'imported skill')
 assert.equal((await state()).skills.find(s=>s.name==='brand-design').enabled,false)
 await fill('Search skills','no-match-fixture');await until(()=>js(()=>document.body.innerText.includes('No matching skills')),'empty filter');await assertCentered()
 await fill('Search skills','brand');await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===1&&document.querySelector('[data-skill-row]').textContent.includes('brand-design')),'search filter')
 await label('Edit brand-design');await until(()=>js(()=>document.querySelector('dialog[open]')?.textContent.includes('Edit skill')),'edit skill')
 await fill('Skill description','Brand design and graphics.')
 await click('dialog[open] button','Save changes')
 await until(()=>js(()=>!document.querySelector('dialog[open]')&&document.querySelector('[data-skill-row]')?.textContent.includes('Brand design and graphics.')),'saved metadata')
 await label('Open folder for brand-design');await until(()=>opened.length===1,'native folder opened')
 assert.equal(path.basename(opened[0]),'brand-design');assert.equal(fs.readFileSync(path.join(opened[0],'references','colors.md'),'utf8'),'BRAND_PALETTE: midnight blue.\n')
 await click('[aria-label="Enable brand-design"]')
 await until(async()=> (await state()).skills.find(s=>s.name==='brand-design').enabled,'enabled imported skill')
 await label('Open skills folder');await until(()=>opened.length===2,'native skills root opened');assert.equal(path.basename(opened[1]),'skills')
 await fill('Search skills','');await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===2),'search cleared')
 const layout=await js(()=>{const main=document.querySelector('main[aria-label="Settings content"]'),card=document.querySelector('[aria-label="Skill catalog"]');return {overflow:getComputedStyle(main).overflowY,cardOverflow:getComputedStyle(card).overflowY,cardHeight:card.getBoundingClientRect().height,mainHeight:main.getBoundingClientRect().height}})
 assert.equal(layout.overflow,'hidden');assert.equal(layout.cardOverflow,'auto');assert.ok(layout.cardHeight>100&&layout.cardHeight<layout.mainHeight)

 // Simulate packages installed by other applications after the library opened.
 const globalLocations=[['.codex','skills','brand-design'],['.agents','skills','brand-design'],['.claude','skills','group','brand-design']]
 for(const parts of globalLocations){
   const dir=path.join(home,...parts);fs.mkdirSync(path.join(dir,'references'),{recursive:true})
   fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: brand-design\ndescription: Global design skill.\n---\nFollow GLOBAL_INSTRUCTION in references/colors.md.\n')
   fs.writeFileSync(path.join(dir,'references','colors.md'),'GLOBAL_PALETTE: midnight blue.\n')
 }
 await nav('General');await nav('Skills')
 await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===5),'global sources discovered')
 const globalState=await state();assert.equal(globalState.skills.filter(s=>s.source&&!s.enabled).length,3)
 await fill('Search skills','Codex');await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===1),'source search')
 await label('View brand-design from Codex')
 await until(()=>js(()=>document.querySelector('dialog[open]')?.textContent.includes('View skill')),'read-only view')
 assert.ok(await js(()=>document.querySelector('[aria-label="Skill instructions"]').readOnly&&!Array.from(document.querySelectorAll('dialog[open] button')).some(b=>b.textContent.trim()==='Save changes')))
 await click('dialog[open] button','Close')
 await label('Open folder for brand-design from Codex');await until(()=>opened.length===3,'global native folder')
 assert.equal(opened[2],path.join(home,'.codex','skills','brand-design'))
 await click('[aria-label="Enable brand-design from Codex"]')
 await until(async()=> (await state()).skills.find(s=>s.id==='codex--brand-design').enabled,'enabled global skill')
 assert.equal((await state()).skills.filter(s=>s.source&&s.enabled).length,1)
 await fill('Search skills','');await until(()=>js(()=>document.querySelectorAll('[data-skill-row]').length===5),'all sources')
 // The real backend receives the same skills through a regular custom-provider turn.
 await js(async model=>{
   const result=await window.tidecodeAi.saveCustomProvider({name:'Skills fixture',baseURL:'http://127.0.0.1:18451/v1',apiKey:'',discovery:'manual',models:[model]})
   if(!result.ok)throw Error(result.message)
   const provider=result.value.customProviders.find(p=>p.name==='Skills fixture')
   const enabled=await window.tidecodeAi.setModelEnabled(model,true,provider.id);if(!enabled.ok)throw Error(enabled.message)
   const settings=(await window.tidecodeSettings.read()).value
   settings.chatModelSelection={model:provider.id+':'+model,effort:''}
   settings.contextCompaction={enabled:false,thresholdMode:'percent',thresholdPercent:80,thresholdTokens:12000,retainTokens:5000,model:null}
   { const saved = await window.tidecodeSettings.write(settings); if (!saved.ok) throw Error(saved.message) }
 },model)
 win.webContents.reload();picked=project;await label('Add project')
 await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Start a conversation in project')),'project selected')
 await fill('Message','Use the brand design skill.');await label('Send message')
 await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('I will use midnight blue.')),'agent completed with skill resource')
 assert.equal(requests.length,4)
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Send message"]')),'turn completed')
 const receipts=await js(async()=>{const list=await window.tidecodeChatHistory.list();const data=await window.tidecodeChatHistory.read(list.value[0].id);return data.value.flatMap(m=>m.live?.toolReceipts??[])})
 assert.ok(receipts.some(r=>r.kind==='skill-list'&&r.skills.some(s=>s.name==='codex--brand-design'&&s.totalLines>4)));assert.ok(receipts.some(r=>r.kind==='read'&&r.path==='@skills/codex--brand-design/SKILL.md'));assert.ok(receipts.some(r=>r.kind==='read'&&r.path==='@skills/codex--brand-design/references/colors.md'))
 console.log('PASS: Skills UI, add/edit, whole folder import, search, enable, global sources, read-only view, native folder path, and full custom-provider Code Mode loop.')
 app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
