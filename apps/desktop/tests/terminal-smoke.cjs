const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const assert = require('node:assert/strict')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { execFile, execFileSync } = require('node:child_process')
const { promisify } = require('node:util')
const profileTerminals = process.argv.includes('--profile-terminals')
const linkOnly = process.argv.includes('--links-only')
const adaptiveDockOnly = process.argv.includes('--adaptive-dock-only')
const externalLinks = []
if (linkOnly) shell.openExternal = async target => { externalLinks.push(target) }
const nativeProfileOnly = process.argv.includes('--native-profile-only')
const nativeCmdOnly = process.argv.includes('--native-cmd-only')
const nativeCore = [
  ...[process.env.ProgramW6432, process.env.ProgramFiles].filter(Boolean).map(root => path.join(root,'PowerShell/7/pwsh.exe')),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,'Microsoft/WindowsApps/pwsh.exe'),
  ...(process.env.PATH ?? '').split(';').filter(root=>path.isAbsolute(root)).map(root=>path.join(root,'pwsh.exe'))
].find(candidate=>candidate && existsSync(candidate))
assert.ok(nativeCore,'PowerShell 7 is required for this safely isolated native-profile fixture')


delete process.env.VITE_DEV_SERVER_URL
const tempRoot = realpathSync(tmpdir())
const fixture = mkdtempSync(path.join(tempRoot, 'tidecode-terminal-'))
const home = path.join(fixture, 'home')
const profile = path.join(fixture, 'profile')
const roaming = path.join(home, 'AppData/Roaming')
const local = path.join(home, 'AppData/Local')
const childTemp = path.join(fixture, 'shell-temp')
const folders = ['TermOne', 'TermTwo'].map(name => path.join(fixture, name))
for (const directory of [roaming, local, profile, childTemp, ...folders]) mkdirSync(directory, { recursive: true })
Object.assign(process.env, {
  APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: home, HOME: home,
  HOMEDRIVE: path.parse(home).root.slice(0, 2), HOMEPATH: home.slice(2), TEMP: childTemp, TMP: childTemp,
})
for (const folder of folders) writeFileSync(path.join(folder, 'README.txt'), 'Isolated terminal check')
// Verify profile isolation before launching an interactive process. In
// particular legacy Windows PowerShell can resolve the real Known Folder
// Documents path despite USERPROFILE substitution, so this smoke uses Core.
const shellProfiles=JSON.parse(execFileSync(nativeCore,['-NoLogo','-NoProfile','-NonInteractive','-Command',
  '[pscustomobject]@{current=$PROFILE.CurrentUserCurrentHost;allHosts=$PROFILE.CurrentUserAllHosts;globalProfile=(Test-Path $PROFILE.AllUsersAllHosts) -or (Test-Path $PROFILE.AllUsersCurrentHost)}|ConvertTo-Json -Compress'
],{env:process.env,encoding:'utf8',windowsHide:true,timeout:15000}).trim())
for(const location of [shellProfiles.current,shellProfiles.allHosts]){
  const rel=path.relative(home,location)
  assert.ok(rel && !path.isAbsolute(rel) && !rel.startsWith('..'),'Shell profile must resolve inside fixture')
}
assert.equal(shellProfiles.globalProfile,false,'Fixture refuses to run real system-wide profile scripts')
const historyPath=path.join(roaming,'Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt')
mkdirSync(path.dirname(historyPath),{recursive:true})
writeFileSync(historyPath,"Write-Output ('TIDE_HISTORY' + '_SEED')\r\n",'utf8')
mkdirSync(path.dirname(shellProfiles.current),{recursive:true})
writeFileSync(shellProfiles.current,[
  "function Get-TideCodeFixtureMarker { 'TIDE_PROFILE' + '_LOADED' }",
  "Set-PSReadLineOption -HistorySaveStyle SaveIncrementally -HistorySavePath '"+historyPath.replaceAll("'","''")+"'"
].join('\r\n'),'utf8')
const terminalSettings=path.join(local,'Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json')
mkdirSync(path.dirname(terminalSettings),{recursive:true})
if(nativeCmdOnly){
  // Do not run real machine/user CMD AutoRun scripts in an isolated fixture.
  const registry=path.join(process.env.SystemRoot,'System32/reg.exe')
  for(const hive of ['HKCU','HKLM']){
    let configured=false
    try{execFileSync(registry,['query',hive+'\\Software\\Microsoft\\Command Processor','/v','AutoRun'],{stdio:'ignore',windowsHide:true});configured=true}catch{}
    assert.equal(configured,false,'Native CMD fixture refuses to execute a real AutoRun script')
  }
}
writeFileSync(terminalSettings,JSON.stringify({defaultProfile:'fixture-native',profiles:{list:[{guid:'fixture-native',commandline:nativeCmdOnly?'%SystemRoot%\\System32\\cmd.exe':'"'+nativeCore+'" -nologo'}]}}),'utf8')

app.setPath('home', home)
app.setPath('userData', profile)

const picks = [...folders]
dialog.showOpenDialog = async (owner, options) => {
  assert.ok(owner instanceof BrowserWindow)
  assert.deepEqual(options.properties, ['openDirectory'])
  const chosen = picks.shift()
  assert.ok(chosen)
  return { canceled: false, filePaths: [chosen] }
}

const opens = []
const openProjects = []
const ends = []
const sizes = []
let interrupts = 0
const register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, listener) => register(channel, async (event, ...args) => {
  const result = await listener(event, ...args)
  if (channel === 'tidecode:terminal:open' && result.ok) {
    opens.push(result.value)
    openProjects.push(args[0])
  }
  if (channel === 'tidecode:terminal:end' && result.ok) ends.push({ projectId: args[0], requestId: args[1] })
  if (channel === 'tidecode:terminal:resize' && result.ok) sizes.push(args[2])
  if (channel === 'tidecode:terminal:input' && result.ok && args[2] === '\x03') interrupts++
  return result
})

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(check, message, attempts = 120) {
  for (let poll = 0; poll < attempts; poll++) {
    if (await check()) return
    await wait(50)
  }
  throw new Error(message)
}

