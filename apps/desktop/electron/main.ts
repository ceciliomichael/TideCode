import { SkillsStore } from './skills/store'
import { registerSkillsIpc } from './skills/registerSkillsIpc'
import { McpManager } from './mcp/manager'
import { EncryptedMcpStore } from './mcp/store'
import { registerMcpIpc } from './mcp/registerMcpIpc'
import { ChatStore } from './chat/chatStore'
import { registerChatIpc } from './chat/registerChatIpc'
import { AiTerminalProcesses } from './ai/terminal/processes'
import { registerAiIpc } from './ai/registerAiIpc'
import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerProjectIpc } from './projects/registerProjectIpc'
import { markdownWebUrl } from '../src/shared/markdownLinks'

const mainDirectory = __dirname
const rendererPath = path.join(mainDirectory, '../dist/index.html')
const devServerUrl = process.env['VITE_DEV_SERVER_URL']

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
    title: 'TideCode',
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
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: colors.symbolColor,
            height: 36,
          },
        }
      : {}),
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
  for (const window of BrowserWindow.getAllWindows()) {
    applyWindowTheme(window)
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow()
})

void app.whenReady().then(() => {
  const { flushWorkspaceState, closeTerminals, rootForProject, listProjectRoots } = registerProjectIpc(devServerUrl || pathToFileURL(rendererPath).href)
  const history = new ChatStore(app.getPath('home'), rootForProject)
  const aiTerminals=new AiTerminalProcesses()
  registerChatIpc(devServerUrl || pathToFileURL(rendererPath).href, history,id=>aiTerminals.stopMatching(scope=>scope.threadId===id))
  const mcp=new McpManager(new EncryptedMcpStore(app.getPath('home')))
  const closeMcp=registerMcpIpc(devServerUrl || pathToFileURL(rendererPath).href,mcp)
  const skills=new SkillsStore(app.getPath('home'))
  registerSkillsIpc(devServerUrl || pathToFileURL(rendererPath).href,skills)
  const closeAi = registerAiIpc(devServerUrl || pathToFileURL(rendererPath).href, history, rootForProject,aiTerminals,listProjectRoots,mcp,skills)
  app.once('will-quit', event => {
    event.preventDefault()
    closeTerminals()
    // Re-enter after Electron has finished cancelling this quit, even when there was nothing to write.
    void Promise.all([flushWorkspaceState(), closeMcp(), closeAi().finally(() => history.close())]).finally(() => { setImmediate(() => app.quit()) })
  })
  return createWindow()
})
