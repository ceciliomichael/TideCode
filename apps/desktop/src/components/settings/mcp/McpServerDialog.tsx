import { useState } from 'react'
import type { McpServerInput, McpTransport } from '../../../shared/mcp'
import { formatLaunchCommand, parseLaunchCommand } from '../../../shared/mcpSetup'
import { Button } from '../../ui/components/button/Button'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Input, Textarea } from '../../ui/components/input/Input'
import { Select } from '../../ui/components/select/Select'
import form from '../shared/SettingsForm.module.css'
import compact from '../../../shared/CompactField.module.css'

type Method=McpTransport|'import'
const methods=[
  {value:'streamable-http',label:'Connect with a URL'},
  {value:'stdio',label:'Run a local server'},
  {value:'import',label:'Paste configuration (JSON)'},
]
const pairsText=(values?:Record<string,string>)=>Object.entries(values??{}).map(([key,value])=>key+'='+value).join('\n')
function parsePairs(text:string){
  return Object.fromEntries(text.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
    const separator=line.indexOf('=')
    if(separator<=0)throw new Error('Use one NAME=value entry per line.')
    return [line.slice(0,separator).trim(),line.slice(separator+1)]
  }))
}
function editedPairs(text:string,initial?:Record<string,string>){
  return text===pairsText(initial)?initial??{}:parsePairs(text)
}

export function McpServerDialog({initial,busy,error,onClose,onSave,onImport}:{
  initial?:McpServerInput; busy:boolean; error:string; onClose:()=>void
  onSave:(input:McpServerInput)=>Promise<boolean>; onImport:(json:string)=>Promise<boolean>
}){
  const initialToken=Object.entries(initial?.headers??{}).find(([key,value])=>key.toLowerCase()==='authorization'&&/^Bearer /i.test(value))
  const extraHeaders=Object.fromEntries(Object.entries(initial?.headers??{}).filter(([key])=>key!==initialToken?.[0]))
  const [name,setName]=useState(initial?.name??'')
  const [method,setMethod]=useState<Method>(initial?.type??'streamable-http')
  const [launch,setLaunch]=useState(initial?.command?formatLaunchCommand(initial.command,initial.args):'')
  const [env,setEnv]=useState(pairsText(initial?.env))
  const [cwd,setCwd]=useState(initial?.cwd??'')
  const [url,setUrl]=useState(initial?.url??'')
  const [token,setToken]=useState(initialToken?.[1].slice(7)??'')
  const [headers,setHeaders]=useState(pairsText(extraHeaders))
  const [json,setJson]=useState('')
  const [localError,setLocalError]=useState('')
  const [advanced,setAdvanced]=useState(false)
  const valid=method==='import'?!!json.trim():method==='stdio'?!!launch.trim():!!url.trim()
  async function save(){
    setLocalError('')
    try{
      let ok:boolean
      if(method==='import')ok=await onImport(json)
      else if(method==='stdio'){
        // Preserve exact imported arguments if the displayed command is unchanged.
        const parsed=initial?.command&&launch===formatLaunchCommand(initial.command,initial.args)
          ? {command:initial.command,args:initial.args??[]}:parseLaunchCommand(launch)
        const executable=parsed.command.split(/[\\/]/).at(-1)??'Local server'
        const packageName=/^(?:npx|uvx|bunx)(?:\.cmd|\.exe)?$/i.test(executable)
          ? parsed.args.find(arg=>/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+(?:@[a-z0-9_.-]+)?$/i.test(arg)&&!arg.startsWith('-')):undefined
        const defaultName=(packageName??executable).slice(0,80)
        ok=await onSave({name:name.trim()||defaultName,type:method,...parsed,env:editedPairs(env,initial?.env),cwd})
      }else{
        let parsed:URL
        try{parsed=new URL(url.trim())}catch{throw new Error('Enter a valid server URL, including https:// or http://.')}
        const values={...editedPairs(headers,extraHeaders)}
        if(token.trim()){
          if(Object.keys(values).some(key=>key.toLowerCase()==='authorization'))throw new Error('Use either the access token or an Authorization header, not both.')
          values.Authorization='Bearer '+token.trim()
        }
        ok=await onSave({name:name.trim()||parsed.hostname,type:method,url:url.trim(),headers:values})
      }
      if(ok)onClose()
    }catch(error){setLocalError(error instanceof Error?error.message:'Invalid server configuration.')}
  }
  return <Dialog open busy={busy} onOpenChange={open=>{if(!open&&!busy)onClose()}} size="md" title={initial?'Edit server':'Add server'}
    actions={<><Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="primary" size="sm" disabled={busy||!valid} onClick={()=>void save()}>{busy?'Saving.':method==='import'?'Import servers':initial?'Save changes':'Add server'}</Button></>}>
    <fieldset disabled={busy} className={form.fields}>
      <label>Setup method<Select label="Setup method" variant="outline" className={form.select+' '+form.dialogSelect} options={initial?methods.slice(0,2):methods} value={method} onValueChange={value=>{if(value==='stdio'||value==='streamable-http'||value==='import'){setMethod(value);setAdvanced(false);setLocalError('')}}} /></label>
      {method==='import'?<label>Configuration<Textarea variant="outline" className={compact.multiline} rows={7} spellCheck={false} value={json} onValueChange={setJson} placeholder="Paste the JSON provided by your MCP service" aria-label="MCP configuration JSON" /></label>:<>
        {method==='stdio'?<label>Startup command<Textarea variant="outline" className={compact.multiline} rows={2} value={launch} onValueChange={setLaunch} placeholder="npx -y @example/mcp-server" aria-label="Startup command" spellCheck={false}/></label>
          :<label>Server URL<Input variant="outline" className={compact.field} value={url} onValueChange={setUrl} placeholder="https://example.com/mcp" aria-label="Server URL" autoComplete="off"/></label>}
        <label><span>Name <span className={form.optional}>(optional)</span></span><Input variant="outline" className={compact.field} value={name} onValueChange={setName} placeholder="Automatically named" aria-label="Server name" autoComplete="off"/></label>
        {method==='streamable-http'&&<label><span>Access token <span className={form.optional}>(optional)</span></span><Input type="password" variant="outline" className={compact.field} value={token} onValueChange={setToken} placeholder="Only if required by the server" autoComplete="off" aria-label="Access token"/></label>}
        <Button size="sm" variant="ghost" align="start" aria-expanded={advanced} onClick={()=>setAdvanced(value=>!value)}>{advanced?'Hide advanced options':'Advanced options'}</Button>
        {advanced&&(method==='stdio'?<>
          <label><span>Working directory <span className={form.optional}>(optional)</span></span><Input variant="outline" className={compact.field} value={cwd} onValueChange={setCwd} placeholder="Defaults to home" autoComplete="off"/></label>
          <label>Environment variables<Textarea variant="outline" rows={3} className={compact.multiline} value={env} onValueChange={setEnv} placeholder="API_KEY=your-key" spellCheck={false}/></label>
        </>:<label>Additional HTTP headers<Textarea variant="outline" rows={3} className={compact.multiline} value={headers} onValueChange={setHeaders} placeholder="X-API-Key=your-key" spellCheck={false}/></label>)}
      </>}
      <p className={form.note}>{method==='stdio'?'Paste the startup command from the provider. Only run servers you trust.':method==='import'?'Paste a configuration for one or more servers.':'Paste the URL supplied by your MCP service.'} Connect after adding.</p>
      {(localError||error)&&<p role="alert" className={form.error}>{localError||error}</p>}
    </fieldset>
  </Dialog>
}
