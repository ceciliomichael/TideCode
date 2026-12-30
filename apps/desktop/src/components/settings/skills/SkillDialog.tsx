import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { Button } from '../../ui/components/button/Button'
import { Input, Textarea } from '../../ui/components/input/Input'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { globalSkillSourceLabels, type SkillDraft } from '../../../shared/skills'
import compact from '../../../shared/CompactField.module.css'
import form from '../shared/SettingsForm.module.css'
import styles from './SkillDialog.module.css'

export function SkillDialog({initial,onClose,onSave,onOpenFolder,busy,error}:{
  initial?:SkillDraft;onClose:()=>void;onSave:(draft:SkillDraft,original?:string)=>Promise<boolean>;
  onOpenFolder:(name:string)=>void;busy:boolean;error:string
}){
  const [name,setName]=useState(initial?.name??'')
  const [description,setDescription]=useState(initial?.description??'')
  const [content,setContent]=useState(initial?.content??'')
  const [validation,setValidation]=useState('')
  const readOnly=!!initial?.source
  async function save(){
    if(readOnly)return
    if(!name.trim()||!description.trim()||!content.trim()){setValidation('Name, description and instructions are required.');return}
    setValidation('')
    if(await onSave({name:name.trim(),description:description.trim(),content,revision:initial?.revision},initial?.name))onClose()
  }
  return <Dialog open size="lg" title={readOnly?'View skill':initial?'Edit skill':'Add skill'} busy={busy}
    description={initial?.source?globalSkillSourceLabels[initial.source]+' · Read-only global skill. Open its original folder to manage it.':initial?'Update SKILL.md. Supporting files remain unchanged.':'Create a reusable instruction pack for Tide.'}
    onOpenChange={open=>{if(!open&&!busy)onClose()}}
    actions={<div className={styles.actions}>
      {initial&&<Button size="sm" variant="outline" leadingIcon={<FolderOpen size={15}/>} onClick={()=>onOpenFolder(initial.id??initial.name)} disabled={busy}>Open folder</Button>}
      <div className={styles.trailing}><Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>{readOnly?'Close':'Cancel'}</Button>
        {!readOnly&&<Button size="sm" variant="primary" onClick={()=>void save()} disabled={busy}>{busy?'Saving…':initial?'Save changes':'Add skill'}</Button>}</div>
    </div>}>
    <fieldset disabled={busy} className={form.fields}>
      <label>Skill name<Input variant="outline" className={compact.field} aria-label="Skill name" value={name} onValueChange={setName} readOnly={!!initial} placeholder="e.g. ui-design" autoFocus={!initial}/></label>
      <label>Description<Textarea variant="outline" className={compact.multiline} aria-label="Skill description" readOnly={readOnly} value={description} onValueChange={setDescription} rows={3} placeholder="When should Tide use this skill?"/></label>
      <label>Instructions<Textarea variant="outline" className={styles.instructions} aria-label="Skill instructions" readOnly={readOnly} value={content} onValueChange={setContent} rows={13} spellCheck={false} placeholder="Describe the workflow, guidance and references in Markdown."/></label>
      {(validation||error)&&<p className={form.error} role="alert">{validation||error}</p>}
    </fieldset>
  </Dialog>
}
