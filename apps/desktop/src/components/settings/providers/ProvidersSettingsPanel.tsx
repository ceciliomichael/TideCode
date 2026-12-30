import { useState, type ReactNode } from 'react'
import { Plus, Server } from 'lucide-react'
import { deepSeekBaseURL, type CustomProvider } from '../../../shared/customProviders'
import { CustomProviderDialog } from './CustomProviderDialog'
import { DeepSeekProviderDialog } from './DeepSeekProviderDialog'
import { BsOpenai } from 'react-icons/bs'
import { SiAnthropic, SiDeepseek, SiGooglegemini } from 'react-icons/si'
import { Dialog } from '../../ui/components/dialog/Dialog'
import type { SettingsPageProps } from '../general/GeneralSettingsPanel'
import { Badge } from '../../ui/components/badge/Badge'
import { Button } from '../../ui/components/button/Button'
import { Card } from '../../ui/components/card/Card'
import { SettingsPanel, SettingsRow } from '../shared/SettingsPanel'
import styles from './ProvidersSettingsPanel.module.css'
import identity from '../../../shared/IdentityCard.module.css'

interface ProviderCardProps {
  id: string
  name: string
  description: string
  icon: ReactNode
  actions: ReactNode
  children?: ReactNode
}

/** Provider-independent presentation. Each integration owns its own account controls. */
function ProviderCard({ id, name, description, icon, actions, children }: ProviderCardProps) {
  return <Card variant="outline" className={styles.provider} data-provider={id}>
    <section aria-label={name}>
      <div className={styles.header}>
        <div className={identity.identity + ' ' + styles.identity}>
          <span className={identity.logo} aria-hidden="true">{icon}</span>
          <div className={identity.copy}><h2 className={identity.title}>{name}</h2><p className={identity.subtitle}>{description}</p></div>
        </div>
        <div className={styles.actions}>{actions}</div>
      </div>
      {children && <div className={styles.details}>{children}</div>}
    </section>
  </Card>
}

const upcoming = [
  { id: 'anthropic', name: 'Anthropic', description: 'Claude models', icon: <SiAnthropic /> },
  { id: 'google', name: 'Google Gemini', description: 'Gemini models', icon: <SiGooglegemini /> },
]

