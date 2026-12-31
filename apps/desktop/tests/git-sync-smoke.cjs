const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const child = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot = fs.realpathSync(os.tmpdir()), scratch = fs.mkdtempSync(path.join(tempRoot,'tidecode-sync-ui-'))
const home=path.join(scratch,'home'), profile=path.join(scratch,'profile'), remote=path.join(scratch,'remote.git'), project=path.join(scratch,'Fixture'), other=path.join(scratch,'Other')
fs.mkdirSync(home);fs.mkdirSync(profile)
app.setPath('home',home);app.setPath('userData',profile)
app.on('browser-window-created',(_,win)=>win.setOpacity(0))
process.env.HOME=home;process.env.USERPROFILE=home;process.env.XDG_CONFIG_HOME=home
const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(home,'gitconfig')}
const git=(dir,...args)=>child.execFileSync('git',['-C',dir,...args],{env,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim()
const config=dir=>{git(dir,'config','user.name','TideCode fixture');git(dir,'config','user.email','fixture@example.invalid');git(dir,'config','commit.gpgsign','false')}
const commit=(dir,file,value)=>{fs.writeFileSync(path.join(dir,file),value);git(dir,'add',file);git(dir,'commit','-qm',value)}
const tip=dir=>git(dir,'rev-parse','HEAD'),remoteTip=()=>git(remote,'rev-parse','refs/heads/main')
git(scratch,'init','--bare','-q','-b','main',remote);git(scratch,'clone','-q',remote,project);config(project)
commit(project,'base.txt','base');git(project,'push','-qu','origin','main');git(scratch,'clone','-q',remote,other);config(other)
commit(project,'outgoing.txt','local-commit')
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
let holdFetch=false, releaseFetch
const exec=child.execFile
child.execFile=function(exe,args,opts,callback){return exec.call(this,exe,args,opts,(err,stdout,stderr)=>{
  if(holdFetch&&args.includes('fetch')&&opts.cwd===project) releaseFetch=()=>callback(err,stdout,stderr)
  else callback(err,stdout,stderr)
})}
require('node:module').syncBuiltinESMExports()
async function until(fn,label){const end=performance.now()+20000;while(performance.now()<end){const result=await fn();if(result)return result;await wait(60)}throw Error('Timed out: '+label)}
app.once('quit',()=>{try{const target=fs.realpathSync(scratch);if(path.dirname(target)===tempRoot&&path.basename(target).startsWith('tidecode-sync-ui-'))fs.rmSync(target,{recursive:true,force:true,maxRetries:3})}catch{}})
app.whenReady().then(async()=>{
 await import(pathToFileURL(path.join(__dirname,'../dist-electron/main.cjs')).href)
 const win=await until(()=>BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('index.html')),'desktop window')
 const js=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
 const click=(selector,text)=>until(()=>js((selector,text)=>{const el=[...document.querySelectorAll(selector)].find(x=>x.getClientRects().length&&!x.disabled&&(!text||x.textContent.trim()===text));if(!el)return false;el.click();return true},selector,text),text??selector)
 const label=name=>click('button[aria-label="'+name+'"]')
 const source='section[aria-label="Source Control"]'
 await until(()=>js(()=>!!window.tidecodeProjects),'bridge')
 // Default Chat View opens the same real Source Control panel.
 await label('Add project')
 await until(()=>js(()=>document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Fixture')),'project selected')
 await label('Open side panel')
 const hasSync=()=>js(()=>!!document.querySelector('button[aria-label="Sync Changes"]'))
 const awaitSync=()=>until(hasSync,'Sync Changes visible')
 const refresh=()=>label('Refresh source control')
 const assertDialogActions=async selector=>{
   const geometry=await js(selector=>{
     const modal=document.querySelector(selector),footer=modal.querySelector('footer'),header=modal.querySelector('header')
     return {header: getComputedStyle(header).paddingRight,footer:getComputedStyle(footer).paddingRight,buttons:[...footer.querySelectorAll('button')].map(button=>{
       const s=getComputedStyle(button)
       return {height:s.height,font:s.fontSize,line:s.lineHeight,block:s.paddingTop,inline:s.paddingLeft}
     })}
   },selector)
   assert.equal(geometry.header,geometry.footer,'Receipt footer aligns to header')
   assert.ok(geometry.buttons.length&&geometry.buttons.every(b=>b.height==='30px'&&b.font==='13px'&&b.line==='18px'&&b.block==='4px'&&b.inline==='10px'),JSON.stringify(geometry))
 }
 const expectDialog=async title=>{
   await until(()=>js(title=>document.querySelector('[data-sync-result]')?.textContent.includes(title),title),title)
   for(const zoom of [1,1.25,1.5]){win.webContents.setZoomFactor(zoom);await wait(100);await assertDialogActions('[data-sync-result]')}
   win.webContents.setZoomFactor(1)
 }
 await awaitSync()
 const count=await js(()=>document.querySelector('button[aria-label="Sync Changes"]')?.textContent)
 assert.match(count,/Sync Changes.*1/)
 const height=await js(()=>getComputedStyle(document.querySelector('button[aria-label="Sync Changes"]')).height)
 assert.equal(height,'28px','Compact button CSS height')
 const advanced=()=>js(()=>{const b=[...document.querySelectorAll('section[aria-label="Source Control"] button')].find(el=>el.getClientRects().length&&el.textContent.trim()==='Advanced');return b&&{disabled:b.disabled,height:getComputedStyle(b).height}})
 assert.deepEqual(await advanced(),{disabled:true,height:'28px'},'Advanced stays visible and disabled without staged changes')

 assert.equal(await js(()=>!!document.querySelector('button[aria-label="Commit actions"]')),false)
 await label('Sync Changes');await expectDialog('Sync successful');assert.equal(tip(project),remoteTip());await click('dialog[open] button','Done')
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Commit actions"]')),'Normal commit split restored')
 git(other,'pull','--ff-only','-q');commit(other,'incoming.txt','incoming');git(other,'push','-q');git(project,'fetch','-q')
 await refresh();await awaitSync();await label('Sync Changes');await expectDialog('Sync successful');assert.equal(fs.readFileSync(path.join(project,'incoming.txt'),'utf8'),'incoming');assert.equal(tip(project),remoteTip());await click('dialog[open] button','Done')
 // Clean ahead branch switches from Sync to the existing Commit split as soon
 // as files change, including an explicit local commit preserving the remote.
 commit(project,'more.txt','ahead');await refresh();await awaitSync();fs.writeFileSync(path.join(project,'base.txt'),'dirty');await refresh()
 await until(()=>js(()=>!!document.querySelector('button[aria-label="Commit actions"]')&&!document.querySelector('button[aria-label="Sync Changes"]')),'Dirty tree keeps commit action')
 await label('Discard base.txt')
 await until(()=>js(()=>!!document.querySelector('dialog[open][role="alertdialog"]')),'Discard confirmation')
 await assertDialogActions('dialog[open][role="alertdialog"]')
 await click('dialog[open] button','Cancel')
 assert.equal(fs.readFileSync(path.join(project,'base.txt'),'utf8'),'dirty')
 const commitBounds=await js(()=>{const group=document.querySelector('[data-generating="false"]');const advanced=group.parentElement.querySelector(':scope > button');return {width:group.getBoundingClientRect().width,right:group.getBoundingClientRect().right,advancedLeft:advanced.getBoundingClientRect().left}})
 const stopBounds=()=>js(()=>{const stop=[...document.querySelectorAll('button[aria-label="Stop synchronization"],button[aria-label="Stopping synchronization"]')].find(el=>el.getClientRects().length);const advanced=[...document.querySelectorAll('section[aria-label="Source Control"] button')].find(el=>el.getClientRects().length&&el.textContent.trim()==='Advanced');return stop&&advanced?{width:stop.getBoundingClientRect().width,right:stop.getBoundingClientRect().right,advancedLeft:advanced.getBoundingClientRect().left}:null})
 const assertStopWidth=async()=>{const bounds=await until(stopBounds,'visible Stop geometry');for(const key of Object.keys(commitBounds))assert.ok(Math.abs(bounds[key]-commitBounds[key])<1,'Stop matches Commit geometry: '+JSON.stringify({bounds,commitBounds}))}
 git(project,'restore','base.txt');await refresh();await awaitSync()
 const before=remoteTip();holdFetch=true;await label('Sync Changes')
 await until(()=>!!releaseFetch,'real fetch held');assert.deepEqual(await advanced(),{disabled:true,height:'28px'},'Advanced stays visible while syncing');await assertStopWidth();await label('Stop synchronization');await until(()=>js(()=>!!document.querySelector('button[aria-label="Stopping synchronization"]')),'Stop visible');await assertStopWidth()
 holdFetch=false;releaseFetch();await expectDialog('Sync stopped');assert.equal(remoteTip(),before,'Stop prevents push');await click('dialog[open] button','Done')
 // Now diverge. Both directions appear; backend must refuse rather than merge.
 commit(other,'remote-side.txt','remote-new');git(other,'push','-q');git(project,'fetch','-q');await refresh();await awaitSync()
 await until(()=>js(()=>{const el=document.querySelector('button[aria-label="Sync Changes"]');return !!(el?.querySelector('[aria-label="1 incoming commits"]')&&el?.querySelector('[aria-label="1 outgoing commits"]'))}),'Both directions visible')
 const localBefore=tip(project),remoteBefore=remoteTip();await label('Sync Changes')
 await until(()=>js(source=>document.querySelector(source)?.textContent.includes('have diverged'),source),'Divergence notice')
 assert.equal(tip(project),localBefore);assert.equal(remoteTip(),remoteBefore)
 git(project,'switch','-qc','no-upstream');await refresh();await until(()=>js(()=>!!document.querySelector('button[aria-label="Commit actions"]')&&!document.querySelector('button[aria-label="Sync Changes"]')),'No upstream does not offer Sync')
 // Editor View reuses the real Source Control panel, including refreshing
 // a file model that was already open when the fast-forward changes its bytes.
 git(project,'switch','-qc','follow','--track','origin/main')
 await label('Settings');await click('button','Editor View');await click('button','Back to app')
 await label('Projects')
 await click('dialog[open] [data-command-label]','Fixture')
 await until(()=>js(()=>!document.querySelector('dialog[open]')),'Editor project selected')
 if(!await js(()=>!!document.querySelector('[aria-label="Project files"]')?.getClientRects().length)) await label('Explorer')
 await click('[aria-label="Project files"] button','base.txt')
 await until(()=>js(()=>document.querySelector('main .monaco-editor .view-lines')?.textContent.includes('base')),'Existing file open in Editor')
 commit(other,'base.txt','SYNC_EDITOR_REFRESH_MARKER');git(other,'push','-q');git(project,'fetch','-q')
 await label('Source Control');await refresh();await awaitSync();assert.deepEqual(await advanced(),{disabled:true,height:'28px'},'Editor retains Advanced next to Sync');await label('Sync Changes');await expectDialog('Sync successful');assert.equal(fs.readFileSync(path.join(project,'base.txt'),'utf8'),'SYNC_EDITOR_REFRESH_MARKER');await click('dialog[open] button','Done')
 const monacoAsset=fs.readdirSync(path.join(__dirname,'../dist/assets')).find(name=>/^vs-.*\.js$/.test(name));assert.ok(monacoAsset)
 await until(()=>js(async asset=>{const monaco=await import(new URL('./assets/'+asset,location.href).href);return monaco.editor.getModels().some(model=>model.getValue()==='SYNC_EDITOR_REFRESH_MARKER')},monacoAsset),'Fast-forward refreshes exact existing Monaco model bytes')
 // Compare normal commit, commit+push and sync receipts through the actual UI.
 const stage=async(file,text)=>{
   fs.writeFileSync(path.join(project,file),text)
   git(project,'add',file)
   await refresh()
   await until(()=>js(file=>!!document.querySelector('button[aria-label="Unstage '+file+'"]'),file),'staged '+file)
 }
 const fillMessage=async(selector,value)=>js((selector,value)=>{
   const input=document.querySelector(selector)
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,value)
   input.dispatchEvent(new Event('input',{bubbles:true}))
 },selector,value)
 await stage('receipt.txt','commit fixture')
 await fillMessage('textarea[aria-label="Commit message"]','Receipt fixture commit')
 await click(source+' button','Commit')
 await until(()=>js(()=>document.querySelector('[data-commit-result]')?.textContent.includes('Commit successful')),'Commit result')
 await assertDialogActions('[data-commit-result]')
 await click('dialog[open] button','Done')
 await stage('receipt-push.txt','push fixture')
 await click(source+' button','Advanced')
 await until(()=>js(()=>!!document.querySelector('dialog[open] textarea')),'Advanced dialog')
 await fillMessage('dialog[open] textarea','Receipt fixture push')
 await js(()=>[...document.querySelectorAll('dialog[open] label')].find(el=>el.textContent.trim()==='Commit and push').click())
 await click('dialog[open] button[type="submit"]','Commit and push')
 await until(()=>js(()=>document.querySelector('[data-commit-result]')?.textContent.includes('Commit and push successful')),'Commit and push result')
 await assertDialogActions('[data-commit-result]')
 await click('dialog[open] button','Done')
 console.log('PASS: native Chat and Editor View Sync Changes, compact button and counters, ahead push, behind fast-forward, commit split while dirty, cooperative Stop before push, divergence notice, no-upstream behavior, and refreshed existing file model.')
 app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
