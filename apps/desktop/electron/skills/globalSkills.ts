import { opendir, realpath } from 'node:fs/promises'
import { inspectProjectTarget, parseProjectReference } from '../projects/projectFilesystem.ts'
import type { GlobalSkillSource } from '../../src/shared/skills.ts'

const sources:Record<GlobalSkillSource,readonly string[]>={
  v1:['.tidecode','skills'],
  codex:['.codex','skills'],
  agents:['.agents','skills'],
  claude:['.claude','skills'],
}
export const globalSkillSources=Object.keys(sources) as GlobalSkillSource[]
const missing=(error:unknown)=>(error as NodeJS.ErrnoException)?.code==='ENOENT'
const privateOrDependency=(part:string)=>part.startsWith('.')||part==='node_modules'

export function globalSkillId(source:GlobalSkillSource,relative:string){
  const parts=parseProjectReference(relative)
  if(!parts.length||parts.some(privateOrDependency))throw new Error('Invalid global skill folder.')
  const id=source+'--'+encodeURIComponent(relative)
  if(id.length>512)throw new Error('Global skill path is too long.')
  return id
}

export function globalSkillReference(id:unknown):{source:GlobalSkillSource;relative:string}|undefined{
  if(typeof id!=='string')return undefined
  const match=/^(v1|codex|agents|claude)--(.+)$/.exec(id)
  if(!match)return undefined
  const source=match[1] as GlobalSkillSource
  let relative:string
  try{relative=decodeURIComponent(match[2])}catch{throw new Error('Invalid global skill identifier.')}
  if(globalSkillId(source,relative)!==id)throw new Error('Invalid global skill identifier.')
  return {source,relative}
}

export async function globalSkillRoot(home:string,source:GlobalSkillSource){
  const canonical=await realpath(home)
  try{
    const checked=await inspectProjectTarget(canonical,[...sources[source]])
    if(!checked.info.isDirectory())throw new Error('Global skills location is not a folder.')
    return checked.target
  }catch(error){if(missing(error))return undefined;throw error}
}

// Bounded breadth-first discovery under the four explicitly supported roots.
// Do not inspect app-private folders, symlinks, or supporting trees of a skill.
export async function discoverGlobalSkillFolders(root:string,source:GlobalSkillSource,signal?:AbortSignal){
  const queue=[''],folders:string[]=[]
  let scanned=0,limited=false
  outer:for(let index=0;index<queue.length;index++){
    signal?.throwIfAborted()
    const relative=queue[index],parts=parseProjectReference(relative)
    if(parts.length>12){limited=true;continue}
    let directory:string
    try{
      const checked=await inspectProjectTarget(root,parts)
      if(!checked.info.isDirectory())continue
      directory=checked.target
      if(relative){
        try{
          const file=await inspectProjectTarget(root,[...parts,'SKILL.md'])
          if(file.info.isFile()){folders.push(globalSkillId(source,relative));if(folders.length>=256){limited=true;break}continue}
        }catch(error){if(!missing(error))continue}
      }
    }catch{continue}
    try{
      const entries=await opendir(directory)
      for await(const entry of entries){
        signal?.throwIfAborted()
        if(++scanned>4096){limited=true;break outer}
        if(!entry.isDirectory()||privateOrDependency(entry.name))continue
        const child=relative?relative+'/'+entry.name:entry.name
        try{globalSkillId(source,child);queue.push(child)}catch{limited=true}
      }
    }catch(error){signal?.throwIfAborted();if(!missing(error))limited=true}
  }
  return {ids:folders.sort(),limited}
}
