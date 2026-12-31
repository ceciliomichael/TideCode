import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { McpManager } from './manager.ts'
import type { AiResult } from '../../src/shared/ai.ts'

export function registerMcpIpc(rendererUrl:string,manager:McpManager){
  const url=new URL(rendererUrl).href
  const trusted=(event:IpcMainInvokeEvent)=>event.senderFrame===event.sender.mainFrame&&event.senderFrame?.url===url
  function handle<T>(channel:string,work:(...args:never[])=>Promise<T>){
    ipcMain.handle('tidecode:mcp:'+channel,async(event,...args):Promise<AiResult<T>>=>{
      if(!trusted(event))return {ok:false,message:'Untrusted MCP request.'}
      try{return {ok:true,value:await work(...args as never[])}}
      catch(error){return {ok:false,message:error instanceof Error?error.message.slice(0,220):'MCP operation failed.'}}
    })
  }
  const state=async()=>{await manager.ready();return manager.state()}
  handle('state',state)
  handle('edit',(id:string)=>manager.edit(id))
  handle('save',async(input:unknown,id?:string)=>{await manager.save(input,id);return state()})
  handle('import',async(json:unknown)=>{await manager.importJson(json);return state()})
  handle('connect',async(id:string)=>{await manager.connect(id);return state()})
  handle('disconnect',async(id:string)=>{await manager.disconnect(id);return state()})
  handle('remove',async(id:string)=>{await manager.remove(id);return state()})
  handle('refresh',async(id:string)=>{await manager.refresh(id);return state()})
  handle('toggle',async(id:string,name:string,enabled:boolean)=>{
    if(typeof enabled!=='boolean')throw new Error('Invalid tool selection.')
    await manager.toggle(id,name,enabled);return state()
  })
  const unsubscribe=manager.subscribe(snapshot=>{
    for(const window of BrowserWindow.getAllWindows())if(!window.isDestroyed()&&window.webContents.mainFrame.url===url)window.webContents.send('tidecode:mcp:changed',snapshot)
  })
  void manager.autoConnect().catch(()=>undefined)
  return async()=>{unsubscribe();await manager.close()}
}
