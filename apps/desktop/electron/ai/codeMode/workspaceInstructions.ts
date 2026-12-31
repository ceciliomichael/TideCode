import { codeModeToolCall } from '../../../src/shared/pythonToolExamples.ts'
import type { Stats } from 'node:fs'
import { detectProjectInstructionFiles } from '../../chat/projectExample.ts'
import { inspectProjectTarget, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
import { protectControlRead } from './locations.ts'
import { createReadOnlyRegistry } from './registry.ts'
import type { PreflightCall } from './preflight.ts'

type CachedFile = { name:string; fingerprint:string; calls:PreflightCall[]; bytes:number }
type CachedThread = { root:string; files:CachedFile[]; bytes:number }
const signature = (info:Stats) => JSON.stringify([info.dev,info.ino,info.birthtimeMs,info.mtimeMs,info.ctimeMs,info.size])
const maxCacheBytes = 1024*1024
type FilePage={kind:'file';path:string;text:string;revision:string;startLine:number;endLine:number;totalLines:number;limited:boolean}
function isPage(value:unknown,name:string,startLine:number):value is FilePage{
  if(!value||typeof value!=='object')return false
  const page=value as Partial<FilePage>
  return page.kind==='file'&&page.path===name&&typeof page.text==='string'&&typeof page.revision==='string'&&
    page.startLine===startLine&&typeof page.endLine==='number'&&Number.isInteger(page.endLine)&&page.endLine>=startLine&&
    typeof page.totalLines==='number'&&Number.isInteger(page.totalLines)&&page.totalLines>=page.endLine
}

/** Real guarded Read calls, hidden from activity, cached while unchanged.
 * Current names are detected whenever a project turn begins. */
export class WorkspaceInstructionCache {
  private readonly threads = new Map<string,CachedThread>()

  async read(threadId:string,root:string|null,signal:AbortSignal):Promise<PreflightCall[]> {
    if(!root){this.threads.delete(threadId);return []}
    signal.throwIfAborted()
    const names=await detectProjectInstructionFiles(root)
    const previous=this.threads.get(threadId)
    const files:CachedFile[]=[]
    const dispatch=createReadOnlyRegistry(async()=>root)
    let totalBytes=0,totalCalls=0
    for(const name of names){
      signal.throwIfAborted()
      const before=await inspectProjectTarget(root,[name])
      if(!before.info.isFile())throw new WorkspaceAccessError('Workspace instruction file is unavailable: '+name)
      protectControlRead(before.target)
      // Empty instruction files provide no model context and need no Read call.
      if(before.info.size===0)continue
      const fingerprint=signature(before.info)
      const cached=previous?.root===root?previous.files.find(file=>file.name===name&&file.fingerprint===fingerprint):undefined
      if(cached){files.push(cached);totalBytes+=cached.bytes;totalCalls+=cached.calls.length;continue}
      const calls:PreflightCall[]=[]
      let bytes=0,startLine=1,revision:string|undefined
      for(;;){
        signal.throwIfAborted()
        if(++totalCalls>256)throw new WorkspaceAccessError('Workspace instruction files exceed the read page limit. Shorten them before continuing.')
        const args={path:name,startLine,lineCount:500}
        const result=await dispatch('read',args,signal)
        if(!isPage(result,name,startLine))throw new WorkspaceAccessError('Could not completely read workspace instruction file: '+name)
        if(revision!==undefined&&revision!==result.revision)throw new WorkspaceAccessError('Workspace instruction file changed during Read: '+name+'. Retry.')
        revision=result.revision
        const input={code:codeModeToolCall('read',args)}
        const call:PreflightCall={toolName:"exec",input,result}
        const size=Buffer.byteLength(JSON.stringify(call))
        bytes+=size;totalBytes+=size
        if(totalBytes>2_000_000)throw new WorkspaceAccessError('Workspace instruction files exceed the request limit. Shorten them before continuing.')
        calls.push(call)
        if(result.endLine===result.totalLines)break
        startLine=result.endLine+1
      }
      const after=await inspectProjectTarget(root,[name])
      if(signature(after.info)!==fingerprint)throw new WorkspaceAccessError('Workspace instruction file changed during Read: '+name+'. Retry.')
      // Treat whitespace-only files as absent for provider preflight. Keep the
      // unchanged fingerprint cached so they are not read on every turn.
      const hasInstructions=calls.some(call=>(call.result as FilePage).text.trim().length>0)
      files.push({name,fingerprint,calls:hasInstructions?calls:[],bytes:hasInstructions?bytes:0})
    }
    signal.throwIfAborted()
    if(totalBytes>2_000_000||totalCalls>256)throw new WorkspaceAccessError('Workspace instruction files exceed the request limit. Shorten them before continuing.')
    this.threads.delete(threadId)
    if(files.length&&totalBytes<=maxCacheBytes){
      this.threads.set(threadId,{root,files,bytes:totalBytes})
      let bytes=[...this.threads.values()].reduce((sum,item)=>sum+item.bytes,0)
      while(this.threads.size>16||bytes>maxCacheBytes){
        const oldest=this.threads.keys().next().value!
        bytes-=this.threads.get(oldest)!.bytes
        this.threads.delete(oldest)
      }
    }
    return files.flatMap(file=>file.calls)
  }
}
