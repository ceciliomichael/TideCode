import { isJavaScriptCodeMode } from '../../src/shared/codeModeLanguage.ts'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { codeModeToolCall } from '../../src/shared/pythonToolExamples.ts'
import { mcpFunctionName, pythonMcpAccess, maxMcpFunctionNameLength } from '../../src/shared/mcpNames.ts'
import path from 'node:path'
import { homedir } from 'node:os'
import type { Client, Tool, Transport } from '@modelcontextprotocol/client'
import type { McpServerConfig, McpServerInput, McpState } from '../../src/shared/mcp.ts'
import { parseMcpJson, validateConfig } from './configuration.ts'
import { ImageRead, maxImageBytes } from '../ai/codeMode/imageRead.ts'
import type { McpConfigStore } from './store.ts'

const timeout=30_000
const maximumTools=2000
type Session={client:Client;transport:Transport;tools:Tool[];catalog:Map<string,{tool:Tool;contract:McpContract}>;controller:AbortController;connected:boolean;refreshing?:Promise<void>;refreshAgain?:boolean}
const slug=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')||'tool'
export interface McpContract {
  name:string; category:'mcp'; description:string; server:string; tool:string
  inputSchema:Record<string,unknown>; outputSchema?:Record<string,unknown>; example:{code:string}; searchText:string
}
function sampleRequired(schema:unknown,depth=0):unknown{
  if(!schema||typeof schema!=='object'||Array.isArray(schema)||depth>3)return '<value>'
  const value=schema as Record<string,unknown>
  if(Object.hasOwn(value,'const'))return value.const
  if(Array.isArray(value.enum)&&value.enum.length)return value.enum[0]
  if(value.type==='object'||value.properties){
    const properties=value.properties as Record<string,unknown>|undefined
    return Object.fromEntries((Array.isArray(value.required)?value.required:[]).filter((name):name is string=>typeof name==='string').slice(0,30).map(name=>[name,sampleRequired(properties?.[name],depth+1)]))
  }
  if(value.type==='array')return []
  if(value.type==='integer'||value.type==='number')return 0
  if(value.type==='boolean')return false
  if(value.type==='null')return null
  return '<value>'
}
function contractFor(server:McpServerConfig,tool:Tool):McpContract {
  const name=mcpFunctionName(server.name,tool.name)
  if(name.length>maxMcpFunctionNameLength)throw new Error('MCP function name is too long.')
  const sample=sampleRequired(tool.inputSchema)
  const args=sample&&typeof sample==='object'&&!Array.isArray(sample)?sample as Record<string,unknown>:{}
  return {name,category:'mcp',description:(tool.description??tool.title??tool.name).slice(0,1800),server:server.name,tool:tool.name,
    inputSchema:tool.inputSchema,...(tool.outputSchema?{outputSchema:tool.outputSchema}:{}),
    searchText:[tool.title??'',...Object.entries(tool.inputSchema.properties??{}).map(([key,value])=>key+' '+(value&&typeof value==='object'&&'description' in value&&typeof value.description==='string'?value.description.slice(0,160):''))].join(' ').slice(0,2000),
    example:{code:codeModeToolCall(isJavaScriptCodeMode()?name:pythonMcpAccess(server.name,tool.name),args)}}
}

