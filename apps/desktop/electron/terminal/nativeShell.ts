import { access, readFile, stat } from 'node:fs/promises'
import { win32 as path } from 'node:path'

type ShellKind = 'pwsh' | 'powershell' | 'cmd'
type Environment = Readonly<Record<string, string | undefined>>
type Preference = { kind: ShellKind; executable?: string }
export interface NativeShell { executable: string; args: string[] }

function environmentValue(env: Environment, key: string) {
  return Object.entries(env).find(([name]) => name.toLowerCase() === key.toLowerCase())?.[1]
}

const localPath = (value: string | undefined): value is string => !!value && /^[a-z]:[\\/]/i.test(value)
const shellKind = (name: string): ShellKind | undefined => {
  const executable = path.basename(name).toLowerCase().replace(/\.exe$/, '')
  return executable === 'pwsh' || executable === 'powershell' || executable === 'cmd' ? executable : undefined
}

// Terminal settings permit comments and trailing commas. Strip these only
// outside quoted JSON strings; never evaluate configuration as executable code.
function parseTerminalSettings(text: string): unknown {
  const clean = text.replace(/^\uFEFF/, '').replace(/"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : ' ')
  return JSON.parse(clean.replace(/"(?:\\[\s\S]|[^"\\])*"|,\s*(?=[}\]])/g, token => token.startsWith('"') ? token : ''))
}

export function preferredTerminalShell(text: string, env: Environment): Preference | undefined {
  try {
    const settings = parseTerminalSettings(text) as { defaultProfile?: unknown; profiles?: unknown } | null
    if (typeof settings?.defaultProfile !== 'string') return
    const profiles = Array.isArray(settings.profiles) ? settings.profiles :
      (settings.profiles as { list?: unknown } | null)?.list
    if (!Array.isArray(profiles)) return
    const profile = profiles.find(item => item && typeof item.guid === 'string' &&
      item.guid.toLowerCase() === String(settings.defaultProfile).toLowerCase())
    if (!profile || profile.hidden === true) return
    const command = typeof profile.commandline === 'string' ? profile.commandline : ''
    const match = /^\s*(?:"([^"]+)"|([^\s"]+))/.exec(command)
    const first = (match?.[1] ?? match?.[2] ?? '').replace(/%([^%]+)%/g, (_, key: string) => environmentValue(env, key) ?? '%' + key + '%')
    const kind = shellKind(first)
    if (kind) return { kind, ...(localPath(first) ? { executable: path.normalize(first) } : {}) }
    // A built-in dynamic PowerShell profile can omit its command line.
    if (!command && profile.source === 'Windows.Terminal.PowershellCore') return { kind: 'pwsh' }
    if (!command && typeof profile.guid === 'string') {
      const guid = profile.guid.toLowerCase()
      if (guid === '{61c54bbd-c2c6-5271-96e7-009a87ff44bf}') return { kind: 'powershell' }
      if (guid === '{0caa0dad-35be-5f56-a8ff-afceeeaa6101}') return { kind: 'cmd' }
    }
  } catch { /* Missing, invalid or unsupported profile: use local shell discovery. */ }
}

async function configuredPreference(env: Environment): Promise<Preference | undefined> {
  const local = environmentValue(env, 'LOCALAPPDATA')
  if (!localPath(local)) return
  const settingsFiles = [
    'Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json',
    'Microsoft/Windows Terminal/settings.json',
    'Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState/settings.json',
  ]
  for (const relative of settingsFiles) {
    const file = path.join(local, relative)
    try {
      if ((await stat(file)).size > 1024 * 1024) continue
      return preferredTerminalShell(await readFile(file, 'utf8'), env)
    } catch { /* Terminal may not be installed. */ }
  }
}

export function nativeShellCandidates(env: Environment, preference?: Preference): NativeShell[] {
  const system = environmentValue(env, 'SystemRoot')
  const local = environmentValue(env, 'LOCALAPPDATA')
  const commandProcessor = environmentValue(env, 'ComSpec')
  const windowsPowerShell = localPath(system) ? path.join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe') : undefined
  const cmd = localPath(system) ? path.join(system, 'System32/cmd.exe') : undefined
  const powerShellRoots = [environmentValue(env, 'ProgramW6432'), environmentValue(env, 'ProgramFiles')]
  const modern = [
    ...powerShellRoots.filter(localPath).map(root => path.join(root, 'PowerShell/7/pwsh.exe')),
    ...(localPath(local) ? [path.join(local, 'Microsoft/WindowsApps/pwsh.exe')] : []),
    ...(environmentValue(env, 'PATH') ?? '').split(';').map(value => value.trim().replace(/^"|"$/g, ''))
      .filter(root => localPath(root) && !/\\OpenAI\.CodexPrimaryRuntime[.\\]/i.test(root))
      .map(root => path.join(root, 'pwsh.exe'))
  ]
  const groups: Record<ShellKind, (string | undefined)[]> = {
    pwsh: modern, powershell: [windowsPowerShell],
    cmd: [localPath(commandProcessor) && shellKind(commandProcessor) === 'cmd' ? commandProcessor : undefined, cmd],
  }
  const order = preference ? [preference.kind, 'pwsh', 'powershell', 'cmd'] as const : ['pwsh', 'powershell', 'cmd'] as const
  const result: NativeShell[] = []
  const seen = new Set<string>()
  const add = (executable: string | undefined, kind: ShellKind) => {
    if (!localPath(executable) || shellKind(executable) !== kind) return
    const normalized = path.normalize(executable)
    const key = normalized.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    // Native interactive startup, no copied launch commands or startup
    // overrides. The shell loads its own profile and owns its history.
    result.push({ executable: normalized, args: kind === 'cmd' ? [] : ['-NoLogo'] })
  }
  if (preference) add(preference.executable, preference.kind)
  for (const kind of order) for (const executable of groups[kind]) add(executable, kind)
  return result
}

export async function resolveNativeShells(env: Environment = process.env) {
  const preference = await configuredPreference(env)
  const candidates = nativeShellCandidates(env, preference)
  const available = await Promise.all(candidates.map(async candidate => {
    try { await access(candidate.executable); return candidate }
    catch { return undefined }
  }))
  return available.filter((candidate): candidate is NativeShell => candidate !== undefined)
}
