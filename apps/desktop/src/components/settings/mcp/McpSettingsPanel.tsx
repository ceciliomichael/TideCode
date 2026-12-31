import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Pencil, Plus, RefreshCw, Search, Server, Trash2 } from 'lucide-react'
import type { AiResult } from '../../../shared/ai'
import type { McpBridge, McpServerInput, McpServerView, McpState } from '../../../shared/mcp'
import { Badge } from '../../ui/components/badge/Badge'
import { Button, IconButton } from '../../ui/components/button/Button'
import { Card } from '../../ui/components/card/Card'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Input } from '../../ui/components/input/Input'
import { SettingsPanel } from '../shared/SettingsPanel'
import { McpServerDialog } from './McpServerDialog'
import identity from '../../../shared/IdentityCard.module.css'
import compact from '../../../shared/CompactField.module.css'
import catalog from '../models/ModelsSettingsPanel.module.css'
import styles from './McpSettingsPanel.module.css'

function ServerCard({server,busy,act,onEdit,onRemove}:{
  server:McpServerView; busy:boolean; act:(task:(api:McpBridge)=>Promise<AiResult<McpState>>)=>Promise<boolean>
  onEdit:()=>void;onRemove:()=>void
}){
  const [open,setOpen]=useState(false)
  const [query,setQuery]=useState('')
  const [visible,setVisible]=useState(50)
  const connected=server.status==='connected',connecting=server.status==='connecting'
  const enabled=server.tools.filter(tool=>tool.enabled).length
  const tools=server.tools.filter(tool=>(tool.name+' '+(tool.title??'')+' '+tool.description).toLowerCase().includes(query.trim().toLowerCase()))
  return <Card variant="outline" className={styles.server} data-mcp-server={server.id}>
    <div className={styles.header}>
      <div className={identity.identity+' '+styles.identity}>
        <span className={identity.logo} aria-hidden="true"><Server/></span>
        <div className={identity.copy}>
          <h2 className={identity.title}>{server.name}</h2>
          <p className={identity.subtitle}>{server.type==='stdio'?'Local server':'Remote server'} · {server.endpoint}</p>
        </div>
      </div>
      <div className={styles.actions}>
        <Badge tone={connected?'success':connecting?'warning':server.status==='error'?'danger':'neutral'}>{connected?'Connected':connecting?'Connecting':server.status==='error'?'Error':'Disconnected'}</Badge>
        <Button size="sm" className={styles.connection} variant={connected||connecting?'outline':'primary'} disabled={busy&&!connecting} onClick={()=>void act(api=>connected||connecting?api.disconnect(server.id):api.connect(server.id))}>{connected?'Disconnect':connecting?'Cancel':'Connect'}</Button>
      </div>
    </div>
    {server.error&&<p className={styles.error} role="alert">{server.error}</p>}
    <div className={styles.footer}>
      <div className={styles.toolControls}>
        {connected&&<>
          <Button className={styles.disclosure} size="sm" variant="ghost" align="start" aria-expanded={open} onClick={()=>setOpen(value=>!value)} leadingIcon={open?<ChevronUp size={14}/>:<ChevronDown size={14}/>}>
            {open?'Hide tools':'Show tools'} ({server.tools.length})
          </Button>
          <span className={styles.enabledCount}>{enabled}/{server.tools.length} tools enabled</span>
        </>}
      </div>
      <div className={styles.utilities}>
        {connected&&<IconButton label="Refresh tools" title="Refresh tools" size="sm" variant="ghost" disabled={busy} onClick={()=>void act(api=>api.refresh(server.id))}><RefreshCw size={14}/></IconButton>}
        <Button aria-label="Edit server" size="sm" variant="ghost" leadingIcon={<Pencil size={14}/>} disabled={busy} onClick={onEdit}>Edit</Button>
        <Button aria-label="Remove server" size="sm" variant="ghost" leadingIcon={<Trash2 size={14}/>} disabled={busy} onClick={onRemove}>Remove</Button>
      </div>
    </div>
    {connected&&open&&<div className={styles.toolSection}>
      <div className={styles.details}>
        {server.tools.length>12&&<Input aria-label="Search MCP tools" variant="outline" className={compact.field+' '+styles.search} leadingIcon={<Search size={14}/>} value={query} onValueChange={value=>{setQuery(value);setVisible(50)}} placeholder="Search tools"/>}
        {tools.length?<div className={styles.chips} aria-label="Available MCP tools">{tools.slice(0,visible).map(tool=><Button key={tool.name} size="sm" variant={tool.enabled?'primary':'outline'} className={styles.chip} aria-pressed={tool.enabled} title={tool.description||tool.name} aria-label={tool.name} disabled={busy} onClick={()=>void act(api=>api.toggleTool(server.id,tool.name,!tool.enabled))}>{tool.name}</Button>)}</div>:<p className={styles.muted}>{query?'No matching tools.':'No tools returned by this server.'}</p>}
        {tools.length>visible&&<Button size="sm" variant="ghost" onClick={()=>setVisible(value=>value+50)}>Show more ({tools.length-visible})</Button>}
      </div>
    </div>}
  </Card>
}