export class McpManager {
  private configs:McpServerConfig[]=[]
  private sessions=new Map<string,Session>()
  private errors=new Map<string,string>()
  private listeners=new Set<(state:McpState)=>void>()
  private loading?:Promise<void>
  private serial=Promise.resolve()
  private closed=false
  private store:McpConfigStore
  constructor(store:McpConfigStore){this.store=store}
  async ready(){this.loading??=this.store.load().then(configs=>{this.configs=configs});await this.loading}
  private change(action:()=>Promise<void>){
    // Serialize configuration edits; connection work is not a persistence lock.
    const operation=this.serial.then(async()=>{await this.ready();if(this.closed)throw new Error('MCP is shutting down.');await action()})
    this.serial=operation.catch(()=>undefined)
    return operation
  }
  private find(id:string){const config=this.configs.find(item=>item.id===id);if(!config)throw new Error('MCP server not found.');return config}
  private async publish(configs:McpServerConfig[]){await this.store.save(configs);this.configs=configs;this.emit()}
  state():McpState {
    return {servers:this.configs.map(config=>{
      const session=this.sessions.get(config.id),error=this.errors.get(config.id)
      return {id:config.id,name:config.name,type:config.type,enabled:config.enabled,endpoint:config.type==='stdio'?path.basename(config.command!):new URL(config.url!).host,status:!config.enabled?'disconnected':session?(session.connected?'connected':'connecting'):error?'error':'disconnected',error,
        tools:(session?.tools??[]).map(tool=>({name:tool.name,title:tool.title,description:(tool.description??'').slice(0,600),enabled:!config.disabledTools.includes(tool.name)}))}
    })}
  }
  subscribe(listener:(state:McpState)=>void){this.listeners.add(listener);return ()=>this.listeners.delete(listener)}
  private emit(){if(!this.listeners.size)return;const state=this.state();for(const listener of this.listeners)try{listener(state)}catch{/* UI observation cannot interrupt a connection. */}}
  async edit(id:string):Promise<McpServerInput>{await this.ready();const {id:_id,enabled:_enabled,disabledTools:_disabled,...input}=this.find(id);return input}
  async save(raw:unknown,id?:string){
    const input=validateConfig(raw)
    await this.change(async()=>{
      const old=id?this.find(id):undefined
      if(this.configs.some(item=>item.id!==id&&item.name.toLowerCase()===input.name.toLowerCase()))throw new Error('A server with that name already exists.')
      if(!old&&this.configs.length>=50)throw new Error('At most 50 MCP servers can be configured.')
      const config={...input,id:old?.id??randomUUID(),enabled:false,disabledTools:old?.disabledTools??[]}
      await this.publish(old?this.configs.map(item=>item.id===id?config:item):[...this.configs,config])
      if(old){await this.closeSession(old.id);await this.opening.get(old.id)}
      this.errors.delete(config.id);this.emit()
    })
  }
  async importJson(json:unknown){
    const inputs=parseMcpJson(json)
    await this.change(async()=>{
      if(this.configs.length+inputs.length>50)throw new Error('At most 50 MCP servers can be configured.')
      const names=[...this.configs.map(i=>i.name),...inputs.map(i=>i.name)].map(name=>name.toLowerCase())
      if(new Set(names).size!==names.length)throw new Error('Duplicate server names. Rename existing or imported entries first.')
      await this.publish([...this.configs,...inputs.map(input=>({...input,id:randomUUID(),enabled:false,disabledTools:[]}))])
    })
  }
  async toggle(id:string,name:string,enabled:boolean){
    await this.change(async()=>{
      const config=this.find(id)
      if(!this.sessions.get(id)?.tools.some(tool=>tool.name===name))throw new Error('MCP tool not found.')
      const disabled=new Set(config.disabledTools)
      if(enabled)disabled.delete(name);else disabled.add(name)
      await this.publish(this.configs.map(item=>item.id===id?{...item,disabledTools:[...disabled]}:item))
    })
  }
  async connect(id:string){
    await this.change(async()=>{
      const config=this.find(id)
      if(!config.enabled)await this.publish(this.configs.map(item=>item.id===id?{...item,enabled:true}:item))
    })
    await this.open(id)
  }
  async disconnect(id:string){
    await this.change(async()=>{
      this.find(id)
      await this.publish(this.configs.map(item=>item.id===id?{...item,enabled:false}:item))
      await this.closeSession(id);await this.opening.get(id);this.errors.delete(id);this.emit()
    })
  }
  async remove(id:string){
    await this.change(async()=>{
      this.find(id);await this.publish(this.configs.filter(item=>item.id!==id))
      await this.closeSession(id);await this.opening.get(id);this.errors.delete(id);this.emit()
    })
  }
  private opening=new Map<string,Promise<void>>()
  private open(id:string){
    const existing=this.opening.get(id)
    if(existing)return existing
    const task=this.openSession(id).finally(()=>{if(this.opening.get(id)===task)this.opening.delete(id)})
    this.opening.set(id,task)
    return task
  }
  private async openSession(id:string){
    if(this.closed||this.sessions.has(id))return
    const config=this.configs.find(item=>item.id===id&&item.enabled)
    if(!config)return
    this.errors.delete(id)
    let session:Session|undefined
    try{
      const {Client,StreamableHTTPClientTransport}=await import('@modelcontextprotocol/client')
      const transport=config.type==='stdio'
        ? new (await import('@modelcontextprotocol/client/stdio')).StdioClientTransport({command:config.command!,args:config.args,cwd:config.cwd??homedir(),env:config.env,stderr:'ignore',maxBufferSize:4*1024*1024})
        : new StreamableHTTPClientTransport(new URL(config.url!),{requestInit:{headers:config.headers,redirect:'error'},redirectPolicy:'same-origin'})
      if(this.closed||this.configs.find(item=>item.id===id&&item.enabled)!==config)return
      const client=new Client({name:'TideCode',version:'2.0.0'},{
        listMaxPages:100,
        ...(config.type==='streamable-http'?{versionNegotiation:{mode:'auto' as const}}:{}),
        listChanged:{tools:{autoRefresh:false,onChanged:()=>{
          if(!session||this.sessions.get(id)!==session)return
          if(!session.connected||session.refreshing){session.refreshAgain=true;return}
          void this.refresh(id).catch(()=>undefined)
        }}},
      })
      session={client,transport,tools:[],catalog:new Map(),controller:new AbortController(),connected:false}
      const current=session
      this.sessions.set(id,current);this.emit()
      client.onclose=()=>{
        if(this.sessions.get(id)!==current)return
        this.sessions.delete(id);current.controller.abort()
        this.errors.set(id,'Server disconnected. Connect again to restore its tools.');this.emit()
      }
      await client.connect(transport,{signal:current.controller.signal,timeout})
      await this.loadTools(id,current)
      if(this.sessions.get(id)!==current)return
      current.connected=true
      this.emit()
      if(current.refreshAgain){current.refreshAgain=false;await this.refresh(id)}
    }catch(error){
      if(session&&this.sessions.get(id)!==session)return
      const configNow=this.configs.find(item=>item.id===id&&item.enabled)
      if(!configNow||this.closed)return
      await this.closeSession(id)
      // SDK/remote errors may embed credentials, URLs or response bodies.
      const message=error instanceof Error?error.message:''
      this.errors.set(id,/401|unauthorized|authentication/i.test(message)?'Authentication required. Check the server credentials in Edit.':/ENOENT/i.test(message)?'Executable not found. Check the command and PATH.':/timeout|timed out/i.test(message)?'The server did not respond in time. Check the command or URL.':/catalog|pagination|too many/i.test(message)?'The server returned an unsupported or oversized tool catalog.':'Could not connect or list tools. Check the server configuration.')
      this.emit()
    }
  }
  private async loadTools(id:string,session:Session){
    const tools:Tool[]=[],cursors=new Set<string>(),names=new Set<string>()
    let cursor:string|undefined
    do{
      const result=await session.client.listTools(cursor?{cursor}:undefined,{signal:session.controller.signal,timeout,cacheMode:'bypass'})
      for(const tool of result.tools){
        if(names.has(tool.name))throw new Error('Duplicate MCP tool name.')
        names.add(tool.name);tools.push(tool)
        if(tools.length>maximumTools)throw new Error('Too many MCP tools.')
      }
      cursor=result.nextCursor
      if(cursor){if(cursors.has(cursor)||cursors.size>=100)throw new Error('Invalid MCP pagination.');cursors.add(cursor)}
    }while(cursor)
    const bytes=Buffer.byteLength(JSON.stringify(tools))
    if(bytes>4*1024*1024)throw new Error('MCP tool catalog exceeds the supported size.')
    if(this.sessions.get(id)===session){
      const config=this.find(id)
      session.tools=tools
      session.catalog=new Map(tools.map(tool=>{const contract=contractFor(config,tool);return [contract.name,{tool,contract}]}))
      if(session.catalog.size!==tools.length)throw new Error('MCP tool names collide.')
    }
  }
  async refresh(id:string){
    const session=this.sessions.get(id)
    if(!session?.connected)throw new Error('Connect the MCP server first.')
    if(session.refreshing)return session.refreshing
    session.refreshing=(async()=>{
      try{await this.loadTools(id,session);if(this.sessions.get(id)===session){this.errors.delete(id);this.emit()}}
      catch{if(this.sessions.get(id)===session){session.tools=[];session.catalog.clear();this.errors.set(id,'Tool refresh failed. Refresh again or reconnect.');this.emit()}throw new Error('Could not refresh MCP tools.')}
      finally{
        session.refreshing=undefined
        if(session.refreshAgain&&this.sessions.get(id)===session){session.refreshAgain=false;queueMicrotask(()=>void this.refresh(id).catch(()=>undefined))}
      }
    })()
    return session.refreshing
  }
  private async closeSession(id:string){
    const session=this.sessions.get(id)
    if(!session)return
    this.sessions.delete(id)
    session.controller.abort()
    // End the legacy HTTP session where supported before closing transport.
    if('terminateSession' in session.transport&&typeof session.transport.terminateSession==='function'){
      let timer:ReturnType<typeof setTimeout>|undefined
      try{await Promise.race([session.transport.terminateSession(),new Promise(resolve=>{timer=setTimeout(resolve,2000)})])}catch{/* Stateless or already closed. */}
      finally{clearTimeout(timer)}
    }
    try{await session.client.close()}catch{/* Transport already closed. */}
  }
  async autoConnect(){
    await this.ready()
    const ids=this.configs.filter(config=>config.enabled).map(config=>config.id)
    for(let index=0;index<ids.length&&!this.closed;index+=3)await Promise.all(ids.slice(index,index+3).map(id=>this.open(id)))
  }
  async close(){this.closed=true;await this.serial;await Promise.all([...this.sessions.keys()].map(id=>this.closeSession(id)));await Promise.allSettled([...this.opening.values()])}
  contracts():McpContract[]{
    return this.configs.flatMap(config=>{
      const session=this.sessions.get(config.id)
      return config.enabled&&session?.connected?[...session.catalog.values()].filter(entry=>!config.disabledTools.includes(entry.tool.name)).map(entry=>entry.contract):[]
    })
  }
  private resolve(name:string){
    for(const config of this.configs){
      const session=this.sessions.get(config.id)
      if(!config.enabled||!session?.connected)continue
      const entry=session.catalog.get(name)
      if(entry&&!config.disabledTools.includes(entry.tool.name))return {config,session,...entry}
    }
    throw new Error('MCP function is disconnected, disabled or unavailable. Use tools.discover to find enabled functions.')
  }
  describe(name:string){return this.resolve(name).contract}
  prepare(name:string,args:Record<string,unknown>){
    const binding=this.resolve(name)
    return {contract:binding.contract,run:(signal:AbortSignal)=>this.call(name,args,signal,binding)}
  }
  async call(name:string,args:Record<string,unknown>,signal:AbortSignal,expected?:ReturnType<McpManager['resolve']>){
    const {session,tool,contract}=this.resolve(name)
    if(expected&&(expected.session!==session||JSON.stringify(expected.tool)!==JSON.stringify(tool)))throw new Error('MCP tool changed after approval. Discover it again.')
    const combined=AbortSignal.any([signal,session.controller.signal])
    combined.throwIfAborted()
    const result=await session.client.callTool({name:tool.name,arguments:args},{signal:combined,timeout:60_000,toolDefinition:tool})
    combined.throwIfAborted()
    // Never send opaque base64 media or huge payloads into QuickJS/history.
    if(!('content' in result))return {kind:'mcp',status:'error',message:'The server requested additional input, which is not supported.'}
    const value:{kind:'mcp';status:'ok'|'error';content:string[];structuredContent?:unknown;images?:ImageRead[];limited?:boolean}={kind:'mcp',status:result.isError?'error':'ok',content:[]}
    // Prefer the structured value once; many MCP servers repeat it as text.
    // Retain nonduplicate text and explicit limits. Never remove the only copy.
    if(result.structuredContent!==undefined){
      if(Buffer.byteLength(JSON.stringify({...value,structuredContent:result.structuredContent}))<=12000)value.structuredContent=result.structuredContent
      else value.limited=true
    }
    const duplicateText=(text:string)=>{
      if(value.structuredContent===undefined||text.length>24000)return false
      try{return isDeepStrictEqual(JSON.parse(text),value.structuredContent)}catch{return false}
    }
    let imageBytes=0
    const append=(text:string)=>{
      const available=12000-Buffer.byteLength(JSON.stringify(value))-4
      if(available<=0){value.limited=true;return}
      if(Buffer.byteLength(JSON.stringify(text))<=available){value.content.push(text);return}
      // Preserve a useful literal prefix, without truncating in the middle of a
      // surrogate pair or claiming the complete response was delivered.
      let lo=0,hi=Math.min(text.length,available)
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(Buffer.byteLength(JSON.stringify(text.slice(0,mid)))<=available)lo=mid;else hi=mid-1}
      if(lo&&/[\uD800-\uDBFF]/.test(text[lo-1]))lo--
      if(lo)value.content.push(text.slice(0,lo))
      value.limited=true
    }
    for(const item of (result.content??[]).slice(0,128)){
      if(item.type==='image'){
        const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}
        const ext=extensions[item.mimeType]
        try{
          if(!ext||item.data.length>Math.ceil(maxImageBytes*4/3)+4||(value.images?.length??0)>=4)throw new Error()
          const bytes=Buffer.from(item.data,'base64')
          if(imageBytes+bytes.length>maxImageBytes)throw new Error()
          const image=new ImageRead('mcp/'+slug(contract.server).slice(0,80)+'/'+slug(tool.name).slice(0,80)+'-'+((value.images?.length??0)+1)+'.'+ext,bytes,item.mimeType)
          imageBytes+=bytes.length
          ;(value.images??=[]).push(image)
          append('[Image returned: '+image.metadata.path+']')
        }catch{append('[Unsupported or oversized MCP image omitted]');value.limited=true}
      }else if(item.type==='text'){if(!duplicateText(item.text))append(item.text)}
      else if(item.type==='resource'&&'text' in item.resource)append(item.resource.text)
      else if(item.type==='resource_link')append('[Resource: '+item.uri+']')
      else append('[MCP '+item.type+' content omitted]')
    }
    if((result.content?.length??0)>128)value.limited=true
    return value
  }
}
