import { app, nativeImage, Tray } from 'electron'
import path from 'node:path'
import { createTrayPopupController } from './trayPopup'

interface ApplicationTrayOptions {
  development?: boolean
  showWindow: () => void
  toggleWindow: () => void
}

export function getTideCodeAppIcon(mainDirectory: string) {
  // Vite copies public/assets into dist, which is included in the packaged app.
  // Dev launches may not have a renderer build yet.
  const candidates = [
    path.join(mainDirectory, '../dist/assets/tidecode-icon-light.png'),
    ...(!app.isPackaged ? [path.join(mainDirectory, '../public/assets/tidecode-icon-light.png')] : []),
  ]
  for (const filename of candidates) {
    const icon = nativeImage.createFromPath(filename)
    if (!icon.isEmpty()) return icon
  }
  return undefined
}

export function createApplicationTray(mainDirectory: string, options: ApplicationTrayOptions) {
  if (process.platform !== 'win32') return null

  let tray: Tray | null = null
  let popup: ReturnType<typeof createTrayPopupController> | null = null
  try {
    const icon = getTideCodeAppIcon(mainDirectory)
    if (!icon) throw new Error('The TideCode tray icon is missing.')
    tray = new Tray(icon)
    popup = createTrayPopupController({
      development: options.development,
      onQuit: () => app.quit(),
      onToggleWindow: options.toggleWindow,
    })
    const activeTray = tray
    const activePopup = popup
    activeTray.setToolTip(options.development ? 'TideCode Dev' : 'TideCode')
    activeTray.on('click', () => {
      activePopup.hide()
      options.showWindow()
    })
    activeTray.on('right-click', () => { void activePopup.toggle(activeTray.getBounds()) })
    return {
      destroy() {
        activePopup.destroy()
        activeTray.destroy()
      },
    }
  } catch (error) {
    popup?.destroy()
    tray?.destroy()
    console.error('Failed to create the TideCode system tray icon.', error)
    return null
  }
}
