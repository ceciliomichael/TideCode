import { normalizeAppSettings, type AppSettings } from '../../src/shared/appSettings.ts'
import { readProfileFile, writeProfileFile } from './profileStorage.ts'

const filename = 'settings.json'
const maxBytes = 64 * 1024
const serialize = (settings: AppSettings) => JSON.stringify({ version: 1, ...settings }, null, 2) + '\n'

export function createAppSettingsStore(home: string) {
  let tail: Promise<unknown> = Promise.resolve()
  let current: AppSettings | undefined
  function queue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation)
    tail = result.catch(() => undefined)
    return result
  }
  async function load() {
    if (current) return current
    const text = await readProfileFile(home, filename, maxBytes)
    if (text === null) {
      const settings = normalizeAppSettings({})
      await writeProfileFile(home, filename, maxBytes, serialize(settings))
      return current = settings
    }
    // Preserve an unreadable or newer profile and do not silently overwrite it.
    const stored: unknown = JSON.parse(text)
    if (!stored || typeof stored !== 'object' || !('version' in stored) || stored.version !== 1) throw new Error('Unsupported TideCode settings file.')
    return current = normalizeAppSettings(stored)
  }
  return {
    read: () => queue(load),
    write: (input: unknown) => queue(async () => {
      await load()
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid app settings.')
      const settings = normalizeAppSettings(input)
      if (serialize(settings) !== serialize(current!)) await writeProfileFile(home, filename, maxBytes, serialize(settings))
      return current = settings
    }),
    flush: () => tail,
  }
}
