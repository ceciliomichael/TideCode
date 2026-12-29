import { useState } from 'react'
import type { CustomProvider, CustomProviderInput } from '../../../shared/customProviders'
import { Button } from '../../ui/components/button/Button'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Input } from '../../ui/components/input/Input'
import styles from '../shared/SettingsForm.module.css'
import compactField from '../../../shared/CompactField.module.css'

export function DeepSeekProviderDialog({existing,busy,error,onSave,onClose}:{
  existing?:CustomProvider;busy:boolean;error:string
  onSave:(input:CustomProviderInput)=>Promise<boolean>;onClose:()=>void
}){
  const [apiKey,setApiKey]=useState('')
  const [attempted,setAttempted]=useState(false)
  const canSave=!busy&&(!!apiKey.trim()||!!existing?.hasApiKey)
  async function save(){
    if(!canSave)return
    setAttempted(true)
    if(await onSave({id:existing?.id,preset:'deepseek',name:'DeepSeek',baseURL:'https://api.deepseek.com',apiKey,discovery:'automatic',models:[]}))onClose()
  }
  return <Dialog open busy={busy} onOpenChange={open=>{if(!open&&!busy)onClose()}} title={existing?'Edit DeepSeek connection':'Connect DeepSeek'} size="sm" actions={<>
    <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
    <Button variant="primary" size="sm" disabled={!canSave} onClick={()=>void save()}>{busy?'Connecting.':existing?'Save changes':'Connect'}</Button>
  </>}>
    <fieldset disabled={busy} className={styles.fields}>
      <label>API key<Input autoFocus variant="outline" className={compactField.field} type="password" aria-label="DeepSeek API key" placeholder={existing?.hasApiKey?'Leave blank to keep saved key':'Enter your DeepSeek API key'} value={apiKey} onValueChange={setApiKey} autoComplete="off" /></label>
      <p className={styles.note}>Connect using a key from DeepSeek Platform. Models and their capabilities are discovered automatically. Your key is stored securely on this device.</p>
      {attempted&&error&&<p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  </Dialog>
}
