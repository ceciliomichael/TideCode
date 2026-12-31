import { useEffect, useState } from 'react'
import { BookOpen, Eye, FolderOpen, Plus, Search, Settings2, Upload } from 'lucide-react'
import { Button, IconButton } from '../../ui/components/button/Button'
import { Checkbox } from '../../ui/components/checkbox/Checkbox'
import { Card } from '../../ui/components/card/Card'
import { Input } from '../../ui/components/input/Input'
import { Tooltip } from '../../ui/components/tooltip/Tooltip'
import { SettingsPanel } from '../shared/SettingsPanel'
import { SkillDialog } from './SkillDialog'
import { globalSkillSourceLabels, type SkillDraft, type SkillsState } from '../../../shared/skills'
import type { AiResult } from '../../../shared/ai'
import compact from '../../../shared/CompactField.module.css'
import catalog from '../models/ModelsSettingsPanel.module.css'
import styles from './SkillsSettingsPanel.module.css'

export function SkillsSettingsPanel(){
  const api=window.tidecodeSkills
  const [state,setState]=useState<SkillsState>()
  const [query,setQuery]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [dialog,setDialog]=useState<{initial?:SkillDraft}|null>(null)
  useEffect(()=>{
    let current=true
    void api?.state().then(result=>{if(current){if(result.ok)setState(result.value);else setError(result.message)}}).catch(()=>{if(current)setError('Could not load skills.')})
    return()=>{current=false}
  },[api])
  async function update(run:()=>Promise<AiResult<SkillsState>>){
    if(busy)return false
    setBusy(true);setError('')
    try{const result=await run();if(result.ok){setState(result.value);return true}setError(result.message);return false}
    catch{setError('Could not update skills.');return false}
    finally{setBusy(false)}
  }
  async function openFolder(name?:string){
    setError('')
    try{const result=await api?.openFolder(name);if(result&&!result.ok){setError(result.message);return}const refreshed=await api?.state();if(refreshed?.ok)setState(refreshed.value)}
    catch{setError('Could not open the skill folder.')}
  }
  async function edit(name:string){
    if(!api||busy)return
    setError('');setBusy(true)
    try{const result=await api.detail(name);if(result.ok)setDialog({initial:result.value});else setError(result.message)}
    catch{setError('Could not open skill.')}
    finally{setBusy(false)}
  }
  const pending=!!api&&!state&&!error
  const skills=state?.skills??[]
  const sourceLabel=(skill:SkillsState['skills'][number])=>skill.source?globalSkillSourceLabels[skill.source]:'TideCode V2'
  const filtered=skills.filter(skill=>(skill.name+' '+skill.description+' '+sourceLabel(skill)+' '+(skill.sourcePath??'')).toLowerCase().includes(query.trim().toLowerCase()))
  // Refresh only on Settings focus, without a background watcher/polling loop.
  useEffect(()=>{
    if(!api||busy||dialog)return
    let current=true
    const refresh=()=>void api.state().then(result=>{if(current&&result.ok)setState(result.value)}).catch(()=>undefined)
    window.addEventListener('focus',refresh)
    return()=>{current=false;window.removeEventListener('focus',refresh)}
  },[api,busy,dialog])
  return <SettingsPanel className={catalog.panel}>
    <div className={catalog.catalog}>
      <div className={catalog.toolbar}>
        <Input variant="outline" className={compact.field} aria-label="Search skills" placeholder="Search skills" leadingIcon={<Search size={16}/>} value={query} onValueChange={setQuery}/>
        <div className={styles.toolbarActions}>
          <span className={catalog.count} data-pending={pending||undefined}>{skills.filter(skill=>skill.enabled).length} enabled</span>
          <Tooltip content="Open skills folder"><IconButton label="Open skills folder" size="sm" variant="ghost" disabled={!api||busy} onClick={()=>void openFolder()}><FolderOpen size={17}/></IconButton></Tooltip>
          <Button size="sm" variant="outline" leadingIcon={<Upload size={14}/>} disabled={!api||busy} onClick={()=>{if(api)void update(()=>api.importFolder())}}>Import folder</Button>
          <Button size="sm" variant="primary" leadingIcon={<Plus size={14}/>} disabled={!api||busy} onClick={()=>{setError('');setDialog({})}}>Add skill</Button>
        </div>
      </div>
      <Card variant="outline" className={catalog.list} role="region" aria-label="Skill catalog" aria-busy={pending}>
        {filtered.length?<><div className={catalog.columns+' '+styles.columns}><span>Skill</span><span aria-hidden="true"/><span>Enabled</span></div>
          {filtered.map(skill=>{
            const id=skill.id??skill.name
            const accessibleName=skill.source?skill.name+' from '+sourceLabel(skill)+(skill.sourcePath!==skill.name?' ('+skill.sourcePath+')':''):skill.name
            return <div key={id} className={catalog.row+' '+styles.columns} data-skill-row data-skill-id={id} data-disabled={busy||undefined} onClick={event=>{
              if(!api||busy||!(event.target instanceof Element)||event.target.closest('label,input,button,a'))return
              void update(()=>api.toggle(id,!skill.enabled))
            }}>
              <div className={catalog.identity}><span className={catalog.logo} aria-hidden="true"><BookOpen/></span>
                <div className={catalog.copy}><h3>{skill.name}</h3><p>{sourceLabel(skill)}{' · '}{skill.sourcePath&&skill.sourcePath!==skill.name?skill.sourcePath+' · ':''}{skill.description}</p></div>
              </div>
              <div className={styles.rowActions}>
                <Tooltip content="Open skill folder"><IconButton size="sm" variant="ghost" label={'Open folder for '+accessibleName} disabled={busy} onClick={()=>void openFolder(id)}><FolderOpen size={15}/></IconButton></Tooltip>
                <Tooltip content={skill.source?'View skill':'Edit skill'}><IconButton size="sm" variant="ghost" label={(skill.source?'View ':'Edit ')+accessibleName} disabled={busy} onClick={()=>void edit(id)}>{skill.source?<Eye size={14}/>:<Settings2 size={14}/>}</IconButton></Tooltip>
              </div>
              <div className={catalog.picker}><Checkbox label="" aria-label={'Enable '+accessibleName} checked={skill.enabled} disabled={busy} onCheckedChange={enabled=>{if(api)void update(()=>api.toggle(id,enabled))}}/></div>
            </div>
          })}</>:(!api||state)&&<div className={catalog.emptyState}>
            <h3>{!api?'Skills are unavailable':skills.length?'No matching skills':'No skills yet'}</h3>
            <p>{skills.length?'Try a different search.':'Add a skill or import a folder containing SKILL.md.'}</p>
          </div>}
      </Card>
      {!dialog&&error&&<p className={styles.error} role="alert">{error}</p>}
      {!!state?.problems.length&&<details className={styles.problems}><summary>{state.problems.length} skill folder{state.problems.length===1?' needs':'s need'} attention</summary><ul>{state.problems.map(problem=><li key={problem}>{problem}</li>)}</ul></details>}
    </div>
    {dialog&&<SkillDialog initial={dialog.initial} busy={busy} error={error} onClose={()=>{setDialog(null);setError('')}} onOpenFolder={name=>void openFolder(name)} onSave={(draft,original)=>api?update(()=>api.save(draft,original)):Promise.resolve(false)}/>}
  </SettingsPanel>
}
