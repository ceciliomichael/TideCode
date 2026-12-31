import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { mkdtemp, writeFile, access, rm, rmdir, lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { resolveNativeShells } from '../../terminal/nativeShell.ts'
import { runnerSource } from './windowsRunnerSource.ts'

/** The trusted launcher is compiled once on demand using Windows' own .NET
 * Framework compiler. No downloaded helper or project-controlled executable. */
export class WindowsTerminalLauncher {
  private building?: Promise<string>
  private directory?: string
  private closed=false
  private readonly discoverShells:typeof resolveNativeShells
  constructor(discoverShells=resolveNativeShells){this.discoverShells=discoverShells}
  private async build(){
    if(process.platform!=='win32')throw new Error('AI terminal is currently supported only on Windows.')
    const system=process.env.SystemRoot
    if(!system||!path.isAbsolute(system))throw new Error('Windows system directory is unavailable.')
    const compiler=path.join(system,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    await access(compiler)
    const dir=await mkdtemp(path.join(tmpdir(),'tidecode-ai-terminal-'))
    this.directory=dir
    const source=path.join(dir,'runner.cs'),target=path.join(dir,'runner.exe')
    await writeFile(source,runnerSource,{encoding:'utf8',flag:'wx'})
    await new Promise<void>((resolve,reject)=>{
      const child=spawn(compiler,['/nologo','/target:exe','/optimize+','/out:'+target,source],{windowsHide:true,stdio:'ignore',cwd:dir})
      const timeout=setTimeout(()=>{child.kill();reject(new Error('AI terminal launcher compilation timed out.'))},15000)
      child.once('error',error=>{clearTimeout(timeout);reject(error)})
      child.once('exit',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error('Could not compile the Windows terminal launcher.'))})
    })
    return target
  }
  async open(command:string,cwd:string):Promise<{process:ChildProcessWithoutNullStreams;shell:string;shellNotice?:string}>{
    if(this.closed)throw new Error('Terminal engine is shutting down.')
    const executable=await (this.building??=this.build())
    const choice=await resolveCommandShell(await this.discoverShells())
    if(!choice)throw new Error('No supported Windows shell is installed.')
    if(this.closed)throw new Error('Terminal engine is shutting down.')
    const {shell,shellNotice,packaged}=choice
    const shellName=path.basename(shell.executable).toLowerCase()
    const isCmd=shellName==='cmd.exe'
    // Windows PowerShell defaults to legacy encodings for native pipelines.
    // Set UTF-8 in this isolated session, leaving the user's profile untouched.
    const script=shellName!=='powershell.exe'?command:
      '$OutputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding = $OutputEncoding;\n'+command
    const argumentsText=isCmd?'/d /s /c "'+command+'"':
      '-NoLogo -NoProfile -EncodedCommand '+Buffer.from(script,'utf16le').toString('base64')
    // C# receives argument data, not interpolated PowerShell instructions.
    return {shell:path.basename(shell.executable),shellNotice,process:spawn(executable,[shell.executable,Buffer.from(argumentsText,'utf16le').toString('base64'),...(packaged?['packaged']:[])],{
      cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],env:terminalEnvironment()
    })}
  }
  async close(){
    this.closed=true
    await this.building?.catch(()=>undefined)
    if(this.directory){
      // This directory contains exactly the two files we created.
      for(const file of ['runner.cs','runner.exe'])await rm(path.join(this.directory,file),{force:true}).catch(()=>undefined)
      await rmdir(this.directory).catch(()=>undefined)
    }
  }
}

/** Inherit only ordinary shell/tool resolution variables, not provider keys or
 * arbitrary credentials from the Electron host's environment. This is not
 * a sandbox; every command still requires explicit approval. */
export function terminalEnvironment(env=process.env){
  const allowed=new Set(['path','pathext','systemroot','windir','comspec','temp','tmp','userprofile','homedrive','homepath','home','username','userdomain','localappdata','appdata','programfiles','programfiles(x86)','programw6432','programdata','commonprogramfiles','commonprogramfiles(x86)','commonprogramw6432','systemdrive','os','processor_architecture','number_of_processors','psmodulepath'])
  return Object.fromEntries(Object.entries(env).filter(([key,value])=>allowed.has(key.toLowerCase())&&typeof value==='string'))
}

// The registered PowerShell app execution alias and actual Microsoft package
// executable are supported with the desktop-app process-tree policy. Reject
// unrelated WindowsApps launchers and arbitrary reparse points.
export function packagedPowerShellPath(executable:string,local=process.env.LOCALAPPDATA):'alias'|'file'|undefined {
  const normalized=path.win32.normalize(executable).toLowerCase()
  if(local){
    const aliases=path.win32.join(local,'Microsoft','WindowsApps').toLowerCase()
    if(normalized===path.win32.join(aliases,'pwsh.exe')||
      normalized===path.win32.join(aliases,'microsoft.powershell_8wekyb3d8bbwe','pwsh.exe')||
      normalized===path.win32.join(aliases,'microsoft.powershellpreview_8wekyb3d8bbwe','pwsh.exe'))return 'alias'
  }
  if(/\\windowsapps\\microsoft\.powershell(?:preview)?_[^\\]+__8wekyb3d8bbwe\\pwsh\.exe$/.test(normalized))return 'file'
}
async function resolveCommandShell(candidates:Awaited<ReturnType<typeof resolveNativeShells>>){
  for(const candidate of candidates){
    const executable=candidate.executable
    const packagePath=packagedPowerShellPath(executable)
    if(/\\WindowsApps\\/i.test(executable)&&!packagePath)continue
    try{
      const info=await lstat(executable)
      if(packagePath==='alias'?!info.isSymbolicLink():!info.isFile()||info.isSymbolicLink())continue
      return {shell:candidate,packaged:!!packagePath,...(candidate!==candidates[0]?{shellNotice:'Using '+path.basename(executable)+' because the preferred shell cannot be launched as a managed process.'}:{})}
    }catch{continue}
  }
}
