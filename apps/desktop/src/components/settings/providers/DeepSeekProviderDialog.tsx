import { useState } from 'react'
import { deepSeekBaseURL, type CustomProviderInput } from '../../../shared/customProviders'
import { Button } from '../../ui/components/button/Button'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Input } from '../../ui/components/input/Input'
import styles from '../shared/SettingsForm.module.css'
import compactField from '../../../shared/CompactField.module.css'

export function DeepSeekProviderDialog({busy,error,onSave,onClose}:{
  busy:boolean;error:string
  onSave:(input:CustomProviderInput)=>Promise<boolean>;onClose:()=>void
}){
  const [apiKey,setApiKey]=useState('')
  const [attempted,setAttempted]=useState(false)
  const canSave=!busy&&!!apiKey.trim()
  async function save(){
    if(!canSave)return
    setAttempted(true)
    if(await onSave({preset:'deepseek',name:'DeepSeek',baseURL:deepSeekBaseURL,apiKey,discovery:'automatic',models:[]}))onClose()
  }
  return <Dialog open busy={busy} onOpenChange={open=>{if(!open&&!busy)onClose()}} title="Connect DeepSeek" size="sm" actions={<>
    <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
    <Button variant="primary" size="sm" disabled={!canSave} onClick={()=>void save()}>{busy?'Connecting.':'Connect'}</Button>
  </>}>
    <fieldset disabled={busy} className={styles.fields}>
      <label>API key<Input autoFocus variant="outline" className={compactField.field} type="password" aria-label="DeepSeek API key" placeholder="Enter your DeepSeek API key" value={apiKey} onValueChange={setApiKey} autoComplete="off" /></label>
      <p className={styles.note}>Connect using a key from DeepSeek Platform. Models and their capabilities are discovered automatically. Your key is stored securely on this device.</p>
      {attempted&&error&&<p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  </Dialog>
}
