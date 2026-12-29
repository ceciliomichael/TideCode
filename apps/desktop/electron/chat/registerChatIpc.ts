import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ChatAttachmentError } from './chatAttachments'
import type { AiResult } from '../../src/shared/ai'
import type { ChatStore } from './chatStore'
import type { ChatThreadPatch } from '../../src/shared/chatHistory'
const validId = (id: unknown): id is string => typeof id === 'string' && !!id.length && id.length <= 200
export function registerChatIpc(rendererUrl: string, store: ChatStore, stopThread?: (id:string)=>Promise<void>) {
  const url = new URL(rendererUrl).href
  function handle<T>(name: string, action: (...args: unknown[]) => Promise<T>) {
    ipcMain.handle('tidecode:chat:' + name, async (event: IpcMainInvokeEvent,...args): Promise<AiResult<T>> => {
      try {
        if (!BrowserWindow.fromWebContents(event.sender) || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== url) throw new Error('Untrusted chat history request.')
        return { ok: true, value: await action(...args) }
      } catch (error) { return { ok: false, message: error instanceof ChatAttachmentError ? error.message : 'Chat history could not be updated or loaded. Please retry.' } }
    })
  }
  handle('attach-image',(id,input)=>{if(!validId(id)||!input||typeof input!=='object')throw new Error('Invalid image.');return store.attachImage(id,input as {name:string;bytes:Uint8Array})})
  handle('discard-attachments',(id,aliases)=>{if(!validId(id)||!Array.isArray(aliases)||aliases.length>64||aliases.some(alias=>typeof alias!=='string'))throw new Error('Invalid draft attachments.');return store.discardAttachments(id,aliases)})
  handle('list-attachments',id=>{if(!validId(id))throw new Error('Invalid conversation.');return store.listAttachments(id)})
  handle('attachment-preview',(id,alias)=>{if(!validId(id)||typeof alias!=='string')throw new Error('Invalid attachment.');return store.attachmentPreview(id,alias)})
  handle('list', () => store.list())
  handle('project-example', id => { if (!validId(id)) throw new Error('Invalid project.'); return store.projectExample(id) })
  handle('read', (id,defer) => { if (!validId(id) || (defer !== undefined && typeof defer !== 'boolean')) throw new Error('Invalid thread.'); return store.read(id,defer === true) })
  handle('read-activity',(id,runId)=>{if(!validId(id)||!validId(runId))throw new Error('Invalid activity.');return store.readActivity(id,runId)})
  handle('branch', (id, turnId) => { if (!validId(id) || !validId(turnId)) throw new Error('Invalid branch.'); return store.branch(id,turnId) })
  handle('update', async (id, input) => {
    if (!validId(id) || !input || typeof input !== 'object' || Object.keys(input).length !== 1) throw new Error('Invalid thread update.')
    const patch = input as ChatThreadPatch
    if ('title' in patch && typeof patch.title === 'string' && patch.title.trim() && patch.title.length <= 500 || 'pinned' in patch && typeof patch.pinned === 'boolean' || 'archived' in patch && typeof patch.archived === 'boolean') {
      const updated=await store.update(id,patch)
      if('archived' in patch&&patch.archived)await stopThread?.(id)
      return updated
    }
    throw new Error('Invalid thread update.')
  })
  handle('delete', async id => { if (!validId(id)) throw new Error('Invalid thread.'); const result=await store.deleteArchived(id);await stopThread?.(id);return result })
}
