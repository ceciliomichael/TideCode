import { SkillsStore } from './skills/store'
import { registerSkillsIpc } from './skills/registerSkillsIpc'
import { McpManager } from './mcp/manager'
import { EncryptedMcpStore } from './mcp/store'
import { registerMcpIpc } from './mcp/registerMcpIpc'
import { ChatStore } from './chat/chatStore'
import { registerChatIpc } from './chat/registerChatIpc'
import { AiTerminalProcesses } from './ai/terminal/processes'
import { registerAiIpc } from './ai/registerAiIpc'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { applicationName, developmentProfile } from './projects/profileMode'
import { refreshDevelopmentSnapshot } from './projects/developmentSnapshot'
import { pathToFileURL } from 'node:url'
import { registerProjectIpc } from './projects/registerProjectIpc'
import { registerAppSettingsIpc } from './projects/registerAppSettingsIpc'
import { markdownWebUrl } from '../src/shared/markdownLinks'
import { createApplicationTray, getTideCodeAppIcon } from './window/applicationTray'

const mainDirectory = __dirname
const rendererPath = path.join(mainDirectory, '../dist/index.html')
const devServerUrl = developmentProfile ? process.env['VITE_DEV_SERVER_URL'] : undefined


// Separate Chromium data and the Windows single-instance lock before app readiness.
if (developmentProfile) {
  const userData = path.join(app.getPath('appData'), applicationName)
  mkdirSync(userData, { recursive: true })
  app.setName(applicationName)
  app.setPath('userData', userData)
  app.setPath('sessionData', userData)
  if (process.platform === 'win32') app.setAppUserModelId('com.tidecode.app.dev')
}
let mainWindow: BrowserWindow | null = null
let tray: ReturnType<typeof createApplicationTray> = null
let quitting = false
let systemShutdown = false
let readyToShowWindow = false
let stopWindowWork: (() => Promise<void>) | undefined

function showApplicationWindow() {
  if (quitting || !readyToShowWindow) return
  const window = mainWindow
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    return
  }
  void createWindow()
}

function toggleApplicationWindow() {
  if (quitting) return
  const window = mainWindow
  if (window && !window.isDestroyed() && window.isVisible()) {
    window.hide()
    return
  }
  showApplicationWindow()
}

function windowColors() {
  const dark = nativeTheme.themeSource === 'dark' ||
    (nativeTheme.themeSource === 'system' && nativeTheme.shouldUseDarkColors)
  return dark
    ? { backgroundColor: '#131314', symbolColor: '#e9e9ea' }
    : { backgroundColor: '#eef1ef', symbolColor: '#202221' }
}

function applyWindowTheme(window: BrowserWindow) {
  const colors = windowColors()
  window.setBackgroundColor(colors.backgroundColor)
  if (process.platform === 'win32') {
    window.setTitleBarOverlay({ color: '#00000000', symbolColor: colors.symbolColor, height: 36 })
  }
}

function createWindow() {
  const colors = windowColors()
  const window = new BrowserWindow({
    title: applicationName,
    width: 1440,
    height: 900,
    minWidth: 420,
    minHeight: 480,
    backgroundColor: colors.backgroundColor,
    webPreferences: {
      preload: path.join(mainDirectory, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          icon: getTideCodeAppIcon(mainDirectory),
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: colors.symbolColor,
            height: 36,
          },
        }
      : {}),
  })
  if (developmentProfile) window.on('page-title-updated', event => event.preventDefault())
  mainWindow = window
  let hiding = false
  window.on('query-session-end', () => { systemShutdown = true })
  window.on('close', event => {
    // A failed or unavailable tray must never leave an inaccessible hidden app.
    if (!tray || quitting || systemShutdown) return
    event.preventDefault()
    if (hiding) return
    hiding = true
    // As in V1, stop AI work on a window-close, then preserve the live renderer
    // (including drafts, tabs and settings). Tray Show/Hide does not stop work.
    void Promise.resolve().then(() => stopWindowWork?.()).catch(error => {
      console.error('Failed to stop AI commands when closing TideCode.', error)
    }).finally(() => {
      hiding = false
      if (!quitting && !systemShutdown && !window.isDestroyed()) window.hide()
    })
  })
  window.once('closed', () => {
    if (mainWindow === window) mainWindow = null
  })

  // Keep the desktop renderer on the app. Ordinary web links, including
  // modified clicks that request a new window, belong in the OS browser.
  const openWebLink = (value: string) => {
    const url = markdownWebUrl(value)
    if (url) void shell.openExternal(url).catch(error => console.error('Could not open web link:', error))
  }
  window.webContents.on('will-navigate', event => {
    event.preventDefault()
    openWebLink(event.url)
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    openWebLink(url)
    return { action: 'deny' }
  })

  if (devServerUrl) return window.loadURL(devServerUrl)
  return window.loadFile(rendererPath)
}

