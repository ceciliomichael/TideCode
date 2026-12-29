import type { AiResult } from './ai'

export type McpTransport = 'stdio' | 'streamable-http'
export interface McpServerInput {
  name: string
  type: McpTransport
  command?: string
  args?: string[]
  env?: Record<string,string>
  cwd?: string
  url?: string
  headers?: Record<string,string>
}
export interface McpServerConfig extends McpServerInput {
  id: string
  enabled: boolean
  disabledTools: string[]
}
export interface McpToolInfo {
  name: string
  title?: string
  description: string
  enabled: boolean
}
export interface McpServerView {
  id: string
  name: string
  type: McpTransport
  enabled: boolean
  endpoint: string
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  error?: string
  tools: McpToolInfo[]
}
export interface McpState { servers: McpServerView[] }
export interface McpBridge {
  state(): Promise<AiResult<McpState>>
  edit(id:string): Promise<AiResult<McpServerInput>>
  save(input:McpServerInput,id?:string): Promise<AiResult<McpState>>
  importJson(json:string): Promise<AiResult<McpState>>
  connect(id:string): Promise<AiResult<McpState>>
  disconnect(id:string): Promise<AiResult<McpState>>
  remove(id:string): Promise<AiResult<McpState>>
  refresh(id:string): Promise<AiResult<McpState>>
  toggleTool(id:string,name:string,enabled:boolean): Promise<AiResult<McpState>>
  onChange(receive:(state:McpState)=>void):()=>void
}
