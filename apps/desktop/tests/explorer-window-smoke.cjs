const { app, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

delete process.env.VITE_DEV_SERVER_URL
const temp = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(temp, 'tidecode-explorer-window-'))
const project = path.join(scratch, 'Explorer fixture')
for (const name of ['home', 'profile', 'Explorer fixture']) fs.mkdirSync(path.join(scratch, name))
app.setPath('home', path.join(scratch, 'home'))
app.setPath('userData', path.join(scratch, 'profile'))
fs.mkdirSync(path.join(project, 'never-expanded'))
const files = path.join(project, 'files')
fs.mkdirSync(files)
for (let i = 0; i < 2100; i++) fs.writeFileSync(path.join(files, 'item-' + String(i).padStart(4, '0') + '.txt'), 'fixture line ' + i)
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
const requests = [], docs = [], register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, handler) => register(channel, (event, ...args) => {
  if (channel === 'tidecode:projects:directory') requests.push({ folder: args[1], after: args[2]?.name })
  if (channel === 'tidecode:projects:document') docs.push(args[1])
  return handler(event, ...args)
})
const wait = ms => new Promise(done => setTimeout(done, ms))
async function run() {
  await app.whenReady()
  const ready = new Promise(done => app.once('browser-window-created', (_, win) => {
    win.hide()
    win.setSize(1280, 800)
    win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load', () => done(win))
  }))
  require('../dist-electron/main.cjs')
  const win = await ready, js = expr => win.webContents.executeJavaScript(expr)
  const until = async (expr, label) => {
    const end = Date.now() + 18000
    while (Date.now() < end) { const result = await js(expr); if (result) return result; await wait(20) }
    throw Error('Timed out: ' + label)
  }
  const click = s => until('(() => { const el = document.querySelector(' + JSON.stringify(s) + '); if (!el) return false; el.click(); return true })()', s)
  const clickText = t => until('(() => {const el = [...document.querySelectorAll("button")].find(el => el.getClientRects().length && el.textContent.trim() === '+JSON.stringify(t)+'); if (!el) return false; el.click(); return true})()', t)
  const list = 'document.querySelector(\'[aria-label="Project files"] > [data-empty=false]\')'
  const row = id => '[data-explorer-entry="' + id + '"]'
  const onscreen = id => `(()=>{const a=document.querySelector(${JSON.stringify(row(id))})?.getBoundingClientRect(), b=${list}.getBoundingClientRect();return !!a&&a.top>=b.top-1&&a.bottom<=b.bottom+1})()`
  const btns = () => js(list + '.querySelectorAll("button").length')
  await click('button[aria-label="New chat"]')
  await click('[data-command-id="settings"]')
  await clickText('Editor View')
  await clickText('Back to app')
  await click('button[aria-label="Projects"]')
  await click('[data-command-id="add-project"]')
  await click(row('files'))
  await until(onscreen('files/item-0000.txt'), 'first viewport')
  let peak = await btns()
  assert.equal(requests.filter(r => r.folder === 'files' && r.after).length, 0, 'no extra pages without scrolling')
  assert.equal(docs.length, 0, 'listing must not open file contents')
  const last = 'files/item-2099.txt'
  for (let i = 0; i < 60 && !await js(onscreen(last)); i++) {
    await js(list + '.scrollTop = '+list+'.scrollHeight')
    await wait(75)
    peak = Math.max(peak, await btns())
  }
  await until(onscreen(last), 'last of 2,100 files reachable by scrolling')
  assert.ok(peak < 80, 'bounded mounted rows: ' + peak)
  assert.ok(requests.some(r => r.after === 'item-2047.txt'))
  assert.ok(!requests.some(r => r.folder === 'never-expanded'))
  await click(row(last))
  await until("!!document.querySelector('[data-editor-breadcrumb] button:last-child') && document.querySelector('[data-editor-breadcrumb]').textContent.includes('item-2099.txt')", 'late file opens')
  // Collapse and reopen so the late row is no longer loaded, then reveal from the editor.
  await click(row('files'))
  await js("[...document.querySelectorAll('[data-editor-breadcrumb] button')].at(-1).click()")
  await until(onscreen(last), 'breadcrumb loaded and revealed final page')
  // Navigate to an unmounted top row and back to the final file using actual tree keys.
  const key = async name => {
    const code = 'document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:' + JSON.stringify(name) + ', bubbles:true, cancelable:true}))'
    await js(code)
  }
  await js('document.querySelector('+JSON.stringify(row(last))+').focus()')
  await key('Home')
  await until("document.activeElement?.dataset.explorerEntry === ''", 'Home focuses root')
  await key('End')
  await until("document.activeElement?.dataset.explorerEntry === 'never-expanded'", 'End focuses last root sibling')
  // Select every loaded visible row, then jump through the virtual viewport.
  await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true,bubbles:true,cancelable:true}))`)
  await js(`${list}.scrollTop=0`)
  await until(`!!document.querySelector('[data-explorer-entry="files/item-0000.txt"][aria-pressed=true]')`,'Offscreen first row retains selection')
  assert.ok(await btns()<80,'Select All does not mount all selected rows')
  assert.equal(await js(`document.querySelector('[data-explorer-entry=""]').getAttribute('aria-pressed')`),'false')
  await js(`${list}.scrollTop=${list}.scrollHeight`)
  await until(`!!document.querySelector('[data-explorer-entry="files/item-2099.txt"][aria-pressed=true]')`,'Offscreen final row retains selection')
  assert.ok(await btns()<80,'Virtualization remains bounded after Ctrl+A')
  assert.ok(!requests.some(r => r.folder === 'never-expanded'))
  console.log('PASS: 2,100 rows reached in-window via lazy pages; peak mounted row sample ' + peak + '; late file open, collapsed-folder breadcrumb reveal and Home/End focus; unopened folder remained unread.')
}
app.on('quit', () => {
  const target = fs.realpathSync(scratch)
  if (path.dirname(target) === temp && path.basename(target).startsWith('tidecode-explorer-window-')) {
    try { fs.rmSync(target, { recursive: true, force: true }) } catch { /* Electron may still hold isolated profile. */ }
  }
})
run().then(() => app.exit(0), e => { console.error(e); app.exit(1) })
