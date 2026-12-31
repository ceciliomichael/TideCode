import { BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import type { AiResult } from '../../src/shared/ai.ts'
import type { SkillDraft } from '../../src/shared/skills.ts'
import type { SkillsStore } from './store.ts'

export function registerSkillsIpc(rendererUrl:string,store:SkillsStore){
  const url=new URL(rendererUrl).href
  function handle<T>(channel:string,work:(event:IpcMainInvokeEvent,...args:never[])=>Promise<T>){
    ipcMain.handle('tidecode:skills:'+channel,async(event,...args):Promise<AiResult<T>>=>{
      if(event.senderFrame!==event.sender.mainFrame||event.senderFrame?.url!==url)return {ok:false,message:'Untrusted skill request.'}
      try{return {ok:true,value:await work(event,...args as never[])}}
      catch(error){return {ok:false,message:(error instanceof Error?error.message:'Skill operation failed.').slice(0,300)}}
    })
  }
  handle('state',()=>store.state())
  handle('detail',(_event,name:string)=>store.detail(name))
  handle('save',(_event,draft:SkillDraft,original?:string)=>store.save(draft,original))
  handle('toggle',(_event,name:string,enabled:boolean)=>store.toggle(name,enabled))
  handle('import',async event=>{
    const owner=BrowserWindow.fromWebContents(event.sender)
    const options={title:'Import skill folder',properties:['openDirectory'] as ['openDirectory']}
    const result=owner?await dialog.showOpenDialog(owner,options):await dialog.showOpenDialog(options)
    return result.canceled||!result.filePaths[0]?store.state():store.importFolder(result.filePaths[0])
  })
  handle('open-folder',async(_event,name?:string)=>{
    const error=await shell.openPath(await store.folder(name))
    if(error)throw new Error('Could not open the skill folder.')
  })
}
