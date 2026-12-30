import type { AppSettings } from '../../hooks/useAppSettings'
import type { AiProviderController } from '../../hooks/useAiProvider'
import { settingsPages } from './settingsPages'
import styles from './SettingsScreen.module.css'

export function SettingsScreen({ pageId, settings, onUpdate, ai }: { pageId: string; settings: AppSettings; onUpdate: (patch: Partial<AppSettings>) => void; ai: AiProviderController }) {
  const page = settingsPages.find((item) => item.id === pageId) ?? settingsPages[0]
  const Panel = page.panel
  return <main className={styles.content} data-page={page.id} aria-label="Settings content"><Panel settings={settings} onUpdate={onUpdate} ai={ai} /></main>
}
