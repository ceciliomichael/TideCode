import test from 'node:test'
import assert from 'node:assert/strict'
import { nativeShellCandidates, preferredTerminalShell } from '../electron/terminal/nativeShell.ts'

const env = {
  SystemRoot: 'C:\\Windows',
  ProgramFiles: 'C:\\Program Files',
  ProgramW6432: 'C:\\Program Files',
  LOCALAPPDATA: 'C:\\Users\\Fixture\\AppData\\Local',
  ComSpec: 'C:\\Windows\\System32\\cmd.exe',
  PATH: 'C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.fixture\\dependencies\\native\\powershell;D:\\LocalShells;.;C:\\Windows\\System32',
}

test('honors a local PowerShell Core profile without executing arbitrary Terminal startup arguments', () => {
  const profile = preferredTerminalShell(String.raw`
    {
      // Terminal supports JSONC files.
      "defaultProfile": "{FiXtUrE}",
      "profiles": {"list": [
        {"guid": "{fixture}", "commandline": "\"%LOCALAPPDATA%\\Microsoft\\WindowsApps\\pwsh.exe\" -NoProfile -Command something",},
      ],},
    }`, env)
  assert.deepEqual(profile, {kind:'pwsh',executable:'C:\\Users\\Fixture\\AppData\\Local\\Microsoft\\WindowsApps\\pwsh.exe'})
  const candidates = nativeShellCandidates(env, profile)
  assert.deepEqual(candidates[0],{executable:profile.executable,args:['-NoLogo']})
  assert.ok(candidates.every(candidate=>!candidate.args.includes('-NoProfile') && !candidate.args.includes('-Command')))
})

test('preserves selected legacy PowerShell and Command Prompt rather than always preferring pwsh', () => {
  const settings = commandline => JSON.stringify({defaultProfile:'1',profiles:{list:[{guid:'1',commandline}]}})
  assert.deepEqual(nativeShellCandidates(env,preferredTerminalShell(settings('powershell.exe -NoLogo'),env))[0],
    {executable:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',args:['-NoLogo']})
  assert.deepEqual(nativeShellCandidates(env,preferredTerminalShell(settings('%SystemRoot%\\System32\\cmd.exe'),env))[0],
    {executable:'C:\\Windows\\System32\\cmd.exe',args:[]})
  assert.deepEqual(preferredTerminalShell(JSON.stringify({defaultProfile:'1',profiles:{list:[{guid:'1',source:'Windows.Terminal.PowershellCore'}]}}),env),{kind:'pwsh'})
})

test('handles missing or unsupported default profiles with device-local discovery and safe fallback', () => {
  const settings = JSON.stringify({defaultProfile:'1',profiles:{list:[{guid:'1',commandline:'ssh remote.example'}]}})
  assert.equal(preferredTerminalShell(settings,env),undefined)
  assert.equal(preferredTerminalShell('{broken',env),undefined)
  const candidates = nativeShellCandidates(env)
  assert.equal(candidates[0].executable,'C:\\Program Files\\PowerShell\\7\\pwsh.exe')
  assert.ok(candidates.some(candidate=>candidate.executable==='C:\\Users\\Fixture\\AppData\\Local\\Microsoft\\WindowsApps\\pwsh.exe'))
  assert.ok(candidates.some(candidate=>candidate.executable==='D:\\LocalShells\\pwsh.exe'))
  assert.ok(!candidates.some(candidate=>candidate.executable.includes('CodexPrimaryRuntime') || !/^[a-z]:\\/i.test(candidate.executable)))
  assert.ok(candidates.some(candidate=>candidate.executable.endsWith('\\WindowsPowerShell\\v1.0\\powershell.exe')))
})
