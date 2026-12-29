import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { McpServerConfig } from '../../src/shared/mcp.ts'
import { validateConfig } from './configuration.ts'

export interface McpConfigStore {
  load():Promise<McpServerConfig[]>
  save(servers:McpServerConfig[]):Promise<void>
}

export class EncryptedMcpStore implements McpConfigStore {
  private file:string
  constructor(home:string){this.file=path.join(home,'.tidecode','v2','ai','mcp.enc')}
  private async storage(){
    const {safeStorage}=await import('electron')
    if(!await safeStorage.isAsyncEncryptionAvailable()||(process.platform==='linux'&&safeStorage.getSelectedStorageBackend()==='basic_text'))throw new Error('Secure MCP configuration storage is unavailable.')
    return safeStorage
  }
  async load(){
    let bytes:Buffer
    try{bytes=await readFile(this.file)}catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')return []
      throw new Error('Could not load MCP configuration.')
    }
    try{
      const storage=await this.storage()
      const saved=JSON.parse((await storage.decryptStringAsync(bytes)).result)
      if(saved.version!==1||!Array.isArray(saved.servers)||saved.servers.length>50)throw new Error()
      return saved.servers.map((server:McpServerConfig)=>{
        if(typeof server.id!=='string'||!/^[\da-f-]{36}$/.test(server.id)||typeof server.enabled!=='boolean'||!Array.isArray(server.disabledTools)||server.disabledTools.some(name=>typeof name!=='string'))throw new Error()
        return {...validateConfig(server),id:server.id,enabled:server.enabled,disabledTools:server.disabledTools}
      })
    }catch{throw new Error('Could not read protected MCP configuration.')}
  }
  async save(servers:McpServerConfig[]){
    const storage=await this.storage()
    await mkdir(path.dirname(this.file),{recursive:true})
    const temporary=this.file+'.'+randomUUID()+'.tmp'
    try{
      await writeFile(temporary,await storage.encryptStringAsync(JSON.stringify({version:1,servers})),{mode:0o600,flag:'wx'})
      await rename(temporary,this.file)
    }finally{await unlink(temporary).catch(()=>undefined)}
  }
}
