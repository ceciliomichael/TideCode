import { aiModelKey, type AiModel } from '../../../shared/ai'
import compactField from '../../../shared/CompactField.module.css'
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { Search, Server, Settings2 } from 'lucide-react'
import { CustomModelSettingsDialog } from './CustomModelSettingsDialog'
import type { CustomProvider, CustomModel } from '../../../shared/customProviders'
import { BsOpenai } from 'react-icons/bs'
import { SiDeepseek } from 'react-icons/si'
import { Button, IconButton } from '../../ui/components/button/Button'
import { Tooltip } from '../../ui/components/tooltip/Tooltip'
import { Card } from '../../ui/components/card/Card'
import { Checkbox } from '../../ui/components/checkbox/Checkbox'
import { Input } from '../../ui/components/input/Input'
import type { SettingsPageProps } from '../general/GeneralSettingsPanel'
import { SettingsPanel } from '../shared/SettingsPanel'
import styles from './ModelsSettingsPanel.module.css'

const openAiProvider = { id: 'openai', label: 'OpenAI (ChatGPT)', icon: <BsOpenai /> }
interface ModelProvider { id: string; label: string; icon: ReactNode }

const ModelRow = memo(function ModelRow({ model, provider, disabled, onChange, onConfigure }: { model: AiModel; provider: ModelProvider; disabled: boolean; onChange: (id: string, enabled: boolean, profileId?: string) => Promise<void>; onConfigure: (model: AiModel) => void }) {
  return <div className={styles.row} data-model-row data-disabled={disabled || undefined} onClick={event => {
    if (disabled || !(event.target instanceof Element) || event.target.closest('label, input, button, a')) return
    void onChange(model.id, !model.enabled, model.profileId)
  }}>
    <div className={styles.identity}>
      <span className={styles.logo} aria-hidden="true">{provider.icon}</span>
      <div className={styles.copy}>
        <h3>{model.name}</h3>
        <p>{provider.label} · {model.id}</p>
      </div>
    </div>
    <div className={styles.configure}>
      {model.providerKind === 'custom' && !model.providerPreset && <Tooltip content="Edit model"><IconButton variant="ghost" size="sm" label={`Configure ${model.name} from ${provider.label}`} disabled={disabled} onClick={event => { event.stopPropagation(); onConfigure(model) }}><Settings2 size={14} /></IconButton></Tooltip>}
    </div>
    <div className={styles.picker}>
      <Checkbox label="" aria-label={`Show ${model.name} in picker`} checked={model.enabled} disabled={disabled} onCheckedChange={checked => void onChange(model.id, checked, model.profileId)} />
    </div>
  </div>
})

export function ModelsSettingsPanel({ ai }: SettingsPageProps) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ provider: CustomProvider; model: CustomModel }>()
  const configure = useCallback((model: AiModel) => {
    const provider = ai.state.customProviders?.find(item => item.id === model.profileId)
    const detail = provider?.models.find(item => item.id === model.id)
    if (provider && !provider.preset && detail) setEditing({provider, model: detail})
  }, [ai.state.customProviders])
  const needle = query.trim().toLowerCase()
  const providers = useMemo(() => new Map(ai.state.customProviders?.map(provider => [provider.id, { id: provider.id, label: provider.name, icon: provider.preset==='deepseek'?<SiDeepseek />:<Server /> }])), [ai.state.customProviders])
  const providerFor = (model: AiModel): ModelProvider => providers.get(model.profileId ?? '') ?? openAiProvider
  const filtered = ai.state.models.filter(model => `${model.name} ${model.id} ${providerFor(model).label}`.toLowerCase().includes(needle))
  const active = ai.state.profiles.find(p => p.id === ai.state.activeId)
  const connected = !!active?.planEnabled || !!ai.state.customProviders?.length
  const pending = !ai.ready || (connected && !ai.state.models.length && ai.initialRefreshing)
  return <SettingsPanel className={styles.panel}>
    <div className={styles.catalog}>
      <div className={styles.toolbar}>
        <Input variant="outline" className={compactField.field} type="text" placeholder="Search models" aria-label="Search models" leadingIcon={<Search size={16} />} value={query} onValueChange={setQuery} />
        <span className={styles.count} data-pending={pending || undefined}>{ai.state.models.filter(model => model.enabled).length} selected</span>
      </div>
      <Card variant="outline" className={styles.list} role="region" aria-label="Model catalog" aria-busy={pending}>
        {connected && filtered.length > 0 ? <>
          <div className={styles.columns}><span>Model</span><span aria-hidden="true" /><span>In picker</span></div>
          {filtered.map(model => <ModelRow key={aiModelKey(model)} model={model} provider={providerFor(model)} disabled={ai.busy} onChange={ai.setModelEnabled} onConfigure={configure} />)}
        </> : !pending && <div className={styles.emptyState}>
          <h3>{!connected ? 'No connected providers' : ai.state.models.length ? 'No matching models' : 'No models loaded'}</h3>
          <p>{!connected ? 'Connect a provider in Settings to find available models.' : ai.state.models.length ? 'Try a different search.' : 'The model catalog is not available yet.'}</p>
          {connected && !ai.state.models.length && !ai.busy && <Button variant="outline" size="sm" onClick={() => void ai.refresh()}>Retry</Button>}
        </div>}
      </Card>
    </div>
    {editing && <CustomModelSettingsDialog provider={editing.provider} model={editing.model} busy={ai.busy} error={ai.error} onSave={ai.updateCustomModel} onClose={() => setEditing(undefined)} />}
    {ai.error && <p className={styles.error} role="alert">{ai.error}</p>}
  </SettingsPanel>
}
