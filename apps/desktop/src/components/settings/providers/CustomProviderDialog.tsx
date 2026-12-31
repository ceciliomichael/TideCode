import { useState } from 'react'
import type { CustomProvider, CustomProviderInput } from '../../../shared/customProviders'
import { Button } from '../../ui/components/button/Button'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { Input, Textarea } from '../../ui/components/input/Input'
import { Select } from '../../ui/components/select/Select'
import styles from '../shared/SettingsForm.module.css'
import compactField from '../../../shared/CompactField.module.css'

const modelModes = [
  { value: 'automatic', label: 'Automatic discovery' },
  { value: 'manual', label: 'Enter model IDs manually' },
]

export function CustomProviderDialog({ existing, busy, error, onSave, onClose }: {
  existing?: CustomProvider; busy: boolean; error: string
  onSave: (input: CustomProviderInput) => Promise<boolean>; onClose: () => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [baseURL, setBaseURL] = useState(existing?.baseURL ?? '')
  const [apiKey, setApiKey] = useState('')
  const [modelMode, setModelMode] = useState<'automatic'|'manual'>(existing?.discovery ?? 'automatic')
  const [modelIds, setModelIds] = useState(existing?.models.map(model => model.id).join('\n') ?? '')
  const [attempted, setAttempted] = useState(false)
  const models = [...new Set(modelIds.split(/\r?\n/).map(value => value.trim()).filter(Boolean))]
  const canSave = !!name.trim() && !!baseURL.trim() && (modelMode === 'automatic' || models.length > 0) && !busy
  async function save() {
    if (!canSave) return
    setAttempted(true)
    if (await onSave({ id: existing?.id, name, baseURL, apiKey, discovery: modelMode, models: modelMode === 'manual' ? models : [] })) onClose()
  }
  return <Dialog open busy={busy} onOpenChange={open => { if (!open && !busy) onClose() }} title={existing ? 'Edit custom provider' : 'Add custom provider'} size="md"
    actions={<>
      <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="primary" size="sm" disabled={!canSave} onClick={() => void save()}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Add provider'}</Button>
    </>}>
    <fieldset disabled={busy} className={styles.fields}>
      <label>Provider name<Input autoFocus variant="outline" className={compactField.field} placeholder="My provider" aria-label="Provider name" value={name} onValueChange={setName} disabled={busy} autoComplete="off" /></label>
      <label>API type<Select label="API type" variant="outline" className={styles.select + ' ' + styles.dialogSelect} value="openai-compatible" options={[{ value: 'openai-compatible', label: 'OpenAI compatible' }]} /></label>
      <label>Base URL<Input variant="outline" className={compactField.field} type="url" placeholder="https://api.example.com/v1" aria-label="Base URL" value={baseURL} onValueChange={setBaseURL} readOnly={!!existing} disabled={busy} autoComplete="off" /></label>
      <label><span>API key <span className={styles.optional}>(optional)</span></span><Input variant="outline" className={compactField.field} type="password" placeholder={existing?.hasApiKey ? 'Leave blank to keep saved key' : 'Enter API key'} aria-label="API key" value={apiKey} onValueChange={setApiKey} disabled={busy} autoComplete="off" /></label>
      <label>Models<Select label="Model discovery" variant="outline" className={styles.select + ' ' + styles.dialogSelect} options={modelModes} value={modelMode} disabled={busy} onValueChange={mode => { if (mode === 'automatic' || mode === 'manual') setModelMode(mode) }} /></label>
      {modelMode === 'manual' && <label>Model IDs<Textarea variant="outline" className={compactField.multiline} placeholder="One model ID per line" aria-label="Model IDs" rows={3} value={modelIds} onValueChange={setModelIds} disabled={busy} /></label>}
      {attempted && error && <p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  </Dialog>
}
