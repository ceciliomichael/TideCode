import { useState } from 'react'
import { defaultCustomContextWindowTokens, type CustomModel, type CustomProvider, type CustomReasoningDraft } from '../../../shared/customProviders'
import { Button } from '../../ui/components/button/Button'
import { CompactNumberField } from '../shared/CompactNumberField'
import { Dialog } from '../../ui/components/dialog/Dialog'
import { CustomModelReasoning } from './CustomModelReasoning'
import styles from '../shared/SettingsForm.module.css'

export function CustomModelSettingsDialog({ provider, model, busy, error, onSave, onClose }: {
  provider: CustomProvider; model: CustomModel; busy: boolean; error: string
  onSave: (profileId: string, modelId: string, reasoning: CustomReasoningDraft, contextWindowTokens: number | null) => Promise<boolean>
  onClose: () => void
}) {
  const [draft, setDraft] = useState(model.reasoning)
  const [contextWindow, setContextWindow] = useState(String(model.contextWindowTokens ?? defaultCustomContextWindowTokens))
  const [attempted, setAttempted] = useState(false)
  async function save() {
    setAttempted(true)
    if (await onSave(provider.id, model.id, draft, contextWindow.trim() === '' ? null : Number(contextWindow))) onClose()
  }
  return <Dialog open size="md" busy={busy} title="Edit model" description={provider.name + ' · ' + model.id}
    onOpenChange={open => { if (!open && !busy) onClose() }} actions={<>
      <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="primary" size="sm" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save changes'}</Button>
    </>}>
    <fieldset disabled={busy} className={styles.fields}>
      <CompactNumberField label="Max context window (tokens)" accessibleLabel="Max context window" min={1} placeholder={String(defaultCustomContextWindowTokens)} value={contextWindow} onValueChange={setContextWindow} />
      <CustomModelReasoning draft={draft} onChange={setDraft} />
      {attempted && error && <p role="alert" className={styles.error}>{error}</p>}
    </fieldset>
  </Dialog>
}
