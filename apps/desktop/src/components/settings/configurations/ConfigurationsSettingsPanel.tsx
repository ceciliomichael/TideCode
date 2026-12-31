import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, GitCommitHorizontal, MessageCircle, Minimize2 } from 'lucide-react'
import { formatReasoningEffort, type AiTaskModelSelection } from '../../../shared/ai'
import type { ContextCompactionSettings } from '../../../shared/contextCompaction'
import { CompactNumberField } from '../shared/CompactNumberField'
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
  enabled: boolean
}

function selectionKey(selection: AiTaskModelSelection | null) {
  return selection ? JSON.stringify([selection.profileId, selection.modelId]) : ''
}

type TaskSetupDialogProps = { models: TaskModelOption[]; onClose: () => void } & (
  { task: 'git' | 'chat'; initial: AiTaskModelSelection | null; onSave: (selection: AiTaskModelSelection | null) => void } |
  { task: 'compaction'; initial: ContextCompactionSettings; onSave: (settings: ContextCompactionSettings) => void }
)

function validInteger(value: string, min: number, max: number) {
  const number = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(number) && number >= min && number <= max
}

function TaskSetupDialog(props: TaskSetupDialogProps) {
  const { models, onClose } = props
  const compaction = props.task === 'compaction' ? props.initial : undefined
  const initialModel = props.task === 'compaction' ? props.initial.model : props.initial
  const [value, setValue] = useState(selectionKey(initialModel))
  const [effort, setEffort] = useState(initialModel?.effort ?? '')
  const [enabled, setEnabled] = useState(compaction?.enabled ?? false)
  const [thresholdMode, setThresholdMode] = useState(compaction?.thresholdMode ?? 'percent')
  const [thresholdPercent, setThresholdPercent] = useState(String(compaction?.thresholdPercent ?? 80))
  const [thresholdTokens, setThresholdTokens] = useState(String(compaction?.thresholdTokens ?? 12000))
  const [retainTokens, setRetainTokens] = useState(String(compaction?.retainTokens ?? 5000))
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
  const validPercent = validInteger(thresholdPercent, 10, 99)
  const validTokens = validInteger(thresholdTokens, 1024, 10_000_000)
  const validRetain = validInteger(retainTokens, 256, 1_000_000)
  const validCompaction = validRetain && (thresholdMode === 'percent' ? validPercent : validTokens && Number(thresholdTokens) > Number(retainTokens))
  const canSave = props.task === 'compaction'
    ? validCompaction && (!!selected || !value || !enabled)
    : !!selected || (!value && !!initialModel)
  const save = () => {
    if (!canSave) return
    const model = selected ? { profileId: selected.profileId, modelId: selected.id, effort: resolvedEffort } : value && initialModel ? initialModel : null
    if (props.task === 'compaction') props.onSave({ enabled, thresholdMode,
      thresholdPercent: validPercent ? Number(thresholdPercent) : props.initial.thresholdPercent,
      thresholdTokens: validTokens ? Number(thresholdTokens) : props.initial.thresholdTokens,
      retainTokens: Number(retainTokens), model })
    else props.onSave(model)
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose() }} title={compaction ? 'Context compaction' : props.task === 'chat' ? 'Default chat model' : 'Git commit and pull request'} size="md" className={styles.setupDialog}
    actions={<Button variant="primary" size="sm" disabled={!canSave} onClick={save}>Save</Button>}>
    <fieldset className={fields.fields}>
      {compaction && <>
        <label>Automatic compaction
          <Select label="Automatic compaction" variant="outline" className={fields.select + ' ' + fields.dialogSelect}
            value={enabled ? 'on' : 'off'} options={[{value:'on',label:'On'},{value:'off',label:'Off'}]}
            onValueChange={next => setEnabled(next === 'on')} />
        </label>
        <label>Compaction threshold
          <Select label="Compaction threshold" variant="outline" className={fields.select + ' ' + fields.dialogSelect}
            value={thresholdMode} options={[{value:'percent',label:'Context usage (%)'},{value:'tokens',label:'Absolute tokens'}]}
            onValueChange={next => setThresholdMode(next === 'tokens' ? 'tokens' : 'percent')} />
        </label>
        {thresholdMode === 'percent'
          ? <CompactNumberField label="Context usage (%)" min={10} max={99} value={thresholdPercent} onValueChange={setThresholdPercent} />
          : <CompactNumberField label="Threshold (tokens)" min={1024} max={10_000_000} value={thresholdTokens} onValueChange={setThresholdTokens} />}
        <CompactNumberField label="Retain recent context (tokens)" min={256} max={1_000_000} value={retainTokens} onValueChange={setRetainTokens} />
        {!validCompaction && <p className={fields.error} role="status">Use a threshold of 10–99% or 1,024–10,000,000 tokens, and retain 256–1,000,000 tokens. An absolute threshold must exceed the retained tokens.</p>}
      </>}
      <div className={styles.field}>
        <div className={styles.fieldHeader}>
          <span>{compaction ? 'Summary model' : 'Model'}</span>
          {value && <Button variant="ghost" size="sm" className={styles.clear} aria-label={compaction ? 'Use chat model' : 'Clear model'} onClick={() => {
            setValue('')
            setEffort('')
            setPickerOpen(false)
            picker.current?.querySelector('button')?.focus({ preventScroll: true })
          }}>{compaction ? 'Use chat model' : 'Clear'}</Button>}
        </div>
        <Popover ref={picker} className={styles.picker} label={compaction ? 'Summary model' : 'Model'} side="bottom" panelWidth={pickerWidth}
          disabled={!models.length} open={pickerOpen} onOpenChange={setPickerOpen}
          triggerProps={{ role: 'combobox', 'aria-haspopup': 'listbox', variant: 'outline',
            className: fields.select + ' ' + fields.dialogSelect + ' ' + styles.modelTrigger,
            onKeyDown: event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setPickerOpen(true) } } }}
          triggerContent={<><span className={styles.modelLabel}>{selected?.label ?? (value ? 'Model unavailable' : compaction ? 'Use chat model' : props.task === 'chat' && models.length ? 'Use last selected model' : models.length ? 'Not configured' : 'Connect a provider')}{selected && <span className={styles.provider}> · {selected.provider}</span>}</span><ChevronDown size={14} aria-hidden="true" /></>}>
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
            : [{ value: 'unavailable', label: selected ? 'Not supported' : compaction ? 'Use chat model setting' : 'Not configured' }]}
          onValueChange={setEffort} />
      </label>
      {compaction ? <p className={fields.note}>Older conversation context is summarized; recent turns and original history are preserved. If you choose a different provider for summaries, older context is sent to that provider. Changes apply to new turns.</p>
        : props.task === 'chat' ? <p className={fields.note}>New conversations start with this model and reasoning effort. Change the model in the composer when needed. Clearing this setup uses the last selected model.</p>
        : <p className={fields.note}>Blank commits use staged changes only. Large diffs use balanced excerpts and Git statistics.</p>}
    </fieldset>
  </Dialog>
}

