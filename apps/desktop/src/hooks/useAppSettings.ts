import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defaultAppSettings, normalizeAppSettings, type AppSettings, type Appearance } from '../shared/appSettings'
export type { AppSettings, Appearance, AppLanguage, FollowUpBehavior } from '../shared/appSettings'

declare global {
  interface Window {
    tidecodeAppearance?: { setTheme: (theme: Appearance) => Promise<'light' | 'dark'> }
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState(defaultAppSettings)
  const [settingsReady, setSettingsReady] = useState(!window.tidecodeSettings)
  const current = useRef(settings)

  useEffect(() => {
    const bridge = window.tidecodeSettings
    if (!bridge) return // Browser previews use fresh, session-only settings.
    let active = true
    void bridge.read().then(result => {
      if (!active) return
      if (result.ok) {
        current.current = result.value
        setSettings(result.value)
      } else console.error(result.message)
    }).catch(error => { console.error('Failed to load settings', error) }).finally(() => {
      if (active) setSettingsReady(true)
    })
    return () => { active = false }
  }, [])

  useLayoutEffect(() => {
    if (!settingsReady) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const root = document.documentElement
    function apply() {
      const appearance = settings.appearance
      const theme = appearance === 'system' ? (media.matches ? 'dark' : 'light') : appearance
      root.dataset.themeSwitching = ''
      try {
        root.dataset.theme = theme
        root.style.colorScheme = theme
        // Flush styles throughout the document while theme transitions are disabled.
        document.getAnimations()
      } finally {
        delete root.dataset.themeSwitching
      }
    }

    apply()
    void window.tidecodeAppearance?.setTheme(settings.appearance).catch((error: unknown) => {
      console.error('Failed to synchronize native appearance', error)
    })
    if (settings.appearance === 'system') media.addEventListener('change', apply)
    return () => {
      media.removeEventListener('change', apply)
      delete root.dataset.themeSwitching
    }
  }, [settings.appearance, settingsReady])

  function updateSettings(patch: Partial<AppSettings>) {
    const next = normalizeAppSettings({ ...current.current, ...patch })
    current.current = next
    setSettings(next)
    void window.tidecodeSettings?.write(next).then(result => {
      if (!result.ok) console.error(result.message)
    }).catch(error => console.error('Failed to save settings', error))
  }

  return { settings, updateSettings, settingsReady }
}
