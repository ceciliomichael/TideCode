import { decodeProjectText, inspectProjectTarget, normalizeProjectLineEndings, parseProjectReference, readProjectBytes, sameEntry } from '../../projects/projectFilesystem.ts'
import { absoluteToolPath, protectControlRead } from './locations.ts'
import { visionMediaType } from './imageRead.ts'
import type { Stats } from 'node:fs'
import type { WorkspaceEntry } from '../../../src/shared/projectWorkspace.ts'

const maxFileBytes = 256 * 1024
const maxPageBytes = 2 * 1024 * 1024
const cacheLimit = 512
const counts = new Map<string, { info: Stats; totalLines?: number }>()

function unchanged(a: Stats, b: Stats) {
  return sameEntry(a,b) && a.size===b.size && a.mtimeMs===b.mtimeMs && a.ctimeMs===b.ctimeMs
}

/** Optional metadata: never recurse, count only bounded UTF-8 text, and do not
 * make inaccessible, binary, oversized or changing files fail a directory page. */
export async function withLineCounts(root:string, relative:string, entries:WorkspaceEntry[], signal:AbortSignal, skillScope:boolean) {
  const result: (WorkspaceEntry & {totalLines?:number})[] = []
  let remaining = maxPageBytes
  const deadline = Date.now()+500
  for (let offset=0;offset<entries.length;offset+=8) {
    signal.throwIfAborted()
    const batch = await Promise.all(entries.slice(offset,offset+8).map(async entry=>{
      if(entry.kind!=='file'||Date.now()>deadline||visionMediaType(entry.name))return entry
      const child=relative?relative+'/'+entry.name:entry.name
      const absolute=absoluteToolPath(root,child)
      try {
        if(!skillScope)protectControlRead(absolute)
        const {info}=await inspectProjectTarget(root,parseProjectReference(child))
        signal.throwIfAborted()
        if(!info.isFile()||(skillScope&&info.nlink>1)||info.size>maxFileBytes)return entry
        const cached=counts.get(absolute)
        if(cached&&unchanged(cached.info,info))return cached.totalLines===undefined?entry:{...entry,totalLines:cached.totalLines}
        if(Date.now()>deadline||info.size>remaining)return entry
        remaining-=info.size
        const stored=await readProjectBytes(root,child,info.size)
        signal.throwIfAborted()
        if(!unchanged(info,stored.info)||(skillScope&&stored.info.nlink>1))return entry
        let totalLines:number|undefined
        try {
          const text=normalizeProjectLineEndings(decodeProjectText(stored.bytes))
          totalLines=1
          for(let i=text.indexOf('\n');i>=0;i=text.indexOf('\n',i+1))totalLines++
        } catch { /* Binary or unsupported text. */ }
        counts.delete(absolute)
        if(counts.size>=cacheLimit)counts.delete(counts.keys().next().value!)
        counts.set(absolute,{info:stored.info,totalLines})
        return totalLines===undefined?entry:{...entry,totalLines}
      } catch {
        signal.throwIfAborted()
        return entry
      }
    }))
    result.push(...batch)
  }
  return result
}
