import type { McpServerConfig } from '../../src/shared/mcp.ts'
import { validateConfig } from './configuration.ts'
import { readProtectedProfileFile, writeProtectedProfileFile } from '../projects/profileStorage.ts'

export interface McpConfigStore {
  load():Promise<McpServerConfig[]>
  save(servers:McpServerConfig[]):Promise<void>
}

export class EncryptedMcpStore implements McpConfigStore {
  constructor(private readonly home:string){}
  private async storage(){
    const {safeStorage}=await import('electron')
    if(!await safeStorage.isAsyncEncryptionAvailable()||(process.platform==='linux'&&safeStorage.getSelectedStorageBackend()==='basic_text'))throw new Error('Secure MCP configuration storage is unavailable.')
    return safeStorage
  }
  async load(){
    let bytes:Buffer
    try{
      const saved=await readProtectedProfileFile(this.home,'mcp.enc')
      if(saved===null)return []
      bytes=saved
    }catch(error){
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
    await writeProtectedProfileFile(this.home,'mcp.enc',await storage.encryptStringAsync(JSON.stringify({version:1,servers})))
  }
}