export function ProvidersSettingsPanel({ ai }: SettingsPageProps) {
  const [customOpen, setCustomOpen] = useState(false)
  const [deepSeekOpen,setDeepSeekOpen]=useState(false)
  const deepSeek=ai.state.customProviders?.find(provider=>provider.preset==='deepseek')
  const [editingProvider, setEditingProvider] = useState<CustomProvider>()
  const [removingProvider, setRemovingProvider] = useState<CustomProvider>()
  const active = ai.state.profiles.find(p => p.id === ai.state.activeId)
  const openAiConnected = ai.state.profiles.some(profile=>profile.connected)
  const openAiCard = <ProviderCard key="openai" id="openai" name="OpenAI" description="Sign in with ChatGPT" icon={<BsOpenai />} actions={<>
    <Badge tone={active?.planEnabled ? 'success' : active?.connected ? 'warning' : 'neutral'}>{active?.planEnabled ? 'Connected' : active?.connected ? 'Plan usage off' : 'Not connected'}</Badge>
    <Button size="sm" variant="primary" disabled={ai.busy} onClick={() => void ai.signIn(active && !active.connected ? active.id : undefined)}>{active?.connected ? 'Add account' : 'Continue with ChatGPT'}</Button>
    {ai.signingIn && <Button size="sm" variant="outline" onClick={() => void ai.cancelSignIn()}>Cancel</Button>}
  </>}>
    {ai.state.profiles.length > 0 && <div className={styles.accounts}>
      {ai.state.profiles.map(profile => <SettingsRow key={profile.id} title={profile.email ?? profile.label} description={profile.planEnabled ? 'ChatGPT plan usage enabled' : profile.connected ? 'Plan usage not enabled' : 'Signed out'}>
        <div className={styles.actions}>
          {profile.id === ai.state.activeId ? <Badge>Selected</Badge> : <Button size="sm" disabled={ai.busy} variant="outline" onClick={() => void ai.select(profile.id)}>Select</Button>}
          {!profile.planEnabled && <Button size="sm" disabled={ai.busy} variant="outline" onClick={() => void ai.signIn(profile.id)}>{profile.connected ? 'Enable plan usage' : 'Continue with ChatGPT'}</Button>}
          {profile.connected && <Button size="sm" disabled={ai.busy} variant="ghost" onClick={() => void ai.disconnect(profile.id)}>Disconnect</Button>}
        </div>
      </SettingsRow>)}
    </div>}
    {active?.planEnabled && <div className={styles.usage}>
      <span>ChatGPT plan usage</span>
      <Button size="sm" variant="outline" onClick={() => void ai.manageUsage()}>Manage usage</Button>
    </div>}
    {ai.error && <p role="alert" className={styles.status}>{ai.error}</p>}
    {ai.signingIn && <p role="status" className={styles.status}>Complete sign-in and consent in your browser.</p>}
  </ProviderCard>
  const deepSeekCard = <ProviderCard key="deepseek" id="deepseek" name="DeepSeek" description={(deepSeek?.baseURL??deepSeekBaseURL)+(deepSeek?' · '+deepSeek.models.length+' models':'')} icon={<SiDeepseek />} actions={<>
    <Badge tone={deepSeek?'success':'neutral'}>{deepSeek?'Connected':'Not connected'}</Badge>
    {deepSeek?<Button size="sm" variant="ghost" disabled={ai.busy} onClick={()=>setRemovingProvider(deepSeek)}>Disconnect</Button>:<Button size="sm" variant="primary" disabled={ai.busy} onClick={()=>setDeepSeekOpen(true)}>Connect</Button>}
  </>} />
  return <SettingsPanel>
    <div className={styles.providers}>
      <div className={styles.toolbar}>
        <Button variant="outline" size="sm" leadingIcon={<Plus size={14} aria-hidden="true" />} onClick={() => { setEditingProvider(undefined); setCustomOpen(true) }}>Add custom provider</Button>
      </div>
      {openAiConnected&&openAiCard}
      {ai.state.customProviders?.filter(provider=>!provider.preset).map(provider => <ProviderCard key={provider.id} id={provider.id} name={provider.name}
        description={provider.baseURL + ' · ' + provider.models.length + ' models'} icon={<Server />} actions={<>
          <Badge>Configured</Badge>
          <Button size="sm" variant="outline" disabled={ai.busy} onClick={() => { setEditingProvider(provider); setCustomOpen(true) }}>Edit</Button>
          <Button size="sm" variant="ghost" disabled={ai.busy} onClick={() => setRemovingProvider(provider)}>Remove</Button>
        </>} />)}
      {deepSeek&&deepSeekCard}
      {!openAiConnected&&openAiCard}
      {!deepSeek&&deepSeekCard}
      {upcoming.map(provider => <ProviderCard key={provider.id} {...provider} actions={<Badge>Not available yet</Badge>} />)}
    </div>
    {customOpen && <CustomProviderDialog existing={editingProvider} busy={ai.busy} error={ai.error} onSave={ai.saveCustomProvider} onClose={() => setCustomOpen(false)} />}
    {deepSeekOpen&&!deepSeek&&<DeepSeekProviderDialog busy={ai.busy} error={ai.error} onSave={ai.saveCustomProvider} onClose={()=>setDeepSeekOpen(false)} />}
    {removingProvider && <Dialog open role="alertdialog" title={removingProvider.preset==='deepseek'?'Disconnect DeepSeek?':'Remove custom provider?'} description="The saved provider connection and its key will be removed. Existing chat history will not be deleted." size="sm" busy={ai.busy} onOpenChange={open => { if (!open && !ai.busy) setRemovingProvider(undefined) }} actions={<>
      <Button size="sm" variant="ghost" disabled={ai.busy} onClick={() => setRemovingProvider(undefined)}>Cancel</Button>
      <Button size="sm" variant="destructive" disabled={ai.busy} onClick={async () => { if (await ai.removeCustomProvider(removingProvider.id)) setRemovingProvider(undefined) }}>{removingProvider.preset==='deepseek'?'Disconnect':'Remove provider'}</Button>
    </>} />}
    <Dialog open={ai.welcome} onOpenChange={open => { if (!open) ai.dismissWelcome() }} title="You're using your ChatGPT plan" description="Eligible AI requests in TideCode use your ChatGPT plan. You can review usage and set limits in ChatGPT settings." actions={<Button size="sm" variant="primary" onClick={ai.dismissWelcome}>Got it</Button>} />
  </SettingsPanel>
}
