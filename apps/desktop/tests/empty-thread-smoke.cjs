const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: wait } = require('node:timers/promises')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot = fs.realpathSync(os.tmpdir())
const scratch = fs.mkdtempSync(path.join(tempRoot, 'tidecode-empty-thread-'))
const home = path.join(scratch, 'home')
const profile = path.join(scratch, 'profile')
const project = path.join(scratch, 'Alpha')
const longProject = path.join(scratch, 'NarrowPanelProjectWithAnUnusuallyLongNameForResponsiveWrapping')
for (const folder of [home, profile, project, longProject]) fs.mkdirSync(folder)
app.setPath('home', home)
app.setPath('userData', profile)
let picked = project
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })

async function until(fn, label) {
  const deadline = performance.now() + 16000
  while (performance.now() < deadline) {
    const value = await fn()
    if (value) return value
    await wait(60)
  }
  throw Error('Timed out: ' + label)
}

app.once('quit', () => {
  try {
    const target = fs.realpathSync(scratch)
    if (path.dirname(target) === tempRoot && path.basename(target).startsWith('tidecode-empty-thread-')) {
      fs.rmSync(target, { recursive: true, force: true })
    }
  } catch { /* Windows may still be releasing the disposable test profile. */ }
})

app.whenReady().then(async () => {
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const win = await until(() => BrowserWindow.getAllWindows()[0], 'desktop window')
  win.setSize(1167, 875)
  win.webContents.setZoomFactor(1)
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const visible = async (selector, title) => until(() => js((selector, title) => {
    const node = [...document.querySelectorAll(selector)]
      .find(el => el.getClientRects().length && (!title || el.textContent.trim() === title))
    if (!node) return false
    node.click()
    return true
  }, selector, title), title ?? selector)
  const clickLabel = label => visible('button[aria-label="' + label + '"]')
  const inspect = () => js(() => {
    const conversation = [...document.querySelectorAll('[aria-label="Conversation"]')]
      .find(el => el.getClientRects().length)
    const empty = conversation?.querySelector('[data-empty-thread]')
    const logo = empty?.querySelector('[role="img"][aria-label="TideCode"]')
    const title = empty?.querySelector('h2')
    const subtitle = empty?.querySelector('p')
    if (!empty || !logo || !title || !subtitle) return null
    const body = empty.getBoundingClientRect()
    const mark = logo.getBoundingClientRect()
    const copy = title.getBoundingClientRect()
    const sub = subtitle.getBoundingClientRect()
    return {
      heading: title.textContent,
      subtitle: subtitle.textContent,
      mask: getComputedStyle(logo).maskImage,
      brand: getComputedStyle(logo).backgroundColor,
      accent: getComputedStyle(logo).getPropertyValue('--ss-accent').trim(),
      width: body.width,
      logoWidth: mark.width,
      titleSize: Number.parseFloat(getComputedStyle(title).fontSize),
      subtitleSize: Number.parseFloat(getComputedStyle(subtitle).fontSize),
      center: Math.abs((mark.left + mark.right) / 2 - (body.left + body.right) / 2),
      verticalCenter: Math.abs((mark.top + sub.bottom) / 2 - (body.top + body.bottom) / 2),
      clipped: mark.left < body.left || mark.right > body.right || copy.left < body.left || copy.right > body.right || empty.scrollWidth > empty.clientWidth + 1,
    }
  })
  const verifyEmpty = async (heading, brand) => {
    const state = await until(async () => {
      const value = await inspect()
      return value?.heading === heading && (!brand || value.brand === brand) ? value : false
    }, 'empty thread: ' + heading)
    assert.equal(state.subtitle, 'Send a message to begin chatting')
    assert.match(state.mask, /tidecode-word\.svg/)
    assert.ok(state.logoWidth > 0 && state.center < 2 && !state.clipped, JSON.stringify(state))
    assert.ok(state.verticalCenter < 2, 'Empty heading and wordmark group is vertically centered: ' + JSON.stringify(state))
    return state
  }

  await verifyEmpty('Start a conversation')
  await clickLabel('Add project')
  await verifyEmpty('Start a conversation in Alpha')
  await clickLabel('New chat')
  await visible('[data-command-id]', 'New thread')
  const chatWide = await verifyEmpty('Start a conversation in Alpha')
  assert.equal(chatWide.logoWidth, 308)
  assert.equal(chatWide.titleSize, 30)
  assert.equal(chatWide.subtitleSize, 18)
  await clickLabel('Settings')
  await visible('button', 'Dark')
  await visible('button', 'Back to app')
  const dark = await verifyEmpty('Start a conversation in Alpha', 'rgb(135, 174, 164)')
  if (process.env.TIDECODE_EMPTY_THREAD_SCREENSHOT) {
    // Let the native compositor paint the new theme before capture.
    await wait(500)
    const image = await win.webContents.capturePage(undefined, { stayHidden: true })
    fs.writeFileSync(process.env.TIDECODE_EMPTY_THREAD_SCREENSHOT, image.toPNG())
  }
  await clickLabel('Settings')
  await visible('button', 'Light')
  await visible('button', 'Back to app')
  await verifyEmpty('Start a conversation in Alpha', 'rgb(49, 95, 89)')
  await clickLabel('Settings')
  await visible('button', 'Editor View')
  await visible('button', 'Back to app')
  const editor = await verifyEmpty('Start a conversation in Alpha')
  assert.ok(editor.logoWidth <= chatWide.logoWidth)
  // Use an unusually long real project root and narrow the renderer. The
  // shared conversation component must never invent a path or clip the brand.
  picked = longProject
  await clickLabel('Projects')
  await visible('[data-command-id]', 'Add project')
  await verifyEmpty('Start a conversation in ' + path.basename(longProject))
  win.setSize(700, 720)
  win.webContents.setZoomFactor(1.2)
  await wait(350)
  const narrow = await verifyEmpty('Start a conversation in ' + path.basename(longProject))
  assert.ok(narrow.titleSize <= chatWide.titleSize && narrow.logoWidth <= chatWide.logoWidth)
  console.log(JSON.stringify({ dark, chatWide, editor, narrow }))
  console.log('PASS: Shared V1-style project-aware empty thread in both native views, theme accents, narrow wrapping and centering')
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })

setTimeout(() => { console.error('Empty thread test timed out'); app.exit(1) }, 90000).unref()
