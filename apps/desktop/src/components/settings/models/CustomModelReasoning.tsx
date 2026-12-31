import { useId, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Toggle } from '../../ui/components/toggle/Toggle'
import { Input } from '../../ui/components/input/Input'
import { CompactNumberField } from '../shared/CompactNumberField'
import { Select } from '../../ui/components/select/Select'
import compactField from '../../../shared/CompactField.module.css'
import styles from '../shared/SettingsForm.module.css'
import { defaultReasoningDraft, reasoningLevels, type CustomReasoningDraft, type ReasoningType } from '../../../shared/customProviders'

const reasoningTypes = [
  { value: 'provider-default', label: 'Provider default' },
  { value: 'toggle', label: 'On / Off' },
  { value: 'effort', label: 'Effort levels' },
  { value: 'budget', label: 'Token budget' },
  { value: 'always', label: 'Always on' },
  { value: 'none', label: 'Not supported' },
] as const


const formattingPresets = [
  { value: 'thinking.type', label: 'Thinking object (enabled / disabled)', enabled: '"enabled"', disabled: '"disabled"' },
  { value: 'think', label: 'Boolean (think)', enabled: 'true', disabled: 'false' },
  { value: 'enable_thinking', label: 'Boolean (enable_thinking)', enabled: 'true', disabled: 'false' },
  { value: 'chat_template_kwargs.enable_thinking', label: 'Chat template flag', enabled: 'true', disabled: 'false' },
  { value: 'reasoning_effort', label: 'Reasoning effort (high / none)', enabled: '"high"', disabled: '"none"' },
  { value: 'custom', label: 'Custom request parameter', enabled: '', disabled: '' },
]
const toggleDefaults = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
]

/** Per-model configuration; the main process validates every request mapping. */
export function CustomModelReasoning({ draft, onChange }: { draft: CustomReasoningDraft; onChange: (draft: CustomReasoningDraft) => void }) {
  const mappingId = useId()
  const [mappingOpen, setMappingOpen] = useState(draft.type === 'budget' || (draft.type === 'toggle' && draft.format === 'custom'))
  const update = (patch: Partial<CustomReasoningDraft>) => onChange({ ...draft, ...patch })
  const changeType = (type: string) => {
    if (!reasoningTypes.some(option => option.value === type)) return
    const next = type as ReasoningType
    setMappingOpen(next === 'budget')
    onChange({ ...defaultReasoningDraft, type: next,
      parameter: next === 'effort' ? 'reasoning_effort' : '',
      efforts: next === 'effort' ? 'low, medium, high' : '',
      defaultValue: next === 'toggle' ? 'off' : next === 'effort' ? 'low' : '',
    })
  }
  const levels = reasoningLevels(draft)
  const levelDefaults = levels.map(value => ({ value, label: value }))
  return <div className={styles.reasoning} data-custom-reasoning>
    <label>Reasoning control<Select label="Reasoning control" className={styles.select + ' ' + styles.dialogSelect} variant="outline" options={reasoningTypes.map(option => ({ ...option }))} value={draft.type} onValueChange={changeType} /></label>
    {draft.type === 'toggle' && <>
      <label>Request format<Select label="Thinking request format" className={styles.select + ' ' + styles.dialogSelect} variant="outline" placeholder="Select format" options={formattingPresets.map(({ value, label }) => ({ value, label }))} value={draft.format} onValueChange={value => {
        const selected = formattingPresets.find(option => option.value === value)
        if (selected) {
          setMappingOpen(value === 'custom')
          update({ format: value, parameter: value === 'custom' ? '' : value, enabled: selected.enabled, disabled: selected.disabled })
        }
      }} /></label>
      <label>Default<Select label="Default thinking" className={styles.select + ' ' + styles.dialogSelect} variant="outline" options={toggleDefaults} value={draft.defaultValue === 'on' ? 'on' : 'off'} onValueChange={defaultValue => update({ defaultValue })} /></label>
    </>}
    {draft.type === 'effort' && <>
      <label>Supported efforts (lowest first)<Input variant="outline" className={compactField.field} placeholder="low, medium, high" value={draft.efforts} onValueChange={efforts => { const next = reasoningLevels({ ...draft, efforts }); update({ efforts, defaultValue: next.includes(draft.defaultValue) ? draft.defaultValue : next[0] ?? '' }) }} /></label>
      <label>Default<Select label="Default effort" variant="outline" className={styles.select + ' ' + styles.dialogSelect} options={levelDefaults} value={levels.includes(draft.defaultValue) ? draft.defaultValue : levels[0] ?? ''} onValueChange={defaultValue => update({ defaultValue })} /></label>
    </>}
    {draft.type === 'budget' && <>
      <div className={styles.twoColumns}>
        <CompactNumberField label="Minimum tokens" min={0} placeholder="0" value={draft.min} onValueChange={min => update({ min })} />
        <CompactNumberField label="Maximum tokens" min={0} placeholder="8192" value={draft.max} onValueChange={max => update({ max })} />
      </div>
      <CompactNumberField label="Default tokens" min={0} placeholder={draft.min || "Minimum tokens"} value={draft.budget} onValueChange={budget => update({ budget })} />
    </>}
    {(draft.type === 'toggle' || draft.type === 'effort' || draft.type === 'budget') && <div className={styles.mapping}>
      <Toggle size="sm" className={styles.mappingToggle + ' ' + compactField.disclosure} pressed={mappingOpen}
        aria-expanded={mappingOpen} aria-controls={mappingId} onPressedChange={setMappingOpen}
        leadingIcon={mappingOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}>Request mapping</Toggle>
      <div id={mappingId} className={styles.mappingFields} hidden={!mappingOpen}>
        <label>Parameter path<Input variant="outline" className={compactField.field}
          placeholder={draft.type === 'toggle' ? 'thinking.type' : draft.type === 'effort' ? 'reasoning_effort' : 'thinking.budget_tokens'}
          value={draft.parameter} onValueChange={parameter => update({ parameter, format: 'custom' })} /></label>
        {draft.type === 'toggle' && <div className={styles.twoColumns}>
          <label>On value<Input variant="outline" className={compactField.field} placeholder='true or "enabled"' value={draft.enabled} onValueChange={enabled => update({ enabled, format: 'custom' })} /></label>
          <label>Off value<Input variant="outline" className={compactField.field} placeholder='false or "disabled"' value={draft.disabled} onValueChange={disabled => update({ disabled, format: 'custom' })} /></label>
        </div>}
      </div>
    </div>}
  </div>
}
