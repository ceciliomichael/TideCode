import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { AiResult } from '../../src/shared/ai'
import type { AppSettings } from '../../src/shared/appSettings'
import { createAppSettingsStore } from './appSettingsStore'

export function registerAppSettingsIpc(rendererUrl: string) {
  const url = new URL(rendererUrl).href
  const store = createAppSettingsStore(app.getPath('home'))
  function handle(name: string, action: (...args: unknown[]) => Promise<AppSettings>) {
    ipcMain.handle('tidecode:settings:' + name, async (event: IpcMainInvokeEvent, ...args): Promise<AiResult<AppSettings>> => {
      try {
        if (!BrowserWindow.fromWebContents(event.sender) || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== url) throw new Error('Untrusted settings request.')
        return { ok: true, value: await action(...args) }
      } catch {
        return { ok: false, message: 'TideCode settings could not be loaded or saved. Check your profile settings file.' }
      }
    })
  }
  handle('read', store.read)
  handle('write', store.write)
  return store.flush
}
