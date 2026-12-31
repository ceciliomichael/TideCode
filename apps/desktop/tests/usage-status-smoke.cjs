const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-usage-status-'))
const home = path.join(scratch, 'home'), profile = path.join(scratch, 'profile'), project = path.join(scratch, 'Fixture')
for (const folder of [home, profile, project]) fs.mkdirSync(folder)
fs.writeFileSync(path.join(project, 'sample.txt'), 'Sample text\n')
app.setPath('home', home)
app.setPath('userData', profile)
app.setName('TideCode Usage Status Fixture')
app.on('browser-window-created',(_,win)=>win.setOpacity(0))
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
const opened = []
shell.openExternal = async url => { opened.push(url) }
const state = {
  profiles: [{ id: 'fixture-account', label: 'Fixture', connected: true, planEnabled: true }],
  activeId: 'fixture-account',
  models: [
    { id: 'gpt-fixture', name: 'GPT fixture', enabled: true, profileId: 'fixture-account', efforts: ['medium'] },
    { id: 'gpt-fixture', name: 'Custom fixture', enabled: true, profileId: 'fixture-custom', providerKind: 'custom', providerName: 'ChatGPT', efforts: [''] },
    { id: 'deepseek-flash', name: 'DeepSeek fixture', enabled: true, profileId: 'fixture-deepseek', providerKind: 'custom', providerPreset: 'deepseek', providerName: 'DeepSeek', efforts: [''] },
  ],
}
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (name, listener) => handle(name, ['tidecode:ai:state', 'tidecode:ai:refresh-models'].includes(name)
  ? async () => ({ ok: true, value: state }) : listener)

async function until(fn, label) {
  const end = performance.now() + 20000
  while (performance.now() < end) {
    const result = await fn()
    if (result) return result
    await wait(60)
  }
  throw Error('Timed out: ' + label)
}

app.once('quit', () => {
  try {
    const target = fs.realpathSync(scratch)
    if (path.dirname(target) === tempRoot && path.basename(target).startsWith('tidecode-usage-status-')) {
      fs.rmSync(target, { recursive: true, force: true })
    }
  } catch {}
})