export function McpSettingsPanel(){
  const [state,setState]=useState<McpState>()
  const [search,setSearch]=useState('')
  const [error,setError]=useState('')
  const [dialog,setDialog]=useState<{mode:'add'|'edit';id?:string;input?:McpServerInput}>()
  const [removing,setRemoving]=useState<McpServerView>()
  const [busy,setBusy]=useState<Record<string,number>>({})
  const revision=useRef(0)
  const mounted=useRef(true)
  useEffect(()=>{
    mounted.current=true
    const api=window.tidecodeMcp
    if(!api){setError('MCP is unavailable. Restart TideCode to load the desktop integration.');return}
    const initial=revision.current
    const unsubscribe=api.onChange(value=>{revision.current++;setState(value)})
    void api.state().then(result=>{
      if(!mounted.current)return
      if(result.ok){if(revision.current===initial)setState(result.value)}
      else setError(result.message)
    }).catch(()=>{if(mounted.current)setError('Could not load MCP settings.')})
    return ()=>{mounted.current=false;unsubscribe()}
  },[])
  async function act(key:string,work:(api:McpBridge)=>Promise<AiResult<McpState>>){
    const api=window.tidecodeMcp
    if(!api)return false
    setBusy(old=>({...old,[key]:(old[key]??0)+1}));setError('')
    const before=revision.current
    try{
      const result=await work(api)
      if(!mounted.current)return false
      if(!result.ok){setError(result.message);return false}
      if(revision.current===before)setState(result.value)
      return true
    }catch{if(mounted.current)setError('The MCP operation could not complete.');return false}
    finally{if(mounted.current)setBusy(old=>({...old,[key]:Math.max(0,(old[key]??1)-1)}))}
  }
  async function edit(server:McpServerView){
    setError('')
    try{
      const result=await window.tidecodeMcp?.edit(server.id)
      if(result?.ok)setDialog({mode:'edit',id:server.id,input:result.value})
      else setError(result?.message??'Could not load server configuration.')
    }catch{setError('Could not load server configuration.')}
  }
  const needle=search.trim().toLowerCase()
  const filtered=state?.servers.filter(server=>[server.name,server.endpoint,server.type==='stdio'?'local server':'remote server',server.status].join(' ').toLowerCase().includes(needle))??[]
  const empty=!!state&&!filtered.length
  return <SettingsPanel className={empty?catalog.panel:undefined}>
    <div className={empty?catalog.catalog:styles.page}>
      <div className={styles.toolbar}>
        <Input variant="outline" className={compact.field} type="text" placeholder="Search servers" aria-label="Search servers" leadingIcon={<Search size={16}/>} value={search} onValueChange={setSearch}/>
        <Button variant="outline" size="sm" leadingIcon={<Plus size={14} aria-hidden="true"/>} onClick={()=>{setError('');setDialog({mode:'add'})}}>Add server</Button>
      </div>
      {error&&!dialog&&!removing&&<p role="alert" className={styles.error}>{error}</p>}
      {state?filtered.length?filtered.map(server=><ServerCard key={server.id} server={server} busy={!!busy[server.id]}
        act={work=>act(server.id,work)} onEdit={()=>void edit(server)} onRemove={()=>{setError('');setRemoving(server)}} />)
        :<Card variant="outline" className={catalog.list} data-mcp-empty role="region" aria-label="MCP catalog"><div className={catalog.emptyState+' '+styles.emptyState}><h3>{state.servers.length?'No matching servers':'No MCP servers'}</h3><p>{state.servers.length?'Try a different search.':'Add a server to give Tide access to more tools.'}</p></div></Card>
        :!error&&<p role="status" className={styles.muted}>Loading MCP servers…</p>}
    </div>
    {dialog&&<McpServerDialog initial={dialog.input} busy={!!busy.dialog} error={error} onClose={()=>{setError('');setDialog(undefined)}}
      onSave={input=>act('dialog',api=>api.save(input,dialog.id))} onImport={json=>act('dialog',api=>api.importJson(json))}/>}
    {removing&&<Dialog open role="alertdialog" title="Remove MCP server?" description={'Disconnect and remove '+removing.name+'. This does not delete existing chat history.'} size="sm" busy={!!busy[removing.id]} onOpenChange={open=>{if(!open&&!busy[removing.id])setRemoving(undefined)}}
      actions={<><Button size="sm" variant="ghost" disabled={!!busy[removing.id]} onClick={()=>setRemoving(undefined)}>Cancel</Button><Button size="sm" variant="destructive" disabled={!!busy[removing.id]} onClick={async()=>{if(await act(removing.id,api=>api.remove(removing.id)))setRemoving(undefined)}}>Remove server</Button></>}>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
    </Dialog>}
  </SettingsPanel>
}
