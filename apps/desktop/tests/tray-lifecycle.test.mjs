import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const compiled = ts.transpileModule(await readFile(new URL('../electron/main.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText

async function mainHarness(platform = 'win32', trayAvailable = true, instanceLock = true) {
  const windows = [], effects = []
  const app = Object.assign(new EventEmitter(), {
    getPath() { return 'isolated-test-home' },
    requestSingleInstanceLock() { effects.push('lock'); return instanceLock },
    whenReady: () => Promise.resolve(),
    quit() { effects.push('quit'); app.emit('before-quit') },
  })
  const nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', shouldUseDarkColors: false })
  class Window extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} })
    visible = true
    minimized = false
    destroyed = false
    constructor() { super(); windows.push(this) }
    isDestroyed() { return this.destroyed }
    isVisible() { return this.visible }
    isMinimized() { return this.minimized }
    restore() { this.minimized = false; effects.push('restore') }
    show() { this.visible = true; effects.push('show') }
    focus() { effects.push('focus') }
    hide() { this.visible = false; effects.push('hide') }
    setBackgroundColor() {}
    setTitleBarOverlay() {}
    loadFile() { return Promise.resolve() }
    loadURL() { return Promise.resolve() }
    close() {
      let prevented = false
      this.emit('close', { preventDefault() { prevented = true } })
      if (!prevented) { this.destroyed = true; this.emit('closed') }
      return prevented
    }
  }
  let callbacks
  let resolveStop
  const mocks = {
    electron: { app, BrowserWindow: Window, ipcMain: { handle() {} }, nativeTheme, shell: {} },
    './projects/profileMode': { developmentProfile: false, applicationName: 'TideCode' },
    './projects/developmentSnapshot': { refreshDevelopmentSnapshot: async () => { throw Error('Release must not refresh development data') } },
    './window/applicationTray': {
      getTideCodeAppIcon: () => 'mock-icon',
      createApplicationTray(_directory, options) {
        callbacks = options
        return trayAvailable && platform === 'win32' ? { destroy() { effects.push('destroyTray') } } : null
      },
    },
    './projects/registerProjectIpc': {
      registerProjectIpc: () => ({ flushWorkspaceState: async () => effects.push('flush'), closeTerminals: () => effects.push('closeTerminals') }),
    },
    './projects/registerAppSettingsIpc': { registerAppSettingsIpc: () => async () => effects.push('flushSettings') },
    './chat/chatStore': { ChatStore: class { close() { effects.push('closeHistory') } } },
    './chat/registerChatIpc': { registerChatIpc() {} },
    './ai/terminal/processes': { AiTerminalProcesses: class {} },
    './mcp/manager': { McpManager: class {} },
    './mcp/store': { EncryptedMcpStore: class {} },
    './mcp/registerMcpIpc': { registerMcpIpc: () => async () => effects.push('closeMcp') },
    './skills/store': { SkillsStore: class {} },
    './skills/registerSkillsIpc': { registerSkillsIpc() {} },
    './ai/registerAiIpc': { registerAiIpc: () => ({
      stopWork() { effects.push('stopWork'); return new Promise(resolve => { resolveStop = resolve }) },
      close: async () => { effects.push('closeAi') },
    }) },
    '../src/shared/markdownLinks': { markdownWebUrl() {} },
  }
  runInNewContext(compiled, {
    exports: {},
    process: { platform, env: {} },
    __dirname: 'C:/temp/TideCode',
    console: { error() {} },
    setImmediate,
    require(name) {
      if (name === 'node:fs') return { mkdirSync() {} }
      if (name === 'node:path') return importPath
      if (name === 'node:url') return { pathToFileURL: () => ({ href: 'file:///test' }) }
      if (name in mocks) return mocks[name]
      throw Error('Unexpected import: ' + name)
    },
  })
  await new Promise(setImmediate)
  // Startup lock verification is independent of the window behavior assertions.
  const locked = effects[0] === 'lock'
  if (locked) effects.shift()
  return { app, windows, effects, callbacks, locked, resolveStop: () => resolveStop?.() }
}

const importPath = await import('node:path')

test('window close stops work then hides without permanently disposing reusable services; tray shows and toggles', async () => {
  const h = await mainHarness()
  const w = h.windows[0]
  assert.equal(w.close(), true)
  assert.equal(w.close(), true)
  await new Promise(setImmediate)
  assert.deepEqual(h.effects, ['stopWork'])
  h.resolveStop()
  await new Promise(setImmediate)
  assert.deepEqual(h.effects, ['stopWork', 'hide'])
  assert.equal(w.isDestroyed(), false)
  w.minimized = true
  h.callbacks.showWindow()
  assert.deepEqual(h.effects.slice(-3), ['restore', 'show', 'focus'])
  h.callbacks.toggleWindow()
  h.callbacks.toggleWindow()
  assert.deepEqual(h.effects.slice(-3), ['hide', 'show', 'focus'])
  assert.equal(h.windows.length, 1)
  h.app.emit('before-quit')
  assert.equal(w.close(), false)
  assert.equal(w.isDestroyed(), true)
  let prevented = false
  h.app.emit('will-quit', { preventDefault() { prevented = true } })
  await new Promise(setImmediate)
  await new Promise(setImmediate)
  assert.ok(prevented)
  for (const step of ['destroyTray', 'closeTerminals', 'flush', 'flushSettings', 'closeMcp', 'closeAi', 'closeHistory', 'quit']) assert.ok(h.effects.includes(step), step)
})

test('failed tray construction does not trap the user in a hidden process', async () => {
  const h = await mainHarness('win32', false)
  assert.equal(h.windows[0].close(), false)
  h.app.emit('window-all-closed')
  assert.ok(h.effects.includes('quit'))
})

test('second launch restores the existing window; a duplicate process skips service startup', async () => {
  const primary = await mainHarness()
  assert.ok(primary.locked)
  primary.windows[0].hide()
  primary.windows[0].minimized = true
  primary.app.emit('second-instance')
  assert.equal(primary.windows.length, 1)
  assert.deepEqual(primary.effects.slice(-3), ['restore', 'show', 'focus'])

  const duplicate = await mainHarness('win32', true, false)
  assert.ok(duplicate.locked)
  assert.equal(duplicate.windows.length, 0)
  assert.equal(duplicate.callbacks, undefined)
  assert.deepEqual(duplicate.effects, ['quit'])
})

test('Windows session shutdown bypasses hide-to-tray', async () => {
  const h = await mainHarness()
  h.windows[0].emit('query-session-end')
  assert.equal(h.windows[0].close(), false)
  assert.equal(h.windows[0].isDestroyed(), true)
  assert.ok(!h.effects.includes('stopWork'))
})

test('non-Windows close behavior is unchanged; no tray is installed', async () => {
  for (const platform of ['darwin', 'linux']) {
    const h = await mainHarness(platform)
    assert.equal(h.locked, false)
    assert.equal(h.windows[0].close(), false)
    h.app.emit('window-all-closed')
    assert.equal(h.effects.includes('quit'), platform === 'linux')
    assert.ok(!h.effects.includes('stopWork'))
  }
})