app.whenReady().then(async () => {
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const win = await until(() => BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html')), 'desktop window')
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const click = (selector, text) => until(() => js((selector, text) => {
    const node = [...document.querySelectorAll(selector)].find(el => el.getClientRects().length && !el.disabled && (!text || el.textContent.trim() === text))
    if (!node) return false
    node.click()
    return true
  }, selector, text), text ?? selector)
  const label = name => click('button[aria-label="' + name + '"]')
  const present = () => js(() => [...document.querySelectorAll('footer[aria-label="Editor status"] button')].some(el => el.getClientRects().length && el.textContent.trim() === 'Manage usage'))
  const choose = async name => {
    await click('button[role="combobox"][aria-label="Model"]')
    await click('[role="option"][aria-label="' + name + '"]')
  }
  await label('Add project')
  await label('Settings')
  await click('button', 'Editor View')
  await click('button', 'Back to app')
  await until(present, 'ChatGPT status action')
  await click('[aria-label="Project files"] button', 'sample.txt')
  await until(() => js(() => document.querySelector('[data-editor-status-language]')?.textContent), 'document status')
  const buttonSelector = 'footer[aria-label="Editor status"] button'
  const aligned = await js(() => {
    const footer = document.querySelector('footer[aria-label="Editor status"]')
    const button = [...footer.querySelectorAll('button')].find(el => el.textContent.trim() === 'Manage usage')
    const documentStatus = footer.querySelector('[data-editor-status-language]').parentElement
    return button.getBoundingClientRect().right <= documentStatus.getBoundingClientRect().left + 1
      && Math.abs(footer.getBoundingClientRect().right - documentStatus.getBoundingClientRect().right) < 1
      && button.getBoundingClientRect().left > footer.getBoundingClientRect().left + footer.clientWidth / 2
      && !button.hasAttribute('title')
  })
  assert.ok(aligned, 'Manage usage is on the right, before document status')
  for(const zoom of [1,1.25,1.5]){
    win.webContents.setZoomFactor(zoom)
    await wait(200)
    const geometry=await js(()=>{
      const footer=document.querySelector('footer[aria-label="Editor status"]'),bounds=footer.getBoundingClientRect(),center=bounds.top+bounds.height/2
      const usage=[...footer.querySelectorAll('button')].find(el=>el.textContent.trim()==='Manage usage')
      const bell=footer.querySelector('button[aria-label^="Notifications"]')
      return {labels:[usage.querySelector('span'),...footer.querySelector('[data-editor-status-language]').parentElement.children].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {trim:s.textBoxTrim,size:parseFloat(s.fontSize),offset:r.top+r.height/2-center}}),
        icons:[usage,bell].map(el=>{const svg=el.querySelector('svg'),r=svg.getBoundingClientRect();return {size:parseFloat(getComputedStyle(el).fontSize),width:r.width,height:r.height,offset:r.top+r.height/2-center}})}
    })
    const seam=await js(()=>{
      const footer=document.querySelector('footer[aria-label="Editor status"]'),r=footer.getBoundingClientRect(),divider=getComputedStyle(footer,'::before')
      return {x:r.left+r.width/2,y:r.top,viewportHeight:innerHeight,dpr:devicePixelRatio,style:divider.borderTopStyle,color:divider.borderTopColor,width:parseFloat(divider.borderTopWidth)}
    })
    const image=await win.webContents.capturePage(),size=image.getSize(),bitmap=image.toBitmap()
    const ratio=size.height/seam.viewportHeight,x=Math.round(seam.x*ratio),y=Math.round(seam.y*ratio)
    const color=seam.color.match(/\d+/g).slice(0,3).map(Number).reverse()
    const count=Array.from({length:10},(_,i)=>{
      const index=(size.width*(y+i-4)+x)*4
      return color.every((value,j)=>bitmap[index+j]===value)
    }).filter(Boolean).length
    assert.equal(seam.style,'solid')
    assert.equal(count,Math.max(1,Math.round(seam.width*seam.dpr)),JSON.stringify({zoom,seam,count}))
    assert.ok(geometry.labels.every(l=>l.trim==='trim-both'&&Math.abs(l.offset)<.25&&l.size===geometry.labels[0].size)&&geometry.icons.every(i=>Math.abs(i.offset)<.25&&Math.abs(i.width-i.size)<.2&&Math.abs(i.height-i.size)<.2&&i.size===geometry.labels[0].size),JSON.stringify({zoom,geometry}))
  }
  win.webContents.setZoomFactor(1)
  await js(selector => {
    const button = [...document.querySelectorAll(selector)].find(el => el.textContent.trim() === 'Manage usage')
    button.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
  }, buttonSelector)
  await until(() => js(() => {
    const tip = [...document.querySelectorAll('[role="tooltip"]')].find(el => el.textContent === 'Open ChatGPT usage in your browser')
    return tip?.getClientRects().length && getComputedStyle(tip).visibility === 'visible'
  }), 'standard Manage usage tooltip')
  await click('footer[aria-label="Editor status"] button', 'Manage usage')
  await until(() => opened.length === 1, 'external browser request')
  assert.deepEqual(opened, ['https://chatgpt.com/settings/usage'])
  if (await js(() => !!document.querySelector('button[aria-label="Open AI chat"]')?.getClientRects().length)) await label('Open AI chat')
  await choose('Custom fixture, ChatGPT')
  await until(async () => !await present(), 'custom provider action hidden even when named ChatGPT')
  await choose('DeepSeek fixture, DeepSeek')
  await until(async () => !await present(), 'DeepSeek action hidden')
  await choose('GPT fixture, ChatGPT')
  await until(present, 'ChatGPT action restored')
  console.log('Manage usage status action: ChatGPT only, external browser URL verified.')
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
