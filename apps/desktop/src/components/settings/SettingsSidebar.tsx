import { Settings2 } from 'lucide-react'
import { Arrow } from '../ui/utilities/Arrow'
import { SidebarHeader, SidebarContent, SidebarItem } from '../ui/components/sidebar/Sidebar'
import { settingsPages } from './settingsPages'
import styles from './SettingsScreen.module.css'

export function SettingsSidebar({ activeId, onSelect, onBack }: { activeId: string; onSelect: (id: string) => void; onBack: () => void }) {
  return (
    <>
      <SidebarHeader>
        <SidebarItem icon={<Arrow direction="left" size={16} />} onClick={onBack}>Back to app</SidebarItem>
      </SidebarHeader>
      <SidebarContent aria-label="Settings navigation">
        <div className={styles.navigationTitle}><Settings2 size={16} /> Settings</div>
        {settingsPages.map((page) => (
          <SidebarItem key={page.id} className={styles.navigationItem} active={activeId === page.id} description={page.description} onClick={() => onSelect(page.id)}>
            {page.label}
          </SidebarItem>
        ))}
      </SidebarContent>
    </>
  )
}