export function ConfigurationsSettingsPanel({ settings, onUpdate, ai }: SettingsPageProps) {
  const [open, setOpen] = useState<'chat' | 'git' | 'compaction' | null>(null)
  const models: TaskModelOption[] = ai.state.models.flatMap(model => {
    const profileId = model.profileId ?? ai.state.activeId
    if (!profileId) return []
    return [{
      value: JSON.stringify([profileId, model.id]), id: model.id, profileId, label: model.name, enabled: model.enabled,
      provider: model.providerName ?? 'ChatGPT', efforts: model.efforts,
      defaultEffort: model.defaultEffort ?? model.efforts[0] ?? '',
    }]
  })
  const chatModels = models.filter(model => model.enabled)
  const defaultChat = settings.defaultChatModel
  const defaultModel = chatModels.find(model => model.value === selectionKey(defaultChat))
  const defaultSummary = defaultModel && defaultChat
    ? [defaultModel.provider, defaultModel.label, defaultModel.efforts.includes(defaultChat.effort) ? formatReasoningEffort(defaultChat.effort) : ''].filter(Boolean).join(' \u00b7 ')
    : defaultChat ? 'Configured model unavailable' : 'Use last selected model'
  const saved = settings.gitTaskModel
  const selected = models.find(model => model.value === selectionKey(saved))
  const summary = selected && saved
    ? [selected.provider, selected.label, selected.efforts.includes(saved.effort) ? formatReasoningEffort(saved.effort) : ''].filter(Boolean).join(' · ')
    : saved ? 'Configured model unavailable' : 'No model configured'
  const compaction = settings.contextCompaction
  const compactionModel = models.find(model => model.value === selectionKey(compaction.model))
  const compactionSummary = compaction.enabled ? ['On', compaction.thresholdMode === 'percent' ? `${compaction.thresholdPercent}%` : `${compaction.thresholdTokens.toLocaleString()} tokens`, compactionModel ? `${compactionModel.provider} · ${compactionModel.label}` : compaction.model ? 'Model unavailable' : 'Use chat model'].join(' · ') : 'Off'
  return <SettingsPanel>
    <div className={styles.cards}>
      <SettingsSection title="Configuration">
        <Button variant="ghost" className={styles.card} onClick={() => setOpen('chat')} aria-label="Configure default chat model">
          <span className={identity.identity}>
            <span className={identity.logo} aria-hidden="true"><MessageCircle /></span>
            <span className={identity.copy}>
              <span className={identity.title}>Default chat model</span>
              <span className={identity.subtitle}>{defaultSummary}</span>
            </span>
          </span>
          <span className={styles.action}>{defaultChat ? 'Edit setup' : 'Configure'}<ChevronRight size={14} aria-hidden="true" /></span>
        </Button>
      </SettingsSection>
      <SettingsSection>
        <Button variant="ghost" className={styles.card} onClick={() => setOpen('git')} aria-label="Configure Git commit and pull request">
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
      <SettingsSection>
        <Button variant="ghost" className={styles.card} onClick={() => setOpen('compaction')} aria-label="Configure context compaction">
          <span className={identity.identity}>
            <span className={identity.logo} aria-hidden="true"><Minimize2 /></span>
            <span className={identity.copy}>
              <span className={identity.title}>Context compaction</span>
              <span className={identity.subtitle}>{compactionSummary}</span>
            </span>
          </span>
          <span className={styles.action}>Edit setup<ChevronRight size={14} aria-hidden="true" /></span>
        </Button>
      </SettingsSection>
    </div>
    {open === 'chat' && <TaskSetupDialog task="chat" models={chatModels} initial={defaultChat} onClose={() => setOpen(null)}
      onSave={selection => { onUpdate({ defaultChatModel: selection }); setOpen(null) }} />}
    {open === 'git' && <TaskSetupDialog task="git" models={models} initial={saved} onClose={() => setOpen(null)}
      onSave={selection => { onUpdate({ gitTaskModel: selection }); setOpen(null) }} />}
    {open === 'compaction' && <TaskSetupDialog task="compaction" models={models} initial={compaction} onClose={() => setOpen(null)}
      onSave={contextCompaction => { onUpdate({ contextCompaction }); setOpen(null) }} />}
  </SettingsPanel>
}
