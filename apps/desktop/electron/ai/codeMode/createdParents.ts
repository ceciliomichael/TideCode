import type { Stats } from 'node:fs'
import { mkdir, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { inspectProjectTarget, parseProjectReference, sameEntry, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'

export type CreatedParent = { path: string; dev: number; ino: number; birthtimeMs: number; mode:number; mtime:number; atime:number }
const missing = (error:unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
const changed = () => new WorkspaceAccessError('The destination parent changed since preparation. Request a fresh create.')
export function parentIdentity(relative:string, info:Stats):CreatedParent {
  if(!info.ino || !info.isDirectory()) throw changed()
  return {path:relative,dev:info.dev,ino:info.ino,birthtimeMs:info.birthtimeMs,mode:info.mode&0o777,mtime:info.mtimeMs,atime:info.atimeMs}
}
export function sameParent(identity:CreatedParent, info:Stats) {
  return info.isDirectory() && identity.dev===info.dev && identity.ino===info.ino && identity.birthtimeMs===info.birthtimeMs
}

/** Resolve only existing, ordinary parent directories, without creating anything. */
export async function prepareParents(root:string, parts:string[]) {
  let anchor=await inspectProjectTarget(root,[])
  for(let depth=1;depth<=parts.length;depth++) {
    try {
      const next=await inspectProjectTarget(root,parts.slice(0,depth))
      if(!next.info.isDirectory()) throw new WorkspaceAccessError('The destination parent is not a directory.')
      anchor=next
    } catch(error) {
      if(!missing(error)) throw error
      return {anchor,depth:depth-1,missing:parts.slice(depth-1)}
    }
  }
  return {anchor,depth:parts.length,missing:[] as string[]}
}

/** Exclusive mkdir at each level. Check the prior directory identity before
 * descending, and track only directories this operation created. Never recurse
 * over other files when cleaning up, including after an interrupted create. */
export async function createParents(root:string, parts:string[], prepared:Awaited<ReturnType<typeof prepareParents>>, signal:AbortSignal, owned:CreatedParent[]) {
  let parent=await inspectProjectTarget(root,parts.slice(0,prepared.depth))
  if(!sameEntry(parent.info,prepared.anchor.info))throw changed()
  for(let i=prepared.depth;i<parts.length;i++) {
    signal.throwIfAborted()
    const latest=await inspectProjectTarget(root,parts.slice(0,i))
    if(!sameEntry(parent.info,latest.info))throw changed()
    const nextParts=parts.slice(0,i+1)
    try { await mkdir(path.join(latest.target,parts[i])) }
    catch(error) { if((error as NodeJS.ErrnoException)?.code==='EEXIST')throw changed();throw error }
    const next=await inspectProjectTarget(root,nextParts)
    owned.push(parentIdentity(nextParts.join('/'),next.info))
    if(!sameEntry(latest.info,(await inspectProjectTarget(root,parts.slice(0,i))).info))throw changed()
    parent=next
  }
  signal.throwIfAborted()
  return parent
}

/** Remove only the exact owned directory, and only when empty. An externally
 * replaced or populated parent belongs to the workspace, not the journal. */
export async function removeOwnedParent(root:string, identity:CreatedParent) {
  let target:Awaited<ReturnType<typeof inspectProjectTarget>>
  try {target=await inspectProjectTarget(root,parseProjectReference(identity.path))}
  catch(error){if(missing(error))return;throw error}
  if(!sameParent(identity,target.info))return
  try {await rmdir(target.target)}
  catch(error){if(!missing(error)&&!['ENOTEMPTY','EEXIST'].includes((error as NodeJS.ErrnoException)?.code??''))throw error}
}

export async function restoreOwnedParent(root:string, relative:string) {
  const parts=parseProjectReference(relative)
  if(!parts.length)throw changed()
  try {
    const current=await inspectProjectTarget(root,parts)
    if(!current.info.isDirectory())throw changed()
    return undefined
  }catch(error){if(!missing(error))throw error}
  const parent=await inspectProjectTarget(root,parts.slice(0,-1))
  if(!parent.info.isDirectory())throw changed()
  try{await mkdir(path.join(parent.target,parts.at(-1)!))}
  catch(error){
    if((error as NodeJS.ErrnoException)?.code!=='EEXIST')throw error
    const current=await inspectProjectTarget(root,parts)
    if(!current.info.isDirectory())throw changed()
    return undefined
  }
  const current=await inspectProjectTarget(root,parts)
  if(!sameEntry(parent.info,(await inspectProjectTarget(root,parts.slice(0,-1))).info))throw changed()
  return parentIdentity(relative,current.info)
}
