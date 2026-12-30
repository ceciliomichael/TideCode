import type { SettingsPageProps } from '../general/GeneralSettingsPanel'
import { SettingsPanel, SettingsRow, SettingsSection } from '../shared/SettingsPanel'
import { Tabs } from '../../ui/components/tabs/Tabs'
import styles from '../general/GeneralSettingsPanel.module.css'

const options=[{value:'off',label:'Off'},{value:'on',label:'On'}]

export function DebugSettingsPanel({settings,onUpdate}:SettingsPageProps){
  return <SettingsPanel>
    <SettingsSection title="Chat activity">
      <SettingsRow title="Show internal discovery" description="Reveal List and Describe results in the chat timeline. Off keeps discovery hidden and adjacent thinking connected.">
        <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Show internal discovery" items={options}
          value={settings.debugShowDiscovery?'on':'off'} onValueChange={value=>{if(value)onUpdate({debugShowDiscovery:value==='on'})}}/>
      </SettingsRow>
      <SettingsRow title="Show failed tool calls" description="Reveal individual failed calls. Off keeps the timeline clean; approval rejections and turn errors remain visible.">
        <Tabs selectionOnly selectedStyle="ghost" className={styles.segmented} label="Show failed tool calls" items={options}
          value={settings.debugShowFailedCalls?'on':'off'} onValueChange={value=>{if(value)onUpdate({debugShowFailedCalls:value==='on'})}}/>
      </SettingsRow>
    </SettingsSection>
  </SettingsPanel>
}
