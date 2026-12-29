import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, GitCommitHorizontal } from 'lucide-react'
import { formatReasoningEffort, type AiTaskModelSelection } from '../../../shared/ai'
import { ChatModelList, type ChatModelOption } from '../../chat/ChatModelPicker'
import { Button } from '../../ui/components/button/Button'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Popover } from '../../ui/components/popover/Popover'
import { Select } from '../../ui/components/select/Select'
import type { SettingsPageProps } from '../general/GeneralSettingsPanel'
import { SettingsPanel, SettingsSection } from '../shared/SettingsPanel'
import fields from '../shared/SettingsForm.module.css'
import identity from '../../../shared/IdentityCard.module.css'
import styles from './ConfigurationsSettingsPanel.module.css'

interface TaskModelOption extends ChatModelOption {
  profileId: string
  id: string
}

function selectionKey(selection: AiTaskModelSelection | null) {
  return selection ? JSON.stringify([selection.profileId, selection.modelId]) : ''
}

function TaskSetupDialog({ models, initial, onClose, onSave }: {
  models: TaskModelOption[]
  initial: AiTaskModelSelection | null
  onClose: () => void
  onSave: (selection: AiTaskModelSelection | null) => void
}) {
  const [value, setValue] = useState(selectionKey(initial))
  const [effort, setEffort] = useState(initial?.effort ?? '')
  const [pickerOpen, setPickerOpen] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const [pickerWidth, setPickerWidth] = useState(360)
  useLayoutEffect(() => {
    const element = picker.current
    if (!element) return
    const measure = () => setPickerWidth(element.getBoundingClientRect().width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const selected = models.find(model => model.value === value)
  const resolvedEffort = selected?.efforts.includes(effort) ? effort : selected?.defaultEffort ?? ''
  const supportsReasoning = !!selected?.efforts.length
  const canSave = !!selected || (!value && !!initial)
  const save = () => {
    if (selected) onSave({ profileId: selected.profileId, modelId: selected.id, effort: resolvedEffort })
    else if (!value && initial) onSave(null)
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose() }} title="Git commit and pull request" size="md" className={styles.setupDialog}
    actions={<Button variant="primary" size="sm" disabled={!canSave} onClick={save}>Save</Button>}>
    <fieldset className={fields.fields}>
      <div className={styles.field}>
        <div className={styles.fieldHeader}>
          <span>Model</span>
          {value && <Button variant="ghost" size="sm" className={styles.clear} aria-label="Clear model" onClick={() => {
            setValue('')
            setEffort('')
            setPickerOpen(false)
            picker.current?.querySelector('button')?.focus({ preventScroll: true })
          }}>Clear</Button>}
        </div>
        <Popover ref={picker} className={styles.picker} label="Model" side="bottom" panelWidth={pickerWidth}
          disabled={!models.length} open={pickerOpen} onOpenChange={setPickerOpen}
          triggerProps={{ role: 'combobox', 'aria-haspopup': 'listbox', variant: 'outline',
            className: fields.select + ' ' + fields.dialogSelect + ' ' + styles.modelTrigger,
            onKeyDown: event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setPickerOpen(true) } } }}
          triggerContent={<><span className={styles.modelLabel}>{selected?.label ?? (value ? 'Model unavailable' : models.length ? 'Not configured' : 'Connect a provider')}{selected && <span className={styles.provider}> · {selected.provider}</span>}</span><ChevronDown size={14} aria-hidden="true" /></>}>
          <ChatModelList models={models} value={value} onValueChange={next => {
            setValue(next)
            setEffort(models.find(model => model.value === next)?.defaultEffort ?? '')
            setPickerOpen(false)
            picker.current?.querySelector('button')?.focus({ preventScroll: true })
          }} />
        </Popover>
      </div>
      <label>Reasoning effort
        <Select label="Reasoning effort" variant="outline" className={fields.select + ' ' + fields.dialogSelect}
          disabled={!supportsReasoning} value={supportsReasoning ? resolvedEffort : 'unavailable'}
          options={supportsReasoning && selected ? selected.efforts.map(level => ({ value: level, label: formatReasoningEffort(level) }))
            : [{ value: 'unavailable', label: selected ? 'Not supported' : 'Not configured' }]}
          onValueChange={setEffort} />
      </label>
      <p className={fields.note}>Blank commits use staged changes only. Large diffs use balanced excerpts and Git statistics.</p>
    </fieldset>
  </Dialog>
}

export function ConfigurationsSettingsPanel({ settings, onUpdate, ai }: SettingsPageProps) {
  const [open, setOpen] = useState(false)
  const models: TaskModelOption[] = ai.state.models.flatMap(model => {
    const profileId = model.profileId ?? ai.state.activeId
    if (!profileId) return []
    return [{
      value: JSON.stringify([profileId, model.id]), id: model.id, profileId, label: model.name,
      provider: model.providerName ?? 'ChatGPT', efforts: model.efforts,
      defaultEffort: model.defaultEffort ?? model.efforts[0] ?? '',
    }]
  })
  const saved = settings.gitTaskModel
  const selected = models.find(model => model.value === selectionKey(saved))
  const summary = selected && saved
    ? [selected.provider, selected.label, selected.efforts.includes(saved.effort) ? formatReasoningEffort(saved.effort) : ''].filter(Boolean).join(' · ')
    : saved ? 'Configured model unavailable' : 'No model configured'
  return <SettingsPanel>
    <SettingsSection title="Configuration">
      <Button variant="ghost" className={styles.card} onClick={() => setOpen(true)} aria-label="Configure Git commit and pull request">
        <span className={identity.identity}>
          <span className={identity.logo} aria-hidden="true"><GitCommitHorizontal /></span>
          <span className={identity.copy}>
            <span className={identity.title}>Git commit and pull request</span>
            <span className={identity.subtitle}>{summary}</span>
          </span>
        </span>
        <span className={styles.action}>{saved ? 'Edit setup' : 'Configure'}<ChevronRight size={14} aria-hidden="true" /></span>
      </Button>
    </SettingsSection>
    {open && <TaskSetupDialog models={models} initial={saved} onClose={() => setOpen(false)}
      onSave={selection => { onUpdate({ gitTaskModel: selection }); setOpen(false) }} />}
  </SettingsPanel>
}
