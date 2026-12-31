import path from 'node:path'
import type { McpServerInput } from '../../src/shared/mcp.ts'

function record(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Expected a JSON object.')
  return value as Record<string,unknown>
}
function str(value:unknown,label:string,max=4096) {
  if(typeof value!=='string'||value.length>max||value.includes('\0'))throw new Error('Invalid '+label+'.')
  return value
}
function pairs(value:unknown,label:string) {
  if(value===undefined)return {}
  return Object.fromEntries(Object.entries(record(value)).map(([key,val])=>{
    if(!key||key.length>256||/[\x00-\x1f\x7f=]/.test(key))throw new Error('Invalid '+label+' name.')
    return [key,str(val,label+' value',16384)]
  }))
}
export function validateConfig(value:unknown):McpServerInput {
  const input=record(value)
  const name=str(input.name,'server name',80).trim()
  if(!name||/[\x00-\x1f\x7f]/.test(name))throw new Error('Enter a valid server name.')
  const type=input.type==='http'?'streamable-http':input.type??(input.url?'streamable-http':'stdio')
  if(type==='stdio'){
    const command=str(input.command,'command').trim()
    if(!command||/[\r\n]/.test(command))throw new Error('Enter an executable, not a shell command line.')
    const args=input.args??[]
    if(!Array.isArray(args)||args.length>256)throw new Error('Arguments must be a JSON array of strings.')
    const cwd=input.cwd===undefined||input.cwd===''?undefined:str(input.cwd,'working directory').trim()
    if(cwd&&!path.isAbsolute(cwd))throw new Error('Working directory must be an absolute path.')
    return {name,type,command,args:args.map(arg=>str(arg,'argument',16384)),env:pairs(input.env,'environment variable'),...(cwd?{cwd}:{})}
  }
  if(type!=='streamable-http')throw new Error('Use stdio or Streamable HTTP.')
  let url:URL
  try{url=new URL(str(input.url,'server URL'))}catch{throw new Error('Enter a valid MCP URL.')}
  if(url.username||url.password||url.hash||!['https:','http:'].includes(url.protocol))throw new Error('Use an HTTP(S) URL without embedded credentials or fragments.')
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Remote MCP servers require HTTPS. Local HTTP is supported.')
  const headers=pairs(input.headers,'header')
  for(const [key,val] of Object.entries(headers)){
    if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)||/[\r\n]/.test(val)||/^(host|content-length|connection|transfer-encoding|mcp-session-id|mcp-protocol-version)$/i.test(key))throw new Error('Invalid or reserved HTTP header.')
  }
  return {name,type,url:url.href,headers}
}
export function parseMcpJson(text:unknown):McpServerInput[]{
  if(typeof text!=='string'||Buffer.byteLength(text)>512*1024)throw new Error('Paste a JSON configuration up to 512 KiB.')
  let input:Record<string,unknown>
  try{input=record(JSON.parse(text))}catch{throw new Error('The configuration is not valid JSON.')}
  const map=input.mcpServers??input.servers??(input.command||input.url?undefined:input)
  if(map===undefined)return [validateConfig(input)]
  const entries=Object.entries(record(map))
  if(!entries.length||entries.length>50)throw new Error('Import between 1 and 50 servers.')
  return entries.map(([name,config])=>validateConfig({...record(config),name}))
}
