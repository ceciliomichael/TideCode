import { existsSync, lstatSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The two Vite Electron entries share dist-electron, so neither can empty it
// independently. Clean once before a production build; never touch app data.
const desktop = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
for (const name of ['dist', 'dist-electron']) {
  const target = path.join(desktop, name)
  if (!existsSync(target)) continue
  const info = lstatSync(target)
  if (!info.isDirectory() || info.isSymbolicLink() || realpathSync(target) !== target) {
    throw new Error('Refusing to clean an unexpected build output location: ' + target)
  }
  rmSync(target, { recursive: true, force: true })
}