function startApplication() {
  ipcMain.handle('tidecode:appearance', (event, theme: unknown) => {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return
    if (event.senderFrame !== event.sender.mainFrame) return
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return
    nativeTheme.themeSource = theme
    applyWindowTheme(window)
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  })

  nativeTheme.on('updated', () => {
    if (nativeTheme.themeSource !== 'system') return
    // The tray popup is a shell-less window styled by prefers-color-scheme.
    if (mainWindow && !mainWindow.isDestroyed()) applyWindowTheme(mainWindow)
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !tray && !quitting) app.quit()
  })

  app.on('activate', () => {
    showApplicationWindow()
  })

  if (process.platform === 'win32') app.on('second-instance', showApplicationWindow)

  app.on('before-quit', () => {
    quitting = true
    tray?.destroy()
    tray = null
  })

  void app.whenReady().then(async () => {
    if (developmentProfile) {
      try {
        await refreshDevelopmentSnapshot(app.getPath('home'))
      } catch (error) {
        console.error('Development snapshot failed:', error instanceof Error ? error.message : 'Unknown error')
        dialog.showErrorBox('TideCode Dev', 'Could not refresh the development profile from release. Your released data has not been changed. Close other development instances and retry.')
        app.quit()
        return
      }
    }
    const { flushWorkspaceState, closeTerminals, rootForProject, listProjectRoots } = registerProjectIpc(devServerUrl || pathToFileURL(rendererPath).href)
    const flushAppSettings = registerAppSettingsIpc(devServerUrl || pathToFileURL(rendererPath).href)
    const history = new ChatStore(app.getPath('home'), rootForProject)
    const aiTerminals=new AiTerminalProcesses()
    registerChatIpc(devServerUrl || pathToFileURL(rendererPath).href, history,id=>aiTerminals.stopMatching(scope=>scope.threadId===id))
    const mcp=new McpManager(new EncryptedMcpStore(app.getPath('home')))
    const closeMcp=registerMcpIpc(devServerUrl || pathToFileURL(rendererPath).href,mcp)
    const skills=new SkillsStore(app.getPath('home'))
    registerSkillsIpc(devServerUrl || pathToFileURL(rendererPath).href,skills)
    const ai = registerAiIpc(devServerUrl || pathToFileURL(rendererPath).href, history, rootForProject,aiTerminals,listProjectRoots,mcp,skills)
    stopWindowWork = ai.stopWork
    tray = createApplicationTray(mainDirectory, {
      showWindow: showApplicationWindow,
      development: developmentProfile,
      toggleWindow: toggleApplicationWindow,
    })
    app.once('will-quit', event => {
      event.preventDefault()
      closeTerminals()
      // Re-enter after Electron has finished cancelling this quit, even when there was nothing to write.
      void Promise.all([flushWorkspaceState(), flushAppSettings(), closeMcp(), ai.close().finally(() => history.close())]).finally(() => { setImmediate(() => app.quit()) })
    })
    readyToShowWindow = true
    return createWindow()
  })
}

// The hidden Windows tray instance remains the application. A second launch
// focuses it instead of opening another state store or Chromium profile.
if ((!developmentProfile && process.platform !== 'win32') || app.requestSingleInstanceLock()) {
  startApplication()
} else {
  app.quit()
}