async function run() {
  await app.whenReady()
  const opened = new Promise(resolve => {
    const observe = (_event, win) => {
      win.hide()
      win.webContents.once('did-finish-load', () => {
        if(!win.webContents.getURL().includes('index.html'))return // Skip the tray popup.
        app.removeListener('browser-window-created', observe)
        win.setSize(1280, 800)
        win.webContents.setBackgroundThrottling(false)
        resolve({win,loaded:Promise.resolve()})
      })
    }
    app.on('browser-window-created',observe)
  })
  const appRoot = process.env.TIDECODE_TERMINAL_PACKAGE
    ? path.join(path.resolve(process.env.TIDECODE_TERMINAL_PACKAGE), 'resources/app.asar')
    : path.join(__dirname, '..')
  require(path.join(appRoot, 'dist-electron/main.cjs'))
  const { win, loaded } = await opened
  await loaded
  const errors = []
  win.webContents.on('console-message', details => { if (details.level === 'error') errors.push(details.message) })
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const selector = 'section[aria-label="Terminal"]:not([hidden])'
  const activePane = selector + ' [role="tabpanel"]:not([hidden])'
  const hot = async (query, text) => {
    await waitFor(() => js((q, t) => [...document.querySelectorAll(q)].some(el =>
      el.getClientRects().length && (t === null || el.textContent.trim() === t)), query, text ?? null),
    'Control did not appear: ' + query + ' ' + (text ?? ''))
    const wasClicked = await js((q, t) => {
      const el = [...document.querySelectorAll(q)].find(item => item.getClientRects().length &&
        (t === null || item.textContent.trim() === t))
      el?.click()
      return Boolean(el)
    }, query, text ?? null)
    assert.ok(wasClicked)
  }
  const label = name => hot('button[aria-label="' + name + '"]')
  const term = () => js(q => Boolean(document.querySelector(q)?.getClientRects().length), selector)
  const snapshot = () => js(q => document.querySelector(q + ' .xterm-rows')?.textContent ?? '', activePane)
  const tabOrder = () => js(q => [...document.querySelectorAll(q + ' [role="tab"]')].map(button => button.getAttribute('aria-label')), selector)
  const activeTab = () => js(q => document.querySelector(q + ' [role="tab"][aria-selected="true"]')?.getAttribute('aria-label'), selector)
  const selectTab = number => hot(selector + ' [role="tab"][aria-label="Terminal ' + number + '"]')
  const closeTab = number => hot(selector + ' button[aria-label="Close Terminal ' + number + '"]')
  const addTab = () => hot(selector + ' button[aria-label="New terminal tab"]:enabled')
  const output = async value => {
    await waitFor(async () => (await snapshot()).replace(/\u00a0/g, ' ').includes(value),
      'Live terminal output did not contain ' + value)
  }
  const key = async (key, code, virtual, modifiers = 0) => {
    const data = { key, code, windowsVirtualKeyCode: virtual, modifiers }
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...data })
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...data })
  }
  const command = async value => {
    await waitFor(() => js(q => Boolean(document.querySelector(q + ' .xterm-helper-textarea')), activePane), 'Xterm input missing')
    await js(q => document.querySelector(q + ' .xterm-helper-textarea').focus(), activePane)
    await win.webContents.debugger.sendCommand('Input.insertText', { text: value })
    await key('Enter', 'Enter', 13)
  }
  const setView = async name => {
    await label('Settings')
    await hot('button', name)
    await hot('button', 'Back to app')
  }
  const chooseAdd = () => hot('dialog[open] [data-command-id="add-project"]')
  const editor = () => js(() => Boolean(document.querySelector('nav[aria-label="Workspace activity"]')))
  const closeTo = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 1, why + ' [' + actual + ', ' + expected + ']')
  async function hideTerminalPanel() {
    const bounds = await js(q => {
      const button = document.querySelector(q + ' button:is([aria-label="Hide terminal panel"],[aria-label="Terminal"])')
      const box = button.getBoundingClientRect()
      const header = button.closest('header').getBoundingClientRect()
      const glyph = button.querySelector('svg').getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, height: box.height,
        inset: header.right - box.right, center: box.top + box.height / 2 - header.top - header.height / 2,
        glyph: glyph.width, side: button.closest('section').dataset.dock==='side', editor: !!button.closest('header').querySelector('[aria-label="Open AI chat"]'), hit: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('button') === button }
    }, selector)
    closeTo(bounds.width, 26, 'Hide-terminal button width')
    closeTo(bounds.height, 26, 'Hide-terminal button height')
    closeTo(bounds.inset, bounds.side?36:8, 'Terminal toggle stays in its toolbar position')
    closeTo(bounds.center, 0, 'Hide-terminal button is vertically centered')
    assert.equal(bounds.glyph, bounds.editor?18:16)
    assert.ok(bounds.hit)
    const point = { x: bounds.x, y: bounds.y }
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
    await waitFor(async () => !(await term()), 'The terminal panel toggle did not hide its panel')
  }

  // The test uses native Chromium pointer events over the real xterm buffer,
  // not a synthetic invocation of the configured link callback.
  async function checkTerminalLink(text, offset, modifiers = 2, drag = false) {
    const point = await js((pane, label, index) => {
      const row = [...document.querySelectorAll(pane + ' .xterm-rows > div')]
        .find(line => line.textContent.includes(label))
      if (!row) return null
      let remaining = row.textContent.indexOf(label) + index
      const nodes = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      while (nodes.nextNode()) {
        const node = nodes.currentNode
        if (remaining >= node.length) { remaining -= node.length; continue }
        const range = document.createRange()
        range.setStart(node, remaining)
        range.setEnd(node, remaining + 1)
        const cell = range.getBoundingClientRect()
        return { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2, width: cell.width }
      }
      return null
    }, activePane, text, offset)
    assert.ok(point, 'Terminal URL character must be present: ' + text)
    const pointer = win.webContents.debugger.sendCommand.bind(win.webContents.debugger, 'Input.dispatchMouseEvent')
    // Move away first so xterm's line-hover cache cannot refer to the previous output.
    await pointer({ type: 'mouseMoved', x: 4, y: 4, modifiers })
    await pointer({ type: 'mouseMoved', x: point.x, y: point.y, modifiers })
    await wait(75)
    await pointer({ type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1, modifiers })
    const end = drag ? point.x + 5 * point.width : point.x
    if (drag) await pointer({ type: 'mouseMoved', x: end, y: point.y, button: 'left', buttons: 1, modifiers })
    await pointer({ type: 'mouseReleased', x: end, y: point.y, button: 'left', buttons: 0, clickCount: 1, modifiers })
    await wait(100)
  }
  async function checkWebLinks() {
    await output('PS ')
    await command("function prompt { 'TIDE' + '> ' }")
    await output('TIDE> ')
    const localUrl = 'http://127.0.0.1:8000/'
    await command("Write-Output ('http://' + '127.0.0.1:8000/')")
    await output(localUrl)
    await checkTerminalLink(localUrl, 8, 0)
    assert.deepEqual(externalLinks, [], 'An unmodified click does not open a web link')
    await checkTerminalLink(localUrl, 7, 2, true)
    assert.deepEqual(externalLinks, [], 'Ctrl-dragging to select the link does not open it')
    await checkTerminalLink(localUrl, 8)
    assert.deepEqual(externalLinks, [localUrl], 'Ctrl+click opens the exact local URL through Electron')
    const oscLink = 'https://example.invalid/terminal'
    await command("$e = [char]27; Write-Output ($e + ']8;;https://' + 'example.invalid/terminal' + $e + '\\' + 'TIDE_' + 'SECURE_LINK' + $e + ']8;;' + $e + '\\')")
    await output('TIDE_SECURE_LINK')
    await checkTerminalLink('TIDE_SECURE_LINK', 2)
    assert.deepEqual(externalLinks, [localUrl, oscLink], 'OSC 8 links use the same guarded opener')
    await command("Write-Output ($e + ']8;;file:///' + 'C:/Windows/System32/calc.exe' + $e + '\\' + 'TIDE_' + 'UNSAFE_LINK' + $e + ']8;;' + $e + '\\')")
    await output('TIDE_UNSAFE_LINK')
    await checkTerminalLink('TIDE_UNSAFE_LINK', 2)
    assert.deepEqual(externalLinks, [localUrl, oscLink], 'A non-HTTP(S) link must not launch an external process')
    await command("Write-Output ('https://' + 'user:password@example.invalid/')")
    const credentialsUrl = 'https://user:password@example.invalid/'
    await output(credentialsUrl)
    await checkTerminalLink(credentialsUrl, 8)
    assert.deepEqual(externalLinks, [localUrl, oscLink], 'A credential-bearing URL must not be opened')
    await setView('Editor View')
    assert.ok(await editor())
    assert.equal(opens.length, 1, 'Test retains the same terminal across Chat and Editor')
    const editorUrl = 'https://example.invalid/editor?q=1'
    await command("Write-Output ('https://' + 'example.invalid/editor?q=1')")
    await output(editorUrl)
    await checkTerminalLink(editorUrl, 10)
    assert.deepEqual(externalLinks, [localUrl, oscLink, editorUrl], 'Editor terminal opens URLs via the same OS route')
    assert.equal(BrowserWindow.getAllWindows().length, 1, 'Opening links never creates another Electron window')
    assert.deepEqual(errors, [])
    console.log('PASS: Native Ctrl+click opens plain HTTP(S) and OSC links in both terminal views; ordinary clicks, selection drags, and unsafe links never open external destinations.')
  }

  async function checkTabGeometry() {
    const widths = await js(q => {
      const strip = document.querySelector(q + ' [aria-label="Terminal tabs"]')
      const terminal = document.querySelector(q + ' [role=tabpanel]:not([hidden]) .xterm-scrollable-element > .scrollbar.vertical')
      return { strip: getComputedStyle(strip).getPropertyValue('--ss-scrollbar-size').trim(),
        bar: terminal?.getBoundingClientRect().width,
        slider: terminal?.querySelector('.slider')?.getBoundingClientRect().width }
    }, selector)
    assert.equal(widths.strip, '3px', 'Terminal tabs use the compact scrollbar token')
    closeTo(widths.bar, 4, 'Terminal scrollbar uses shared normal thickness')
    closeTo(widths.slider, 4, 'Terminal slider matches the shared normal thickness')
    for (const width of [1280, 860, 760]) {
      win.setSize(width, 800)
      await waitFor(() => js(value => Math.abs(innerWidth - value) < 3, width), 'Tab fixture window did not resize')
      // A previous click or resize can move the add button under the virtual pointer.
      // Establish an unhovered baseline before comparing its painted hover.
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8 })
      await waitFor(() => js(q => !document.querySelector(q + ' button[aria-label="New terminal tab"]').matches(':hover'), selector),
        'New terminal fixture pointer moved away')
      await wait(180)
      const before = await js(q => {
        const add = document.querySelector(q + ' button[aria-label="New terminal tab"]')
        const box = add.getBoundingClientRect()
        const glyph = add.querySelector('svg').getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height,
          glyph: glyph.width, normal: getComputedStyle(add).backgroundColor }
      }, selector)
      closeTo(before.width, 26, 'New terminal button width')
      closeTo(before.height, 26, 'New terminal button height')
      assert.ok(before.glyph >= 14 && before.glyph <= 16, 'New terminal glyph remains compact')
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x, y: before.y })
      await waitFor(() => js((q, color) => {
        const add = document.querySelector(q + ' button[aria-label="New terminal tab"]')
        return add.matches(':hover') && getComputedStyle(add).backgroundColor !== color
      }, selector, before.normal), 'New tab hover belongs to the compact button')
      for (const number of [1, 2]) {
        const layout = await js((q, n) => {
          const row = document.querySelector(q + ' [role="tab"][aria-label="Terminal ' + n + '"]').parentElement
          row.scrollIntoView({ inline: 'nearest', block: 'nearest' })
          const close = row.querySelector('button[aria-label^="Close"]')
          const button = close.getBoundingClientRect()
          const glyph = close.querySelector('svg').getBoundingClientRect()
          const outer = row.getBoundingClientRect()
          const label = row.querySelector('[role=tab]').getBoundingClientRect()
          const x = button.x + button.width / 2
          const y = button.y + button.height / 2
          return { x, y, width: button.width, height: button.height, glyph: glyph.width,
            inset: outer.right - button.right, center: y - (outer.top + outer.height / 2),
            titleClear: label.right <= button.left, hit: document.elementFromPoint(x, y)?.closest('button') === close,
            cell: close.closest('[data-terminal-close-cell]').getBoundingClientRect().width,
            glyphInset: Math.min(glyph.left - button.left, button.right - glyph.right) }
        }, selector, number)
        closeTo(layout.width, 26, 'Close hit width')
        closeTo(layout.height, 26, 'Close hit height')
        closeTo(layout.cell, 36, 'Dedicated close cell')
        closeTo(layout.glyph, 14, 'Close glyph')
        closeTo(layout.center, 0, 'Close button vertically centered')
        assert.ok(layout.inset >= 4.5 && layout.glyphInset > 4 && layout.titleClear && layout.hit, JSON.stringify(layout))
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: layout.x, y: layout.y })
        const paint = await win.webContents.capturePage({ x: Math.floor(layout.x - 9), y: Math.floor(layout.y - 9), width: 18, height: 18 }, { stayHidden: true })
        assert.ok(paint.toBitmap().length > 18 * 18, 'Native capture must include the hovered X')
      }
    }
    win.setSize(1280, 800)
    await waitFor(() => js(() => Math.abs(innerWidth - 1280) < 3), 'Tab fixture window did not return to full size')
  }

  async function checkTerminalGutter(view) {
    let samples = 0
    for (const height of [792, 816, 829]) {
      win.setSize(1280, height)
      await waitFor(() => js(value => Math.abs(innerHeight - value) < 3, height), view + ' fixture window did not resize')
      for (const [theme, rgb] of [['dark', 'rgb(15, 15, 16)'], ['light', 'rgb(246, 247, 246)']]) {
        await js(next => { document.documentElement.dataset.theme = next }, theme)
        await waitFor(() => js((pane, expected) => {
          const viewport = document.querySelector(pane + ' .xterm-viewport')
          const rows = document.querySelector(pane + ' .xterm-scrollable-element')
          const surface = document.querySelector(pane)?.closest('section')
          const tab = surface?.querySelector('[data-terminal-tab][data-selected="true"]')
          const actions = surface?.querySelector('[class*=tabActions]')
          return Boolean(tab && actions && getComputedStyle(tab).backgroundColor === expected &&
            getComputedStyle(actions).backgroundColor === expected && viewport && rows && surface && getComputedStyle(viewport).backgroundColor === expected &&
            getComputedStyle(rows).backgroundColor === expected && getComputedStyle(surface).backgroundColor === expected)
        }, activePane, rgb), view + ' xterm’s unused viewport must match its ' + theme + ' pane')
        await waitFor(() => js(pane => {
          const ruler = document.querySelector(pane + ' .xterm-decoration-overview-ruler')
          if (!ruler?.width || !ruler.height) return false
          const pixels = ruler.getContext('2d').getImageData(0, 0, 1, ruler.height).data
          return pixels.every((value, index) => index % 4 !== 3 || value === 0)
        }, activePane), view + ' ' + theme + ' terminal has no visible overview ruler border')
        const patch = await js(pane => {
          const viewport = document.querySelector(pane + ' .xterm-viewport').getBoundingClientRect()
          const rows = document.querySelector(pane + ' .xterm-scrollable-element').getBoundingClientRect()
          if (viewport.bottom - rows.bottom < 4) return null
          return { x: Math.floor(viewport.left + viewport.width / 2) - 1,
            y: Math.floor((viewport.bottom + rows.bottom) / 2) - 1, width: 3, height: 3 }
        }, activePane)
        if (patch) {
          await wait(70)
          const image = await win.webContents.capturePage(patch, { stayHidden: true })
          const dimensions = image.getSize()
          const offset = 4 * (Math.floor(dimensions.height / 2) * dimensions.width + Math.floor(dimensions.width / 2))
          const actual = image.toBitmap().subarray(offset, offset + 3)
          const expected = theme === 'dark' ? [16, 15, 15] : [246, 247, 246]
          assert.equal(actual.length, 3)
          assert.ok(expected.every((channel, index) => Math.abs(actual[index] - channel) <= 2),
            view + ' ' + theme + ' bottom gutter must paint the pane color, not a black band (' + [...actual] + ')')
          samples++
        }
      }
    }
    assert.ok(samples >= 2, 'At least one fractional leftover must be measured in both themes')
    win.setSize(1280, 800)
  }

  async function wheelTerminal(deltaY) {
    const point = await js(pane => {
      const box = document.querySelector(pane + ' .xterm-screen').getBoundingClientRect()
      return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }
    }, activePane)
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseWheel', ...point, deltaX: 0, deltaY,
    })
  }

  async function checkResizeAndMaximize(view) {
    const measure = () => js((q, mode) => {
      const pane = document.querySelector(q)
      const grip = pane.querySelector('[role=separator]')
      const sideSelectors = mode === 'Chat'
        ? ['[data-sidebar-panel]', '[data-chat-workspace-panel]']
        : ['[aria-label="Project files"]', '[aria-label="AI conversation"]']
      const r = pane.getBoundingClientRect()
      const sides = sideSelectors.map(selector => {
        const box = document.querySelector(selector)?.getBoundingClientRect()
        return box ? [box.left, box.right, box.top, box.bottom].map(Math.round) : null
      })
      const edge = grip?.getBoundingClientRect()
      const status = document.querySelector('footer[aria-label="Editor status"]')?.getBoundingClientRect()
      return { statusTop: status?.top, height: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom, sides,
        grip: edge && { x: edge.left + edge.width / 2, y: edge.top + edge.height / 2,
          min: +grip.getAttribute('aria-valuemin'), max: +grip.getAttribute('aria-valuemax') } }
    }, selector, view)
    const before = await measure()
    assert.ok(before.grip && before.grip.min <= before.height && before.grip.max > before.height + 40)
    if (view === 'Editor') closeTo(before.statusTop, before.bottom, 'The workspace status is below the docked terminal')
    else assert.equal(before.statusTop, undefined, 'Chat View has no editor status bar')
    const { x, y } = before.grip
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' })
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y - 48, button: 'left', buttons: 1 })
    await wait(50)
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: y - 48, button: 'left', buttons: 0, clickCount: 1 })
    await waitFor(async () => Math.abs((await measure()).height - before.height - 48) < 2, view + ' divider did not resize with pointer')
    const focusGrip = () => js(q => document.querySelector(q + ' [role=separator]').focus(), selector)
    await focusGrip()
    await key('ArrowDown', 'ArrowDown', 40)
    await waitFor(async () => Math.abs((await measure()).height - before.height - 32) < 2, view + ' divider did not resize with ArrowDown')
    await key('Home', 'Home', 36)
    await waitFor(async () => Math.abs((await measure()).height - before.grip.min) < 2, view + ' minimum height')
    await key('End', 'End', 35)
    await waitFor(async () => Math.abs((await measure()).height - before.grip.max) < 2, view + ' maximum height')
    await key('ArrowDown', 'ArrowDown', 40)
    const adjusted = await measure()
    assert.deepEqual(adjusted.sides, before.sides)
    const presentBefore = opens.length
    const selectedBefore = await activeTab()
    await label('Maximize terminal')
    const full = await measure()
    assert.ok(!full.grip && full.height > adjusted.height + 40)
    if (view === 'Editor') closeTo(full.statusTop, full.bottom, 'The workspace status stays below a maximized terminal')
    closeTo(full.left, adjusted.left, view + ' maximize left edge')
    closeTo(full.right, adjusted.right, view + ' maximize right edge')
    closeTo(full.bottom, adjusted.bottom, view + ' maximize bottom edge')
    assert.deepEqual(full.sides, adjusted.sides, view + ' side panes must keep their bounds')
    await js(pane => document.querySelector(pane + ' .xterm-helper-textarea').focus(), activePane)
    await key('Escape', 'Escape', 27)
    assert.ok(await js(q => Boolean(document.querySelector(q + ' [aria-label="Restore terminal"]')), selector),
      'Escape in the shell must reach the shell, not restore the workspace')
    await js(q => document.querySelector(q + ' [aria-label="Restore terminal"]').focus(), selector)
    await key('Escape', 'Escape', 27)
    await waitFor(async () => Math.abs((await measure()).height - adjusted.height) < 1, view + ' Restore should recover its preferred size')
    await label('Maximize terminal')
    assert.ok(await js(q => document.querySelector(q)?.dataset.maximized === 'true', selector))
    const endsBefore = ends.length
    await hideTerminalPanel()
    if (view === 'Chat') {
      await label('Open panels')
      await hot('[role="menuitem"]', 'Terminal')
    } else await label('Terminal')
    await waitFor(async () => Math.abs((await measure()).height - adjusted.height) < 1, view + ' hidden maximized panel reopens at its preferred height')
    assert.equal(ends.length, endsBefore, view + ' hiding a maximized terminal must preserve the live PTY')
    assert.equal(opens.length, presentBefore)
    assert.equal(await activeTab(), selectedBefore)
  }

  await waitFor(() => js(() => Boolean(document.querySelector('textarea[aria-label="Message"]'))), 'Chat shell did not start')
  win.webContents.debugger.attach('1.3')
  if (profileTerminals) {
    // Count only TideCode's terminal-host layout observers, not xterm internals.
    await js(() => {
      const attached = new Map()
      window.ResizeObserver = class extends ResizeObserver {
        observe(target, options) {
          if (target.matches('[aria-label="Terminal session"]')) attached.set(this, target)
          super.observe(target, options)
        }
        unobserve(target) { if (attached.get(this) === target) attached.delete(this); super.unobserve(target) }
        disconnect() { attached.delete(this); super.disconnect() }
      }
      window.terminalLayoutObservers = () => attached.size
    })
    await label('Terminal')
    await hot(selector + ' button', 'Add project')
    await waitFor(async () => !(await term()), 'Project picker did not finish')
    await label('Terminal')
    const pids = []
    const sample = async (count, shown) => {
      await wait(800)
      const before = app.getAppMetrics()
      const start = performance.now()
      await wait(2000)
      const elapsed = (performance.now() - start) / 1000
      const now = app.getAppMetrics()
      const cpuSeconds = now.reduce((total, m) => total + (m.cpu.cumulativeCPUUsage ?? 0) -
        (before.find(p => p.pid === m.pid)?.cpu.cumulativeCPUUsage ?? m.cpu.cumulativeCPUUsage ?? 0), 0)
      const bytes = await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id ' + pids.join(',') + ' | Measure-Object PrivateMemorySize64 -Sum).Sum'],
        { windowsHide: true })
      console.log('TERMINAL_PROFILE', JSON.stringify({ count, shown, electronPrivateMiB:
        Math.round(now.reduce((sum, p) => sum + p.memory.privateBytes, 0) / 1024),
        powershellPrivateMiB: Math.round(Number(bytes.stdout.trim()) / 1024 ** 2),
        electronIdlePercentOfOneCore: Math.round(cpuSeconds * 1000 / elapsed) / 10,
        terminalLayoutObservers: await js(() => window.terminalLayoutObservers()) }))
    }
    for (let n = 1; n <= 5; n++) {
      if (n > 1) await addTab()
      await output('PS ')
      await command("Write-Output ('PERF_PID=' + $PID)")
      let pid
      await waitFor(async () => Boolean(pid = Number((await snapshot()).match(/PERF_PID=(\d+)/)?.[1])), 'Missing PowerShell PID')
      assert.ok(!pids.includes(pid))
      pids.push(pid)
      if (n === 1 || n === 5) {
        await sample(n, true)
        await command("Start-Sleep -Milliseconds 800; Write-Output ('KEPT_' + 'IN_BACKGROUND')")
        await label('Terminal')
        await sample(n, false)
        await label('Terminal')
        await output('KEPT_IN_BACKGROUND')
        assert.equal(ends.length, 0)
      }
    }
    for (let n = 5; n > 0; n--) await closeTab(n)
    await waitFor(() => ends.length === 5, 'Not all profiled terminals closed')
    assert.deepEqual(errors, [])
    return
  }
  assert.equal(await editor(), false)
  assert.ok(await js(() => Boolean(document.querySelector('header button[aria-label="Terminal"]'))))
  await label('Open side panel')
  assert.ok(await js(() => Boolean(document.querySelector('[aria-label="Source Control panel"] [aria-label="Source Control"]'))))
  await label('Collapse side panel')
  assert.ok(!await js(() => document.querySelector('[data-chat-workspace-panel]')))

  await label('Terminal')
  assert.ok(await term())
  assert.ok(await js(q => document.querySelector(q).innerText.includes('No project selected'), selector))
  assert.deepEqual(opens, [])
  assert.ok(!existsSync(path.join(home, '.tidecode/projects.json')),'Opening an empty terminal does not create the project catalog')
  await hideTerminalPanel()
  assert.deepEqual(opens, [])
  await label('Terminal')
  const invalidRoot = await js(root => window.tidecodeTerminal.open(root, { columns: 80, rows: 24 }, crypto.randomUUID()), folders[0])
  assert.equal(invalidRoot.ok, false, 'A raw folder path must not authorize a shell')
  await hot(selector + ' button', 'Add project')
  await waitFor(async () => !(await term()), 'Choosing a folder should not automatically launch a shell')
  assert.deepEqual(opens, [])
  const appProfileEntries = new Set(readdirSync(path.join(home, '.tidecode')))
  const toolbarPair = () => js(()=>['Terminal','Open side panel','Open AI chat'].flatMap(label=>{
    const button=[...document.querySelectorAll('button[aria-label="'+label+'"]')].find(b=>b.getClientRects().length)
    if(!button)return [];const rect=button.getBoundingClientRect(),icon=button.querySelector('svg').getBoundingClientRect();return [{label,x:rect.x,y:rect.y,width:rect.width,height:rect.height,icon:icon.width,radius:getComputedStyle(button).borderRadius}]
  }))
  const originalChatPair=adaptiveDockOnly?await toolbarPair():undefined
  await label('Terminal')
  await waitFor(() => opens.length === 1, 'The Chat Terminal UI did not start Windows PowerShell')
  if (linkOnly) { await checkWebLinks(); return }
  if(adaptiveDockOnly){
    await output('PS ')
    const rects=()=>js(q=>{
      const panel=document.querySelector(q),frame=panel.parentElement.parentElement
      const box=e=>e?.getBoundingClientRect().toJSON()
      const side=frame.dataset.terminalDock==='side'
      const main=frame.querySelector(frame.className.includes('editorLayout')?'[data-workspace-editor]':'[data-editor-chat=false]')
      const handle=frame.querySelector('[aria-label="Resize terminal side panel"]')
      return {dock:panel.dataset.dock,frame:box(frame),terminal:box(panel),main:box(main),handle:box(handle),
        side, open:!!panel.querySelector('button[aria-label="Terminal"]'),hide:!!panel.querySelector('button[aria-label="Hide terminal panel"]'),max:!!panel.querySelector('button[aria-label="Maximize terminal"]'),
        heightGrip:!!panel.querySelector('[role=separator]'),opener:!!frame.querySelector('button[aria-label="Open AI chat"]'),actions:[...panel.querySelectorAll('header [class*=tabActions] button')].map(b=>({label:b.getAttribute('aria-label'),box:box(b),icon:box(b.querySelector('svg')),radius:getComputedStyle(b).borderRadius}))}
    },selector)
    const check=async(dock,why)=>{
      await waitFor(async()=>await term()&&(await rects()).dock===dock,why)
      await wait(200);const r=await rects()
      assert.equal(r.side,dock==='side');assert.equal(r.open,dock==='side');assert.equal(r.hide,dock==='bottom');assert.equal(r.max,true);assert.equal(r.heightGrip,dock==='bottom')
      if(dock==='side'){
        closeTo(r.terminal.right,r.frame.right,why+' terminal is at right edge');closeTo(r.terminal.bottom,r.frame.bottom,why+' terminal spans height');closeTo(r.terminal.top,r.frame.top,why+' terminal starts at top')
        closeTo(r.terminal.left,r.main.right,why+' terminal beside main surface');assert.ok(r.handle.width>0)
        const labels=r.actions.map(a=>a.label)
        assert.deepEqual(labels,['New terminal tab','Maximize terminal','Terminal',r.opener?'Open AI chat':'Open side panel'])
        for(const [index,action] of r.actions.entries()){
          closeTo(action.box.width,26,'Side toolbar control width');closeTo(action.box.height,26,'Side toolbar control height')
          closeTo(action.icon.width,r.opener?18:16,'Side toolbar icon size matches view');closeTo(action.icon.height,action.icon.width,'Square icon')
          closeTo(action.box.top+action.box.height/2,r.actions[0].box.top+r.actions[0].box.height/2,'Side controls align vertically')
          if(index)closeTo(action.box.left-r.actions[index-1].box.right,2,'Consistent action spacing')
        }
      }else{closeTo(r.terminal.left,r.main.left,why+' terminal below main surface');closeTo(r.terminal.right,r.main.right,why+' terminal shares main width');closeTo(r.terminal.top,r.main.bottom,why+' terminal begins below main')}
      return r
    }
    await check('side','Chat View default')
    const checkPair=(before,after,view)=>{assert.equal(before.length,2);assert.equal(after.length,2);for(let i=0;i<2;i++){assert.equal(after[i].label,before[i].label);for(const key of ['x','y','width','height','icon'])closeTo(after[i][key],before[i][key],view+' '+after[i].label+' '+key);assert.equal(after[i].radius,before[i].radius)}}
    checkPair(originalChatPair,await toolbarPair(),'Chat View toolbar')
    await command("$TideDockFixture = 'KEPT'; Write-Output ('DOCK=' + $TideDockFixture)");await output('DOCK=KEPT')
    await addTab();await waitFor(()=>opens.length===2,'Second shell created');await output('PS ');await selectTab(1)
    const originalTabs=await tabOrder(), originalOpens=opens.length, originalEnds=ends.length
    const checkTabDivider=async()=>{
      const result=await js(q=>[...document.querySelectorAll(q+' [data-terminal-tab]')].map(tab=>({selected:tab.dataset.selected,color:getComputedStyle(tab).borderBottomColor,height:tab.getBoundingClientRect().height})),selector)
      assert.equal(result.find(t=>t.selected==='true').color,'rgba(0, 0, 0, 0)','Active terminal tab has no bottom divider')
      assert.notEqual(result.find(t=>t.selected==='false').color,'rgba(0, 0, 0, 0)','Inactive tab retains divider')
      assert.ok(result.every(t=>t.height===40),'Tab header height remains unchanged')
    }
    await checkTabDivider();await selectTab(2);await checkTabDivider();await selectTab(1)
    await js(q=>{window.dockPane=document.querySelector(q)},activePane)
    const retained=async()=>{assert.deepEqual(await tabOrder(),originalTabs);assert.equal(opens.length,originalOpens);assert.equal(ends.length,originalEnds);assert.ok(await js(q=>window.dockPane===document.querySelector(q),activePane),'Same xterm pane retained across dock changes')}
    const original=await rects()
    await js(()=>{const handle=document.querySelector('[aria-label="Resize terminal side panel"]');handle.focus();handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}))})
    await waitFor(async()=>(await rects()).terminal.width>original.terminal.width+2,'Side width changes with keyboard resize');const resized=(await rects()).terminal.width
    await label('Maximize terminal');await waitFor(async()=>{const r=await rects();return r.terminal.width>=r.frame.width-1},'Chat terminal maximizes across workspace');await retained()
    await label('Restore terminal');await check('side','Chat terminal restores to side');await retained()
    await label('Open side panel');await check('bottom','Chat View workspace opened');await retained()
    await label('Collapse side panel');const restored=await check('side','Chat View workspace collapsed');closeTo(restored.terminal.width,resized,'Side width preserved');await retained()
    win.setSize(760,800);await check('bottom','Narrow window fallback');await retained()
    win.setSize(1280,800);await check('side','Wide window restored');await retained()
    await hideTerminalPanel();await label('Terminal');await check('side','Collapsed terminal reopened');await retained()
    await setView('Editor View');await check('bottom','Editor View AI open');await retained()
    await label('Collapse AI chat');const editorSide=await check('side','Editor View AI collapsed');assert.ok(editorSide.opener);await retained()
    const editorPair=await toolbarPair();await label('Terminal');const collapsedPair=await toolbarPair();checkPair(collapsedPair,editorPair,'Editor View toolbar');await label('Terminal');await check('side','Editor terminal reopened');await retained()
    await label('Maximize terminal');await waitFor(async()=>{const r=await rects();return r.terminal.width>editorSide.terminal.width+100},'Editor terminal maximizes beyond side width');await retained()
    await label('Restore terminal');await check('side','Editor terminal restores to side');await retained()
    await label('Maximize terminal');await label('Open AI chat');await check('bottom','Editor View AI restored from maximized side');await retained()
    await command("Write-Output ('CONFIRM=' + $TideDockFixture)");await output('CONFIRM=KEPT')
    assert.deepEqual(errors,[])
    console.log('PASS: adaptive Chat and Editor terminal docks, side controls, shared width, narrow fallback, unchanged tabs/PTYs/xterm instance and preserved shell variable.')
    return
  }
  assert.equal(await js(pane => /Starting PowerShell/i.test(document.querySelector(pane)?.textContent ?? ''), selector), false)
  assert.deepEqual(await tabOrder(), ['Terminal 1'])
  assert.equal(await activeTab(), 'Terminal 1')
  assert.equal(await js(pane => Boolean(document.querySelector(pane + ' [role="tab"] svg')), selector), false)
  assert.equal(await js(pane => getComputedStyle(document.querySelector(pane + ' button[aria-label="New terminal tab"]')).borderRadius, selector), '10px')
  assert.ok(await js(pane => {
    const add = document.querySelector(pane + ' button[aria-label="New terminal tab"]')
    const max = document.querySelector(pane + ' button[aria-label="Maximize terminal"]')
    const a = add.getBoundingClientRect(), b = max.getBoundingClientRect()
    const actions = add.closest('header').querySelector('[class*=tabActions]')
    return a.width === 26 && a.height === 26 && b.width === 26 && b.height === 26 && Math.abs(b.left - a.right - 2) < 1 && getComputedStyle(actions).borderLeftWidth === '0px'
  }, selector), 'Terminal header actions are compact, closely spaced and divider-free')
  const chatDensity = await js(() => {
    const prompt = document.querySelector('textarea[aria-label="Message"]')
    const heading = document.querySelector('[aria-label="Conversation"] h2')
    return { composer: prompt.form.getBoundingClientRect().height, heading: heading.textContent }
  })
  assert.equal(chatDensity.heading, 'Start a conversation in TermOne')
  assert.equal(await js(pane => Math.round(document.querySelector(pane + ' [role="tablist"]').parentElement.getBoundingClientRect().height), selector), 40)
  if(nativeCmdOnly){
    await output('>')
    await command('echo TIDE_CMD_%CD%')
    try { await output('TIDE_CMD_'+realpathSync(folders[0])) }
    catch(error){ console.log('Isolated CMD output:', await snapshot()); throw error }
    assert.deepEqual(errors,[])
    console.log('PASS: Windows Terminal Command Prompt preference launches native CMD in the selected project')
    return
  }
  await output('PS ')
  const focusTerminal = () => js(q => document.querySelector(q + ' .xterm-helper-textarea').focus(), activePane)
  await focusTerminal()
  await key('ArrowUp','ArrowUp',38)
  await key('Enter','Enter',13)
  await output('TIDE_HISTORY_SEED')
  await command('Get-TideCodeFixtureMarker')
  await output('TIDE_PROFILE_LOADED')
  await command("Write-Output ('TIDE_SHARED' + '_HISTORY')")
  await output('TIDE_SHARED_HISTORY')
  await waitFor(()=>readFileSync(historyPath,'utf8').includes("Write-Output ('TIDE_SHARED' + '_HISTORY')"),'Native PSReadLine saves commands to the profile history file')
  if(nativeProfileOnly){
    await addTab()
    await waitFor(()=>opens.length===2,'Fresh native shell opens')
    await output('PS ')
    await focusTerminal()
    await key('ArrowUp','ArrowUp',38)
    await key('Enter','Enter',13)
    await output('TIDE_SHARED_HISTORY')
    await command('Get-TideCodeFixtureMarker')
    await output('TIDE_PROFILE_LOADED')
    assert.deepEqual(errors,[])
    console.log('PASS: native PowerShell Core loads isolated user profile and reads/writes shared history across separate PTY sessions')
    return
  }
  await command("Write-Output ('TIDECODE_' + 'FIRST')")
  await output('TIDECODE_FIRST')
  await command("Write-Output ('WORKSPACE=' + (Get-Location).Path)")
  await output('WORKSPACE=' + realpathSync(folders[0]))
  await command("Write-Output ('HISTORY=' + (Get-PSReadLineOption).HistorySaveStyle)")
  await output('HISTORY=SaveIncrementally')

  await command("function prompt { 'TIDE' + '> ' }")
  await output('TIDE> ')
  const prompts = (await snapshot()).split('TIDE>').length
  await command('Start-Sleep -Seconds 20')
  await wait(500)
  await key('c', 'KeyC', 67, 2)
  await waitFor(() => interrupts === 1, 'Ctrl+C did not reach the native terminal')
  await waitFor(async () => (await snapshot()).split('TIDE>').length > prompts, 'PowerShell did not return to the prompt after Ctrl+C')
  await command("Write-Output ('TIDECODE_' + 'INTERRUPTED')")
  await output('TIDECODE_INTERRUPTED')
  await checkTerminalGutter('Chat')

  await command("Start-Sleep -Milliseconds 1000; Write-Output ('TIDE_HIDE_' + 'BACKGROUND')")
  await hideTerminalPanel()
  assert.equal(ends.length, 0, 'Hiding the panel with X must not end its session')
  await wait(1200)
  await label('Terminal')
  await output('TIDE_HIDE_BACKGROUND')
  assert.equal(opens.length, 1)

  await label('Open side panel')
  const chatLayout = await js(q => {
    const terminal = document.querySelector(q).getBoundingClientRect()
    const chat = document.querySelector('[aria-label="AI conversation"]').getBoundingClientRect()
    const side = document.querySelector('[aria-label="Source Control panel"]').getBoundingClientRect()
    const header = document.querySelector('[class*=chatWorkspaceHeader]').getBoundingClientRect()
    return { terminalLeft: terminal.left, chatLeft: chat.left, terminalTop: terminal.top, chatBottom: chat.bottom,
      terminalRight: terminal.right, sideLeft: side.left, sideTop: side.top, headerTop: header.top }
  }, selector)
  closeTo(chatLayout.terminalLeft, chatLayout.chatLeft, 'Chat terminal starts at conversation left edge')
  closeTo(chatLayout.terminalRight, chatLayout.sideLeft, 'Chat terminal must not extend beneath its right-hand panel')
  closeTo(chatLayout.terminalTop, chatLayout.chatBottom, 'Chat terminal sits below the conversation')
  closeTo(chatLayout.sideTop, chatLayout.headerTop, 'The side panel fills the Chat workspace height')
  await checkResizeAndMaximize('Chat')
  // Put the normal grip back in the middle of the range for the Editor pointer test.
  await js(q => document.querySelector(q + ' [role=separator]').focus(), selector)
  for (let move = 0; move < 14; move++) await key('ArrowDown', 'ArrowDown', 40)
  await label('Collapse side panel')

  const previousSizes = sizes.length
  await setView('Editor View')
  assert.ok(await editor())
  assert.ok(await term())
  assert.equal(opens.length, 1, 'Same-project view change must keep the existing PowerShell process')
  await waitFor(() => sizes.length > previousSizes, 'The native PTY should be resized for the Editor pane')
  assert.ok(sizes.every(size => size.columns >= 2 && size.rows >= 2))
  await command("Write-Output ('TIDECODE_' + 'EDITOR')")
  await output('TIDECODE_EDITOR')
  await checkTerminalGutter('Editor')
  await command("1..100 | ForEach-Object { 'SCROLLCHECK_' + $_ }")
  await output('SCROLLCHECK_100')
  await wheelTerminal(-500)
  await waitFor(async () => !(await snapshot()).includes('SCROLLCHECK_100'), 'Terminal still needs to scroll upward')
  await wheelTerminal(3000)
  await output('SCROLLCHECK_100')
  const editorLayout = await js(q => {
    const rect = query => document.querySelector(query).getBoundingClientRect()
    const editor = rect('main[data-empty="true"]')
    const terminal = rect(q)
    const explorer = rect('[aria-label="Project files"]')
    const chat = rect('[aria-label="AI conversation"]')
    const toggle = rect('button[aria-label="Terminal"]')
    const collapse = rect('button[aria-label="Collapse AI chat"]')
    return { editor: editor.toJSON(), terminal: terminal.toJSON(), explorer: explorer.toJSON(), chat: chat.toJSON(),
      toggle: toggle.toJSON(), collapse: collapse.toJSON() }
  }, selector)
  closeTo(editorLayout.terminal.left, editorLayout.editor.left, 'Editor terminal starts under its center column')
  closeTo(editorLayout.terminal.right, editorLayout.editor.right, 'Editor terminal ends before its AI column')
  closeTo(editorLayout.terminal.top, editorLayout.editor.bottom, 'Editor terminal shares vertical space with the file area')
  closeTo(editorLayout.terminal.bottom, editorLayout.explorer.bottom, 'Explorer still spans the workspace height')
  closeTo(editorLayout.terminal.bottom, editorLayout.chat.bottom, 'AI pane still spans the workspace height')
  assert.ok(editorLayout.toggle.right <= editorLayout.collapse.left + 1)
  await checkResizeAndMaximize('Editor')
  await label('Collapse AI chat')
  assert.ok(await term())
  assert.ok(await js(() => [...document.querySelectorAll('button[aria-label="Terminal"]')].some(button =>
    button.getClientRects().length && button.closest('section[aria-label="Terminal"][data-dock="side"]'))))
  await hot('[aria-label="Project files"] button', 'README.txt')
  assert.ok(await js(() => Boolean(document.querySelector('[aria-label="Open files"]'))))
  assert.ok(await term())
  await label('Open AI chat')
  const editorDensity = await js(pane => {
    const tab = document.querySelector(pane + ' [data-terminal-tab][data-selected="true"]')
    const fileTab = document.querySelector('[aria-label="Open files"] [data-active="true"]')
    const chat = document.querySelector('[data-editor-chat="true"]')
    const prompt = chat.querySelector('textarea[aria-label="Message"]')
    const heading = chat.querySelector('[aria-label="Conversation"] h2')
    const wordmark = chat.querySelector('[role="img"][aria-label="TideCode"]')
    return {
      terminalBorder: getComputedStyle(tab, '::before').borderTopWidth,
      fileBorder: getComputedStyle(fileTab).borderTopWidth,
      composer: prompt.form.getBoundingClientRect().height,
      prompt: [getComputedStyle(prompt).fontSize, getComputedStyle(prompt).lineHeight, prompt.getBoundingClientRect().height],
      heading: heading.textContent,
      subtitle: heading.nextElementSibling.textContent,
      wordmark: getComputedStyle(wordmark).maskImage,
    }
  }, selector)
  assert.equal(editorDensity.terminalBorder, editorDensity.fileBorder, 'Active terminal and file tabs should have matching top borders')
  closeTo(editorDensity.composer, chatDensity.composer, 'Editor and Chat use the same compact composer')
  assert.deepEqual(editorDensity.prompt, ['14px', '21px', 21], 'Match the current unified single-line composer typography')
  assert.equal(editorDensity.heading, 'Start a conversation in TermOne')
  assert.equal(editorDensity.subtitle, 'Send a message to begin chatting')
  assert.match(editorDensity.wordmark, /tidecode-word\.svg/)

  await command("$TideCodeTestTab = 'ONE'; Write-Output ('TAB=' + $TideCodeTestTab)")
  await output('TAB=ONE')
  await addTab()
  await waitFor(() => opens.length === 2, 'Second tab did not start its own PTY')
  await output('PS ')
  assert.deepEqual(await tabOrder(), ['Terminal 1', 'Terminal 2'])
  assert.equal(await activeTab(), 'Terminal 2')
  assert.ok(await js(q => !document.querySelector(q + ' button[aria-label*="Restart"]'), selector))
  await checkTabGeometry()
  const endedBeforeHide = ends.length
  await hideTerminalPanel()
  await label('Terminal')
  assert.deepEqual(await tabOrder(), ['Terminal 1', 'Terminal 2'])
  assert.equal(ends.length, endedBeforeHide)
  assert.equal(opens.length, 2)
  assert.equal(await activeTab(), 'Terminal 2')
  await command("Write-Output ('EMPTY=' + ($null -eq $TideCodeTestTab)); $TideCodeTestTab = 'TWO'")
  await output('EMPTY=True')
  await command("Start-Sleep -Milliseconds 600; Write-Output ('BACKGROUND=' + $TideCodeTestTab)")
  await selectTab(1)
  await command("Write-Output ('TAB=' + $TideCodeTestTab)")
  await output('TAB=ONE')
  await selectTab(2)
  await output('BACKGROUND=TWO')
  assert.equal(opens.length, 2, 'Selecting tabs must not start new sessions')
  await command("Write-Output ('LOCATION=' + (Get-Location).Path)")
  await output('LOCATION=' + realpathSync(folders[0]))

  const ordered = await js(q => {
    const rows = [...document.querySelectorAll(q + ' [data-terminal-tab]')]
    const dataTransfer = new DataTransfer()
    const rect = rows[0].getBoundingClientRect()
    rows[1].dispatchEvent(new DragEvent('dragstart', { dataTransfer, bubbles: true, cancelable: true }))
    rows[0].dispatchEvent(new DragEvent('dragover', { dataTransfer, bubbles: true, cancelable: true, clientX: rect.left + 2 }))
    rows[0].dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX: rect.left + 2 }))
    return document.querySelector(q + ' [role=tab][aria-selected=true]').getAttribute('aria-label')
  }, selector)
  assert.equal(ordered, 'Terminal 2')
  await waitFor(async () => (await tabOrder()).join() === 'Terminal 2,Terminal 1', 'Dragging must reorder without restarting tabs')
  assert.equal(await activeTab(), 'Terminal 2')
  assert.equal(opens.length, 2)

  const focusKey = async (labelText, value, code, vk) => {
    await js((q, name) => document.querySelector(q + ' [role="tab"][aria-label="' + name + '"]').focus(), selector, labelText)
    await key(value, code, vk)
  }
  await focusKey('Terminal 2', 'End', 'End', 35)
  assert.equal(await activeTab(), 'Terminal 1')
  assert.ok(await js(() => document.activeElement.getAttribute('aria-label') === 'Terminal 1'))
  await focusKey('Terminal 1', 'ArrowLeft', 'ArrowLeft', 37)
  assert.equal(await activeTab(), 'Terminal 2')
  assert.ok(await js(() => document.activeElement.getAttribute('aria-label') === 'Terminal 2'))

  await selectTab(1)
  await command("Write-Output ('SIBLING=' + $TideCodeTestTab)")
  await output('SIBLING=ONE')

  const catalog = await js(() => window.tidecodeProjects.listProjects())
  assert.ok(catalog.ok)
  const firstId = catalog.value.find(project => project.name === 'TermOne').id
  const cancelledStart = await js(async id => {
    const request = crypto.randomUUID()
    const pending = window.tidecodeTerminal.open(id, { columns: 80, rows: 24 }, request)
    await window.tidecodeTerminal.end(id, request)
    return pending
  }, firstId)
  assert.equal(cancelledStart.ok, false, 'A pending start must not publish a session after the request closes')

  for (const count of [3, 4, 5]) {
    await addTab()
    await waitFor(() => opens.length === count, 'The explicit + action must open independent tab ' + count)
  }
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 1', 'Terminal 3', 'Terminal 4', 'Terminal 5'])
  await waitFor(() => js(q => !document.querySelector(q + ' button[aria-label="New terminal tab"]').disabled, selector),
    'Having more than four live shells must not disable +')

  await js(q => document.querySelector(q + ' [role="tab"][aria-label="Terminal 3"]').dispatchEvent(
    new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true })), selector)
  assert.equal(await activeTab(), 'Terminal 5', 'Middle-click closing an inactive tab must not change selection')
  await focusKey('Terminal 5', 'Delete', 'Delete', 46)
  assert.equal(await activeTab(), 'Terminal 4', 'Closing the last-position active tab should choose its left neighbor')
  await closeTab(4)
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 1'])
  assert.equal(await activeTab(), 'Terminal 1', 'Closing the last-position active tab should choose its left neighbor')
  await addTab()
  await waitFor(() => opens.length === 6, 'A freed tab slot should accept a fresh request')
  assert.equal(await activeTab(), 'Terminal 3')
  await setView('Chat View')
  assert.ok(await term())
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 1', 'Terminal 3'])
  assert.equal(await activeTab(), 'Terminal 3')
  await label('Terminal')
  assert.ok(!(await term()))
  await label('Terminal')
  assert.equal(opens.length, 6, 'View changes and hide/show must retain all same-project shells')
  await selectTab(1)
  await command("Write-Output ('KEPT=' + $TideCodeTestTab)")
  await output('KEPT=ONE')
  await setView('Editor View')
  assert.equal(await activeTab(), 'Terminal 1')

  const beforeSwitch = ends.length
  await command("Write-Output ('FIRST_PID=' + $PID)")
  let firstPid
  await waitFor(async () => {
    firstPid = Number((await snapshot()).match(/FIRST_PID=(\d+)/)?.[1])
    return firstPid > 0
  }, 'Could not identify the synthetic first project shell')
  await command("Start-Sleep -Milliseconds 700; Write-Output ('FIRST_PROJECT_' + 'DETACHED')")
  await label('Projects')
  await chooseAdd()
  await waitFor(async () => !(await term()), 'The project without a deck must not show another project’s shell')
  assert.equal(ends.length, beforeSwitch, 'Changing project must keep the other sessions suspended in their own deck')
  assert.equal(opens.length, 6)

  await label('Terminal')
  await waitFor(() => opens.length === 7, 'Editor Terminal did not start in the newly selected project')
  assert.deepEqual(await tabOrder(), ['Terminal 1'])
  await output('PS ')
  await command("Write-Output ('WORKSPACE=' + (Get-Location).Path)")
  await output('WORKSPACE=' + realpathSync(folders[1]))
  await command("$TideCodeTestTab = 'PROJECT_TWO'; Write-Output ('B_TAB=' + $TideCodeTestTab)")
  await output('B_TAB=PROJECT_TWO')
  const secondId = openProjects.at(-1)
  assert.notEqual(secondId, firstId)
  const wrongProject = await js((projectId, sessionId) => window.tidecodeTerminal.input(projectId, sessionId, '\r'), secondId, opens[0])
  assert.equal(wrongProject.ok, false, 'A valid session ID must not accept input addressed to the wrong project')

  const switchTo = async project => {
    await label('Projects')
    await hot('dialog[open] [data-command-label]', project)
  }
  await switchTo('TermOne')
  await output('FIRST_PROJECT_DETACHED')
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 1', 'Terminal 3'])
  assert.equal(await activeTab(), 'Terminal 1')
  await command("Write-Output ('RETURN_PID=' + $PID + ';KEPT=' + $TideCodeTestTab)")
  await output('RETURN_PID=' + firstPid + ';KEPT=ONE')
  assert.equal(ends.length, beforeSwitch)
  assert.equal(opens.length, 7, 'Returning to a project must not create a replacement process')

  await switchTo('TermTwo')
  assert.deepEqual(await tabOrder(), ['Terminal 1'])
  await command("Write-Output ('B_RETURN=' + $TideCodeTestTab)")
  await output('B_RETURN=PROJECT_TWO')
  await command('exit')
  await waitFor(() => js(q => document.querySelector(q)?.textContent.includes('Terminal exited (0).'), selector),
    'An exited process must remain as an identifiable tab')
  assert.deepEqual(await tabOrder(), ['Terminal 1'])
  await output('B_RETURN=PROJECT_TWO')
  assert.ok(await js(q => ![...document.querySelectorAll(q + ' button')].some(button =>
    /restart|refresh/i.test((button.getAttribute('aria-label') ?? '') + button.textContent)), selector))
  await closeTab(1)
  await waitFor(async () => !(await term()), 'Closing the last tab must collapse just its project panel')
  await switchTo('TermOne')
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 1', 'Terminal 3'])
  await command("Write-Output ('STILL=' + $TideCodeTestTab)")
  await output('STILL=ONE')
  await closeTab(1)
  await waitFor(() => {
    try { process.kill(firstPid, 0); return false } catch (error) { return error.code === 'ESRCH' }
  }, 'Closing a live tab should release its native process')
  const expired = await js((projectId, sessionId) => window.tidecodeTerminal.input(projectId, sessionId, '\r'), firstId, opens[0])
  assert.equal(expired.ok, false)
  assert.deepEqual(await tabOrder(), ['Terminal 2', 'Terminal 3'])
  assert.ok(readdirSync(path.join(home, '.tidecode')).every(name =>
    appProfileEntries.has(name) || name === 'projects.json' || name === 'workspace-state.json' || /^workspace-state\.json-.*\.tmp$/.test(name)))
  assert.ok(readFileSync(historyPath,'utf8').includes('Get-TideCodeFixtureMarker'),'Native shell-managed history persisted only in fixture')
  assert.deepEqual(errors, [])
}

const watchdog = setTimeout(() => { console.error('The isolated Terminal smoke timed out.'); app.exit(1) }, 90_000)
void run().then(() => {
  clearTimeout(watchdog)
  if (!nativeProfileOnly && !nativeCmdOnly && !linkOnly) console.log(profileTerminals ? 'PASS: Profiled 1 and 5 live Windows shells, shown and hidden, with preserved background output.' :
    'PASS: Independent Windows PTYs, compact V1 terminal tabs, launch/teardown, dark/light gutter and scrolling in Chat and Editor.')
  app.quit()
}, error => { clearTimeout(watchdog); console.error(error); app.exit(1) })
app.once('quit', () => {
  if (path.dirname(realpathSync(fixture)) === tempRoot && path.basename(fixture).startsWith('tidecode-terminal-')) {
    try { rmSync(fixture, { recursive: true, force: true, maxRetries: 3, retryDelay: 70 }) } catch { /* Profile files can remain locked until Electron exits. */ }
  }
})
