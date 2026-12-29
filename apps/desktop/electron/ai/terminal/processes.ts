import { randomUUID } from 'node:crypto'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { WindowsTerminalLauncher } from './windowsLauncher.ts'

export interface TerminalScope { owner:object; threadId:string; projectId:string; profileId:string; runId:string }
export type TerminalState='starting'|'running'|'exited'|'stopped'|'failed'
export type TerminalStatusSnapshot={status:TerminalState|'unavailable';exitCode:number|null}
export type TerminalStatusListener=(scope:TerminalScope,id:string,state:TerminalStatusSnapshot)=>void
type Output={seq:number;stream:'stdout'|'stderr';text:string;bytes:number}
type Session={
  id:string;scope:TerminalScope;command:string;cwd:string;shell:string;
  process:ChildProcessWithoutNullStreams;status:TerminalState;exitCode:number|null;
  output:Output[];bytes:number;next:number;stopRequested:boolean;created:number;finished?:number;
  listeners:Set<()=>void>;done:Promise<void>;
}
const active=(s:Session)=>s.status==='starting'||s.status==='running'
const maxOutput=256*1024,maxLive=8,maxFinished=32
const clean=(text:string)=>text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')
export class AiTerminalProcesses {
  private sessions=new Map<string,Session>()
  private statusListeners=new Set<TerminalStatusListener>()
  private starting=0
  private closing=false
  private readonly launcher:WindowsTerminalLauncher
  constructor(launcher=new WindowsTerminalLauncher()){this.launcher=launcher}
  onStatusChange(listener:TerminalStatusListener){
    this.statusListeners.add(listener)
    return ()=>{this.statusListeners.delete(listener)}
  }
  private notifyStatus(s:Session,state:TerminalStatusSnapshot={status:s.status,exitCode:s.exitCode}){
    for(const listener of this.statusListeners){try{listener(s.scope,s.id,state)}catch{/* UI observation must never affect the process. */}}
  }
  statusOwned(owner:object,threadId:string,id:string):TerminalStatusSnapshot{
    const s=this.sessions.get(id)
    return s&&s.scope.owner===owner&&s.scope.threadId===threadId ? {status:s.status,exitCode:s.exitCode} : {status:'unavailable',exitCode:null}
  }
  private owns(scope:TerminalScope,s:Session){
    return s.scope.owner===scope.owner&&s.scope.threadId===scope.threadId&&s.scope.projectId===scope.projectId&&s.scope.profileId===scope.profileId
  }
  private get(scope:TerminalScope,id:unknown){
    const session=typeof id==='string'?this.sessions.get(id):undefined
    if(!session||!this.owns(scope,session))throw new Error('Terminal process is unavailable in this conversation.')
    return session
  }
  private notify(s:Session){for(const listener of [...s.listeners])listener()}
  private append(s:Session,stream:Output['stream'],text:string){
    text=clean(text)
    for(let i=0;i<text.length;){
      let end=Math.min(text.length,i+1000)
      if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--
      const piece=text.slice(i,end),bytes=Buffer.byteLength(piece)
      s.output.push({seq:s.next++,stream,text:piece,bytes})
      s.bytes+=bytes;i=end
      while(s.bytes>maxOutput||s.output.length>512)s.bytes-=s.output.shift()!.bytes
    }
    this.notify(s)
  }
  private prune(){
    const finished=[...this.sessions.values()].filter(s=>!active(s)).sort((a,b)=>a.created-b.created)
    while(finished.length>maxFinished){
      const expired=finished.shift()!
      this.sessions.delete(expired.id)
      this.notifyStatus(expired,{status:'unavailable',exitCode:null})
    }
  }
  private wait(s:Session,ms:number,signal?:AbortSignal){
    if(!ms||!active(s))return Promise.resolve()
    signal?.throwIfAborted()
    return new Promise<void>((resolve,reject)=>{
      const done=()=>{clearTimeout(timer);s.listeners.delete(done);signal?.removeEventListener('abort',abort);resolve()}
      const abort=()=>{clearTimeout(timer);s.listeners.delete(done);signal?.removeEventListener('abort',abort);reject(signal?.reason)}
      const timer=setTimeout(done,ms)
      s.listeners.add(done);signal?.addEventListener('abort',abort,{once:true})
      if(signal?.aborted)abort()
    })
  }
  private cursor(s:Session,value?:string){
    if(value===undefined)return 0
    let parsed:unknown
    try{parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'))}catch{throw new Error('Invalid terminal cursor.')}
    if(!Array.isArray(parsed)||parsed[0]!==s.id||!Number.isSafeInteger(parsed[1])||parsed[1]<0||parsed[1]>s.next)throw new Error('Invalid terminal cursor.')
    return parsed[1] as number
  }
  private page(s:Session,from:number){
    const earliest=s.output[0]?.seq??s.next
    let next=Math.max(from,earliest),bytes=0
    const output:{stream:Output['stream'];text:string}[]=[]
    for(const chunk of s.output){
      if(chunk.seq<next)continue
      const entry={stream:chunk.stream,text:chunk.text}
      const size=Buffer.byteLength(JSON.stringify(entry))+1
      if(bytes+size>10000)break
      output.push(entry);bytes+=size;next=chunk.seq+1
    }
    return {id:s.id,status:s.status,exitCode:s.exitCode,shell:s.shell,cwd:s.cwd,
      output,nextCursor:Buffer.from(JSON.stringify([s.id,next])).toString('base64url'),hasMore:next<s.next,truncated:from<earliest}
  }
  async start(scope:TerminalScope,command:string,cwd:string,waitMs:number,signal:AbortSignal){
    signal.throwIfAborted()
    if(this.closing||this.starting+[...this.sessions.values()].filter(active).length>=maxLive)throw new Error('AI terminal has reached its active process limit.')
    this.starting++
    let launched:Awaited<ReturnType<WindowsTerminalLauncher['open']>>
    try{launched=await this.launcher.open(command,cwd)}finally{this.starting--}
    const child=launched.process
    let complete!:()=>void
    const s:Session={id:randomUUID(),scope,command,cwd,shell:launched.shell,process:child,status:'starting',exitCode:null,
      output:[],bytes:0,next:0,stopRequested:false,created:Date.now(),listeners:new Set(),done:new Promise(resolve=>{complete=resolve})}
    this.sessions.set(s.id,s)
    const stdout=new StringDecoder('utf8'),stderr=new StringDecoder('utf8')
    let handshake=''
    child.stdin.on('error',()=>undefined)
    child.stdout.on('data',data=>this.append(s,'stdout',stdout.write(data)))
    child.stderr.on('data',data=>{
      const text=stderr.write(data)
      if(s.status==='starting'&&!s.stopRequested){
        handshake+=text
        const line=handshake.indexOf('\n')
        if(line<0&&handshake.length<512)return
        if(line>=0&&handshake.slice(0,line).trim()==='TIDECODE_TERMINAL_READY'){
          s.status='running';this.notifyStatus(s);this.notify(s);this.append(s,'stderr',handshake.slice(line+1));handshake='';return
        }
        this.append(s,'stderr',handshake);handshake='';return
      }
      this.append(s,'stderr',text)
    })
    child.once('error',error=>{this.append(s,'stderr',error.message)})
    let pipeTimeout:ReturnType<typeof setTimeout>|undefined,unconfirmed=false
    child.once('exit',()=>{pipeTimeout=setTimeout(()=>{
      unconfirmed=true;child.stdout.destroy();child.stderr.destroy()
    },1500)})
    child.once('close',code=>{
      clearTimeout(pipeTimeout)
      this.append(s,'stdout',stdout.end());this.append(s,'stderr',handshake+stderr.end())
      s.status=unconfirmed?'failed':s.stopRequested?'stopped':s.status==='starting'||code===null?'failed':'exited'
      if(unconfirmed)this.append(s,'stderr','Terminal launcher ended before inherited output handles closed; process cleanup was not confirmed.')
      s.exitCode=code;s.finished=Date.now();this.notifyStatus(s);this.notify(s);complete();this.prune()
    })
    try{
      if(this.closing)throw new Error('AI terminal is closing.')
      signal.throwIfAborted()
      const deadline=Date.now()+5000
      while(s.status==='starting'&&Date.now()<deadline)await this.wait(s,Math.max(1,deadline-Date.now()),signal)
      if(s.status==='starting'){await this.stop(s);throw new Error('Terminal launcher did not acknowledge startup.')}
      const waitUntil=Date.now()+waitMs
      while(active(s)&&Date.now()<waitUntil)await this.wait(s,Math.max(1,waitUntil-Date.now()),signal)
      return this.page(s,0)
    }catch(error){await this.stop(s);throw error}
  }
  async monitor(scope:TerminalScope,id:string,cursor:string|undefined,waitMs:number,signal:AbortSignal){
    const s=this.get(scope,id),from=this.cursor(s,cursor)
    const deadline=Date.now()+waitMs
    while(active(s)&&from>=s.next&&Date.now()<deadline)await this.wait(s,Math.max(1,deadline-Date.now()),signal)
    signal.throwIfAborted()
    return this.page(s,from)
  }
  async terminate(scope:TerminalScope,id:string,cursor?:string){
    const s=this.get(scope,id),from=this.cursor(s,cursor)
    await this.stop(s)
    return this.page(s,from)
  }
  async terminateOwned(owner:object,threadId:string,id:string){
    const s=this.sessions.get(id)
    if(!s||s.scope.owner!==owner||s.scope.threadId!==threadId)throw new Error('Terminal process is no longer available.')
    await this.stop(s)
    return {status:s.status,exitCode:s.exitCode}
  }
  private async stop(s:Session){
    if(!active(s))return
    s.stopRequested=true
    s.process.stdin.end()
    const timer=setTimeout(()=>{if(active(s)){try{s.process.kill()}catch{/* The launcher may already have exited. */}}},1500)
    try{await s.done}finally{clearTimeout(timer)}
  }
  async stopMatching(match:(scope:TerminalScope)=>boolean){
    await Promise.all([...this.sessions.values()].filter(s=>match(s.scope)).map(s=>this.stop(s)))
  }
  async close(){
    this.closing=true
    await this.stopMatching(()=>true)
    await this.launcher.close()
  }
}
