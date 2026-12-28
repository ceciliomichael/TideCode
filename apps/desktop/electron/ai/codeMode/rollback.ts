import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { chmod, link, lstat, mkdir, mkdtemp, open, opendir, realpath, rmdir, unlink, utimes } from 'node:fs/promises'
import path from 'node:path'
import { hideActiveSaveStage, inspectProjectTarget, parseProjectReference, readProjectBytes, sameEntry, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
import { captureProjectFile, captureProjectFolder, moveDirectoryWithoutReplacing, recycleProjectEntry } from '../../projects/projectTransfer.ts'
import { decodeProjectText } from '../../projects/projectFilesystem.ts'
import { projectDocumentVersion, saveProjectDocumentBytes } from '../../projects/projectDocuments.ts'

export type SnapshotEntry = {
  path: string; kind: 'file' | 'directory'; bytes?: string
  mode: number; mtime: number; atime: number
}
export type Snapshot = SnapshotEntry[]
export interface RollbackOperation { path: string; before: Snapshot; after: Snapshot }
export interface RollbackChange { path: string; original: Snapshot; reverted: Snapshot }
export interface RollbackSession {
  id: string; threadId: string; turnId: string; tailId: string; projectId: string
  root: string | null; changes: RollbackChange[]
  state: 'undoing' | 'preview' | 'redoing' | 'blocked'; inflight: string | null; ownerPid?: number
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
const key = (relative: string) => process.platform === 'win32' ? relative.toLowerCase() : relative
export function overlaps(a: string, b: string) {
  a = key(a); b = key(b)
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/')
}
function within(relative: string, parent: string) {
  relative = key(relative); parent = key(parent)
  return relative === parent || relative.startsWith(parent + '/')
}
function checked(relative: string) {
  const parts = parseProjectReference(relative)
  if (!parts.length || parts.some(p => ['.git','.hg','.svn'].includes(p.toLowerCase()) || p.startsWith('.tidecode-save-')))
    throw new WorkspaceAccessError('Invalid rollback path.')
  return parts
}
const conflict = (relative: string) => new WorkspaceAccessError('Rollback conflict: ' + relative + '. The workspace changed; no conflicting entry was overwritten.')
const maxBytes = 64 * 1024 * 1024
const maxEntries = 2048

/** Capture exact primary file bytes, directory topology and supported metadata.
 * Never follow links, hard links, special files or repository metadata. */
export async function captureSnapshot(root: string, relative: string, signal?: AbortSignal): Promise<Snapshot> {
  const parts = checked(relative)
  const stack = [parts]; const result: Snapshot = []; let total = 0
  while (stack.length) {
    signal?.throwIfAborted()
    const current = stack.pop()!
    let inspected: Awaited<ReturnType<typeof inspectProjectTarget>>
    try { inspected = await inspectProjectTarget(root, current) }
    catch (error) { if (!result.length && missing(error)) return []; throw error }
    const { target, info } = inspected
    if (!info.ino || result.length + stack.length >= maxEntries) throw new WorkspaceAccessError('Rollback snapshot exceeds its entry limit.')
    const canonical = path.relative(root, await realpath(target)).split(path.sep).join('/')
    if (!within(canonical, relative)) throw conflict(relative)
    checked(canonical)
    const meta = { path: canonical, mode: info.mode & 0o777, mtime: info.mtimeMs, atime: info.atimeMs }
    if (info.isDirectory()) {
      result.push({ ...meta, kind: 'directory' })
      const dir = await opendir(target)
      for await (const entry of dir) {
        if (!entry.isFile() && !entry.isDirectory() || entry.isSymbolicLink()) throw new WorkspaceAccessError('Linked or special entries cannot be rolled back.')
        stack.push([...current, entry.name])
        if (stack.length + result.length >= maxEntries) throw new WorkspaceAccessError('Rollback snapshot exceeds its entry limit.')
      }
      if (!sameEntry(info, (await inspectProjectTarget(root,current)).info)) throw conflict(relative)
    } else {
      if (info.nlink !== 1) throw new WorkspaceAccessError('Linked files cannot be rolled back.')
      const saved = await readProjectBytes(root, canonical)
      if (!sameEntry(info,saved.info)) throw conflict(relative)
      total += saved.bytes.byteLength
      if (total > maxBytes) throw new WorkspaceAccessError('Rollback snapshot exceeds its byte limit.')
      result.push({ ...meta, kind: 'file', bytes: saved.bytes.toString('base64') })
    }
  }
  return result.sort((a,b)=>key(a.path).localeCompare(key(b.path)))
}
export function snapshotHash(snapshot: Snapshot) {
  if (snapshot.length === 1 && snapshot[0].kind === 'file') return createHash('sha256').update(Buffer.from(snapshot[0].bytes!,'base64')).digest('hex')
  return snapshot.length === 0 ? null : undefined
}
export function sameSnapshot(a: Snapshot,b: Snapshot) {
  if (a.length !== b.length) return false
  const indexed = new Map(b.map(entry => [key(entry.path), entry]))
  return a.every(entry => {
    const expected = indexed.get(key(entry.path))
    return expected && entry.kind === expected.kind && entry.path === expected.path && entry.mode === expected.mode && entry.bytes === expected.bytes &&
      (entry.kind === 'directory' || Math.abs(entry.mtime - expected.mtime) < 2)
  })
}
function sameContent(a:Snapshot,b:Snapshot){
  return sameSnapshot(a.map(entry=>({...entry,mtime:0})),b.map(entry=>({...entry,mtime:0})))
}
const subtree = (entries: Snapshot, target: string) => entries.filter(entry => within(entry.path,target))

/** Preflight the entire chain in reverse, then collapse it to one exact change
 * per disjoint root. No filesystem operation happens during planning. */
export async function planRollback(root: string, operations: RollbackOperation[]): Promise<RollbackChange[]> {
  if(Buffer.byteLength(JSON.stringify(operations))>maxBytes || operations.reduce((n,op)=>n+op.before.length+op.after.length,0)>maxEntries)throw new WorkspaceAccessError('Rollback is too large. Revert a shorter range.')
  const roots: string[] = []
  for (const op of operations) {
    checked(op.path)
    if (roots.some(parent => within(op.path,parent))) continue
    for (let i=roots.length-1;i>=0;i--) if (within(roots[i],op.path)) roots.splice(i,1)
    roots.push(op.path)
  }
  const originals = new Map<string,Snapshot>()
  let state: Snapshot = []
  for (const relative of roots) {
    const snapshot = await captureSnapshot(root,relative)
    originals.set(relative,snapshot); state.push(...snapshot)
  }
  for (const op of [...operations].reverse()) {
    if (!sameSnapshot(subtree(state,op.path),op.after)) throw conflict(op.path)
    state = [...state.filter(entry => !within(entry.path, op.path)), ...op.before]
  }
  const changes = roots.map(relative => ({path:relative,original:originals.get(relative)!,reverted:subtree(state,relative)}))
  const result = changes.filter(change=>!sameSnapshot(change.original,change.reverted))
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes || result.reduce((n,c)=>n+c.original.length+c.reverted.length,0)>maxEntries)
    throw new WorkspaceAccessError('Rollback is too large. Revert a shorter range.')
  return result
}

async function restoreMetadata(filename: string, entry: SnapshotEntry) {
  await utimes(filename,new Date(entry.atime),new Date(entry.mtime))
  await chmod(filename,entry.mode)
}

/** Publish a complete snapshot from a same-volume staging directory. File links
 * and the Windows exclusive directory rename do not overwrite a racing target. */
async function publishAbsent(root: string, relative: string, desired: Snapshot) {
  const rootEntry = desired.find(entry=>key(entry.path)===key(relative))
  if (!rootEntry) throw new WorkspaceAccessError('Missing rollback root entry.')
  const parts = checked(rootEntry.path)
  const parent = await inspectProjectTarget(root,parts.slice(0,-1))
  if (!parent.info.isDirectory()) throw conflict(relative)
  const stage = await mkdtemp(path.join(parent.target,'.tidecode-save-rollback-'))
  const stageIdentity = await lstat(stage)
  const material = path.join(stage,'entry')
  const reveal=hideActiveSaveStage(stage)
  const created: {name:string;directory:boolean;info:Stats}[] = []
  try {
    for (const entry of [...desired].sort((a,b)=>a.path.split('/').length-b.path.split('/').length)) {
      checked(entry.path)
      if (!within(entry.path,rootEntry.path)) throw conflict(relative)
      const suffix=entry.path.slice(rootEntry.path.length).replace(/^\//,'')
      const filename=suffix?path.join(material,...suffix.split('/')):material
      if (entry.kind==='directory') { await mkdir(filename); created.push({name:filename,directory:true,info:await lstat(filename)}) }
      else {
        const fd=await open(filename,'wx',entry.mode)
        created.push({name:filename,directory:false,info:await fd.stat()})
        try { await fd.writeFile(Buffer.from(entry.bytes!,'base64')); await fd.sync() } finally { await fd.close() }
        await restoreMetadata(filename,entry)
      }
    }
    for (const entry of [...desired].reverse().filter(e=>e.kind==='directory')) {
      const suffix=entry.path.slice(rootEntry.path.length).replace(/^\//,'')
      await restoreMetadata(suffix?path.join(material,...suffix.split('/')):material,entry)
    }
    const currentParent=await inspectProjectTarget(root,parts.slice(0,-1))
    if (!sameEntry(parent.info,currentParent.info)) throw conflict(relative)
    if ((await captureSnapshot(root,relative)).length) throw conflict(relative)
    const destination=path.join(currentParent.target,parts.at(-1)!)
    if(!created[0]||!sameEntry(created[0].info,await lstat(material)))throw conflict(relative)
    if(rootEntry.kind==='directory') { await moveDirectoryWithoutReplacing(material,destination); created.length=0 }
    else { await link(material,destination); if(!sameEntry(created[0].info,await lstat(material)))throw conflict(relative); await unlink(material); created.length=0 }
  } finally {
    // Only clean the stage's own known entries; never recurse over surprises.
    if (await lstat(stage).then(info=>sameEntry(info,stageIdentity),()=>false)) {
      for (const entry of created.reverse()) {
        try { if(!sameEntry(entry.info,await lstat(entry.name)))continue; if(entry.directory) await rmdir(entry.name); else await unlink(entry.name) } catch { /* Recoverable staged bytes remain on disk. */ }
      }
      await rmdir(stage).catch(()=>undefined)
    }
    reveal()
  }
}

export async function verifyRollback(root: string, changes: RollbackChange[], reverted: boolean) {
  for (const change of changes) {
    if (!sameSnapshot(await captureSnapshot(root,change.path),reverted?change.reverted:change.original)) throw conflict(change.path)
  }
}

/** Each effect is journaled by the caller before publication. Recycle never
 * permanently deletes. A failed insertion retains recoverable original bytes. */
async function applyChange(root: string, change: RollbackChange, current: Snapshot, desired: Snapshot, recycle: (target:string)=>Promise<void>) {
  if (sameSnapshot(current,desired)) return
  const now=await captureSnapshot(root,change.path)
  if (!sameSnapshot(now,current)) throw conflict(change.path)
  if(current.length===1 && desired.length===1 && current[0].kind==='file' && desired[0].kind==='file' && current[0].path===desired[0].path) {
    const before=Buffer.from(current[0].bytes!,'base64'), after=Buffer.from(desired[0].bytes!,'base64')
    let text=true
    try { decodeProjectText(before); decodeProjectText(after) } catch { text=false }
    if(text) {
      const saved=await readProjectBytes(root,current[0].path)
      if(!saved.bytes.equals(before)) throw conflict(change.path)
      await saveProjectDocumentBytes(root,current[0].path,projectDocumentVersion(saved),after,new AbortController().signal)
      const checkedFile=await readProjectBytes(root,desired[0].path)
      if(!checkedFile.bytes.equals(after)) throw conflict(change.path)
      const target=await inspectProjectTarget(root,checked(desired[0].path))
      if(!sameEntry(checkedFile.info,target.info))throw conflict(change.path)
      await restoreMetadata(target.target,desired[0])
      return
    }
  }
  if(current.length) {
    const entry=current.find(e=>key(e.path)===key(change.path))!
    const captured=entry.kind==='directory'?await captureProjectFolder(root,entry.path):await captureProjectFile(root,entry.path)
    if(!sameSnapshot(await captureSnapshot(root,change.path),current)) throw conflict(change.path)
    await recycleProjectEntry(root,captured,recycle)
    if((await captureSnapshot(root,change.path)).length) throw conflict(change.path)
  }
  if(desired.length) await publishAbsent(root,change.path,desired)
}

/** For normal undo/redo require the complete expected state first. Recovery
 * accepts only a known original/reverted state, or a journaled absent midpoint. */
export async function executeRollback(session: RollbackSession, redo: boolean, recover: boolean,
  mark: (state: RollbackSession['state'], inflight: string|null)=>Promise<void>, recycle:(path:string)=>Promise<void>, allowAbsent=false) {
  const root=session.root
  if(!root) { await mark(redo?'redoing':'preview',null);return }
  const ordered=redo?[...session.changes].reverse():session.changes
  const planned: {change:RollbackChange;current:Snapshot;desired:Snapshot}[]=[]
  for(const change of ordered) {
    const current=await captureSnapshot(root,change.path)
    const from=redo?change.reverted:change.original, desired=redo?change.original:change.reverted
    if(!sameSnapshot(current,from) && !(recover && (sameSnapshot(current,desired) || (allowAbsent && (sameContent(current,from)||sameContent(current,desired)||(!current.length && session.inflight===change.path)))))) throw conflict(change.path)
    planned.push({change,current,desired})
  }
  const state=redo?'redoing':'undoing'
  for(const {change,current,desired} of planned) {
    if(sameSnapshot(current,desired)) continue
    await mark(state,change.path)
    await applyChange(root,change,current,desired,recycle)
    if(!sameSnapshot(await captureSnapshot(root,change.path),desired)) throw conflict(change.path)
    await mark(state,null)
  }
  await mark(redo?'redoing':'preview',null)
}
