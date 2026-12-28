import type { AiProviderController } from '../../../hooks/useAiProvider'
import type { AppSettings, Appearance, AppLanguage, FollowUpBehavior } from '../../../hooks/useAppSettings'
import { Select } from '../../ui/components/select/Select'
import { Tabs } from '../../ui/components/tabs/Tabs'
import { SettingsPanel, SettingsRow, SettingsSection } from '../shared/SettingsPanel'
import styles from './GeneralSettingsPanel.module.css'
import settingsFields from '../shared/SettingsForm.module.css'

export interface SettingsPageProps {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
  ai: AiProviderController
}

const appearances = [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]
const languages = [{ value: 'en-US', label: 'English (United States)' }, { value: 'en-GB', label: 'English (United Kingdom)' }, { value: 'fil-PH', label: 'Filipino (Philippines)' }]
const followUps = [{ value: 'queue', label: 'Queue' }, { value: 'steer', label: 'Steer' }]
const booleanOptions = [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]

export function GeneralSettingsPanel({ settings, onUpdate }: SettingsPageProps) {
  return (
    <SettingsPanel>
      <SettingsSection title="Appearance">
        <SettingsRow title="Theme" description="Choose the app theme or follow your system appearance automatically.">
          <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Theme" items={appearances} value={settings.appearance}
            onValueChange={(value) => { if (value) onUpdate({ appearance: value as Appearance }) }} />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Workspace">
        <SettingsRow title="Workspace view" description="Choose your primary working environment.">
          <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Workspace view"
            items={[{ value: 'chat', label: 'Chat View' }, { value: 'editor', label: 'Editor View' }]}
            value={settings.workspaceView} onValueChange={(value) => {
              if (value === 'chat' || value === 'editor') onUpdate({ workspaceView: value })
            }} />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Editor">
        <SettingsRow title="Word wrap" description="Wrap long lines to fit the code editor width.">
          <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Word wrap" items={booleanOptions} value={settings.editorWordWrap ? 'on' : 'off'} onValueChange={(value) => { if (value) onUpdate({ editorWordWrap: value === 'on' }) }} />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Preferences">
        <SettingsRow title="Language" description="Set the interface language used for date and time labels across the app.">
          <Select className={styles.language + ' ' + settingsFields.select} label="Language" variant="outline" options={languages} value={settings.language}
            onValueChange={(value) => onUpdate({ language: value as AppLanguage })} />
        </SettingsRow>
        <SettingsRow title="Follow-up behavior" description="Queue sends messages in order after the current turn. Steer delivers them after the active tool batch, or as the next turn if no tool call remains.">
          <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Follow-up behavior" items={followUps} value={settings.followUpBehavior}
            onValueChange={(value) => { if (value) onUpdate({ followUpBehavior: value as FollowUpBehavior }) }} />
        </SettingsRow>
        <SettingsRow title="Send on Enter" description="Press Enter to send messages. When off, use Ctrl+Enter or Cmd+Enter to send.">
          <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Send on Enter" items={booleanOptions} value={settings.sendMessageOnEnter ? 'on' : 'off'}
            onValueChange={(value) => { if (value) onUpdate({ sendMessageOnEnter: value === 'on' }) }} />
        </SettingsRow>
      </SettingsSection>
    </SettingsPanel>
  )
}
