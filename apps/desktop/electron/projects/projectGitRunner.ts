import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { WorkspaceAccessError } from './projectFilesystem'

const outputLimit = 8 * 1024 * 1024
const hookPath = process.platform === 'win32' ? 'NUL' : '/dev/null'

export function findGit() {
  const exe = process.platform === 'win32' ? 'git.exe' : 'git'
  const directories = (process.env.PATH ?? '').split(path.delimiter).map(dir => dir.replace(/^"|"$/g, ''))
  if (process.platform === 'win32' && process.env.ProgramFiles) {
    directories.push(path.join(process.env.ProgramFiles, 'Git', 'cmd'))
  }
  return directories.filter(dir => path.isAbsolute(dir)).map(dir => path.join(dir, exe)).find(existsSync)
}

type GitOptions = { maxBuffer?: number; timeout?: number; allowFailure?: boolean; opaqueError?: string; readOnly?: boolean }

export function gitRunner(executable: string, root: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)))
  Object.assign(env, { LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' })
  const commandArgs=(args:readonly string[],readOnly=false)=>['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false',
      '-c', 'protocol.ext.allow=never', '-c', 'color.ui=false',
      ...(readOnly ? ['-c', 'core.hooksPath=' + hookPath] : []), ...args]
  const run = (args: readonly string[], options: GitOptions = {}) => new Promise<{ text: string; ok: boolean }>((resolve, reject) => {
    execFile(executable, commandArgs(args,options.readOnly), {
      cwd: root, env, windowsHide: true, encoding: 'utf8',
      maxBuffer: options.maxBuffer ?? outputLimit, timeout: options.timeout ?? 12_000,
    }, (error, stdout, stderr) => {
      if (!error) { resolve({ text: stdout, ok: true }); return }
      if (typeof error.code === 'number' && options.allowFailure) { resolve({ text: '', ok: false }); return }
      const message = error.killed ? 'Git did not finish in time.' :
        error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'Git output exceeded the safe preview limit.' :
          options.opaqueError ?? (stderr.trim().split(/\r?\n/).find(Boolean)?.slice(0, 400)
            .replace(/https?:\/\/[^\s]+/g, '[remote URL]') || 'Git could not complete the operation.')
      reject(new WorkspaceAccessError(message))
    })
  })
  // Stream only explicitly read-only commands without retaining stdout. Caller
  // bounds its own evidence; cancellation and a watchdog still terminate Git.
  const stream=(args:readonly string[],receive:(chunk:string)=>void,signal:AbortSignal)=>new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted()
    const child=spawn(executable,commandArgs(args,true),{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']})
    let done=false,stderr=''
    const finish=(error?:unknown)=>{
      if(done)return
      done=true
      clearTimeout(timer);signal.removeEventListener('abort',abort)
      if(error){child.kill();reject(error)}
      else resolve()
    }
    const abort=()=>finish(signal.reason??new Error('Git operation cancelled.'))
    const timer=setTimeout(()=>finish(new WorkspaceAccessError('Git did not finish in time.')),120_000)
    signal.addEventListener('abort',abort,{once:true})
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data',(chunk:string)=>{if(!done)try{receive(chunk)}catch(error){finish(error)}})
    child.stderr.on('data',(chunk:string)=>{if(stderr.length<1024)stderr+=chunk.slice(0,1024-stderr.length)})
    child.once('error',error=>finish(error))
    child.once('close',code=>finish(code===0?undefined:new WorkspaceAccessError(stderr.trim().split(/\r?\n/)[0]?.slice(0,400).replace(/https?:\/\/[^\s]+/g,'[remote URL]')||'Git could not complete the operation.')))
    if(signal.aborted)abort()
  })
  return Object.assign(run,{stream})
}
