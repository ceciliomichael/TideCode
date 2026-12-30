import { createHash } from 'node:crypto'
import type { ComposerDraft } from '../../../src/shared/composerMentions.ts'
import type { Stats } from 'node:fs'
import { chmod, link, lstat, mkdir, mkdtemp, open, opendir, realpath, rmdir, unlink, utimes } from 'node:fs/promises'
import path from 'node:path'
import { hideActiveSaveStage, inspectProjectTarget, parseProjectReference, readProjectBytes, sameEntry, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
import { captureProjectFile, captureProjectFolder, moveDirectoryWithoutReplacing, recycleProjectEntry } from '../../projects/projectTransfer.ts'
import { decodeProjectText } from '../../projects/projectFilesystem.ts'
import { projectDocumentVersion, saveProjectDocumentBytes } from '../../projects/projectDocuments.ts'
import { removeOwnedParent, restoreOwnedParent, type CreatedParent } from './createdParents.ts'

export type SnapshotEntry = {
  path: string; kind: 'file' | 'directory'; bytes?: string
  mode: number; mtime: number; atime: number
  /** Implicit directories owned by the file creation, not recursive snapshots. */
  createdParents?: CreatedParent[]
}
export type Snapshot = SnapshotEntry[]
export interface RollbackOperation { root?: string; path: string; before: Snapshot; after: Snapshot }
export interface RollbackChange { root?: string; path: string; original: Snapshot; reverted: Snapshot; redoTarget?: Snapshot; undoDisplace?: boolean; redoSource?: Snapshot; redoPrepared?: true; createdParent?: CreatedParent }
export interface RollbackSession {
  id: string; threadId: string; turnId: string; tailId: string; projectId: string
  root: string | null; changes: RollbackChange[]
  state: 'undoing' | 'preview' | 'redoing' | 'blocked'; inflight: string | null; ownerPid?: number; draft?: ComposerDraft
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
const snapshotEntries=(snapshot:Snapshot)=>snapshot.reduce((count,entry)=>count+1+(entry.createdParents?.length??0),0)
const changeEntries=(change:RollbackChange)=>snapshotEntries(change.original)+snapshotEntries(change.reverted)+snapshotEntries(change.redoTarget??[])+snapshotEntries(change.redoSource??[])+(change.createdParent?1:0)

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

/** Snapshot live roots, then reverse the selected thread's exact before
 * snapshots. Newer work is intentionally displaced by explicit Revert, never
 * by an automatic recovery or an unjournaled overwrite. */
function validateTopology(relative:string, snapshot:Snapshot) {
  if(!snapshot.length)return
  const entries=new Map(snapshot.map(entry=>[key(entry.path),entry]))
  if(entries.size!==snapshot.length||!entries.has(key(relative)))throw conflict(relative)
  for(const entry of snapshot) {
    checked(entry.path)
    if(!within(entry.path,relative))throw conflict(relative)
    if(key(entry.path)!==key(relative)){
      const parent=entry.path.slice(0,entry.path.lastIndexOf('/'))
      if(entries.get(key(parent))?.kind!=='directory')throw conflict(relative)
    }
  }
}
export function rollbackDisplayPath(change:Pick<RollbackChange,'root'|'path'>,relative=change.path) {
  return change.root?path.join(change.root,...checked(relative)):relative
}
function checkedRoot(root:string|null,change:Pick<RollbackChange,'root'|'path'>) {
  if(change.root&&(!path.isAbsolute(change.root)||path.relative(path.parse(change.root).root,change.root)!==''))throw conflict(change.path)
  const actual=change.root??root
  if(!actual)throw conflict(change.path)
  return actual
}
export async function planRollback(root: string|null, operations: RollbackOperation[]): Promise<RollbackChange[]> {
  if(Buffer.byteLength(JSON.stringify(operations))>maxBytes || operations.reduce((n,op)=>n+snapshotEntries(op.before)+snapshotEntries(op.after),0)>maxEntries)throw new WorkspaceAccessError('Rollback is too large. Revert a shorter range.')
  const groups=new Map<string,{actual:string;operations:RollbackOperation[]}>()
  for(const op of operations){
    const actual=checkedRoot(root,op),identity=key(actual)
    const group=groups.get(identity)??{actual,operations:[]}
    group.operations.push(op);groups.set(identity,group)
  }
  const combined:RollbackChange[]=[]
  for(const {actual,operations:group} of groups.values()){
    const changes=await planRootRollback(actual,group)
    combined.push(...changes.map(change=>group[0].root?{...change,root:actual}:change))
  }
  if(Buffer.byteLength(JSON.stringify(combined))>maxBytes||combined.reduce((n,c)=>n+changeEntries(c),0)>maxEntries)throw new WorkspaceAccessError('Rollback is too large. Revert a shorter range.')
  return combined
}
async function planRootRollback(root: string, operations: RollbackOperation[]): Promise<RollbackChange[]> {
  if(Buffer.byteLength(JSON.stringify(operations))>maxBytes || operations.reduce((n,op)=>n+snapshotEntries(op.before)+snapshotEntries(op.after),0)>maxEntries)throw new WorkspaceAccessError('Rollback is too large. Revert a shorter range.')
  const roots: string[] = []
  for (const op of operations) {
    checked(op.path)
    if (roots.some(parent => within(op.path,parent))) continue
    for (let i=roots.length-1;i>=0;i--) if (within(roots[i],op.path)) roots.splice(i,1)
    roots.push(op.path)
  }
  const implicit=new Map<string,CreatedParent>()
  for(const op of operations)for(const entry of op.after)for(const parent of entry.createdParents??[]){
    checked(parent.path)
    if(key(parent.path)===key(op.path)||!within(op.path,parent.path))throw conflict(parent.path)
    implicit.set(key(parent.path),parent)
  }
  const ownedWithinRoots=(relative:string)=>roots.some(root=>within(relative,root))
  const originals = new Map<string,Snapshot>()
  let state: Snapshot = []
  for (const relative of roots) {
    const snapshot = await captureSnapshot(root,relative)
    originals.set(relative,snapshot); state.push(...snapshot)
  }
  const displaced = new Set<string>()
  for (const op of [...operations].reverse()) {
    validateTopology(op.path,op.before);validateTopology(op.path,op.after)
    if (!sameSnapshot(subtree(state,op.path),op.after)) {
      const affected=roots.find(relative=>within(op.path,relative))
      if(affected)displaced.add(affected)
    }
    state = [...state.filter(entry => !within(entry.path, op.path)), ...op.before]
    // A later explicit directory mutation may already cover these parents.
    // Remove the implicit empty ancestors from its simulated inverse state.
    for(const entry of op.after)for(const parent of [...(entry.createdParents??[])].reverse()) {
      if(ownedWithinRoots(parent.path)&&!state.some(e=>key(e.path)!==key(parent.path)&&within(e.path,parent.path)))
        state=state.filter(e=>key(e.path)!==key(parent.path)||e.kind!=='directory')
    }
  }
  // A chat's redo restores its own historical after-snapshot, not whichever
  // version happened to exist on disk when its Revert was requested.
  let historicalAfter=state
  for(const op of operations) {
    historicalAfter=[...historicalAfter.filter(entry=>!within(entry.path,op.path)),...op.after]
    for(const entry of op.after)for(const parent of entry.createdParents??[]){
      if(ownedWithinRoots(parent.path)&&!historicalAfter.some(e=>key(e.path)===key(parent.path)))
        historicalAfter.push({path:parent.path,kind:'directory',mode:parent.mode,mtime:parent.mtime,atime:parent.atime})
    }
  }
  const changes:RollbackChange[] = roots.map(relative => {
    const original=originals.get(relative)!,reverted=subtree(state,relative),after=subtree(historicalAfter,relative)
    return {path:relative,original,reverted,...(!sameSnapshot(original,after)?{redoTarget:after}:{}),...(displaced.has(relative)?{undoDisplace:true}:{})}
  })
  const result = changes.filter(change=>!sameSnapshot(change.original,change.reverted)||!sameSnapshot(change.redoTarget??change.original,change.reverted))
  for(const change of result){
    validateTopology(change.path,change.reverted)
    validateTopology(change.path,change.redoTarget??change.original)
    if(change.reverted.length||change.redoTarget?.length){
      const parentParts=checked(change.path).slice(0,-1)
      try {
        const parent=await inspectProjectTarget(root,parentParts)
        if(!parent.info.isDirectory())throw conflict(change.path)
      } catch(error) {
        if(!missing(error)||!implicit.has(key(parentParts.join('/'))))throw error
      }
    }
  }
  // Separate shallow parent changes from normal file snapshots. Undo removes
  // them after files, and only by identity + empty rmdir. Redo restores them
  // before publishing files, allowing unrelated siblings to remain untouched.
  for(const parent of [...implicit.values()].filter(parent=>!ownedWithinRoots(parent.path)).sort((a,b)=>b.path.split('/').length-a.path.split('/').length)) {
    result.push({path:parent.path,original:[],reverted:[],createdParent:parent})
  }
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes || result.reduce((n,c)=>n+changeEntries(c),0)>maxEntries)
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

/** Capture the exact current state of every affected root before an explicit
 * redo. Persist this plan atomically before touching any of those roots.
 * Only this user-authorized redo may displace newer workspace entries. */
export async function planRedo(session: RollbackSession): Promise<RollbackChange[]> {
  if(session.state!=='preview'||session.inflight!==null)throw new WorkspaceAccessError('The revert preview is not ready.')
  const changes: RollbackChange[]=[]
  for(const change of session.changes) {
    if(change.createdParent){
      // Directory presence is not a recursive snapshot or grounds to displace
      // anything during redo. Refuse files/links before touching the workspace.
      try {if(!(await inspectProjectTarget(checkedRoot(session.root,change),checked(change.path))).info.isDirectory())throw conflict(change.path)}
      catch(error){if(!missing(error))throw error}
      changes.push({...change,redoPrepared:true});continue
    }
    const redoSource=await captureSnapshot(checkedRoot(session.root,change),change.path)
    changes.push({...change,redoPrepared:true,...(!sameSnapshot(redoSource,change.reverted)?{redoSource}:{})})
  }
  if(Buffer.byteLength(JSON.stringify(changes))>maxBytes || changes.reduce((n,c)=>n+changeEntries(c),0)>maxEntries)
    throw new WorkspaceAccessError('Redo snapshot exceeds its backup limit.')
  return changes
}

export async function verifyRollback(root: string, changes: RollbackChange[], reverted: boolean) {
  for (const change of changes) {
    if(change.createdParent)continue // Implicit directories may have unrelated contents.
    if (!sameSnapshot(await captureSnapshot(checkedRoot(root,change),change.path),reverted?change.reverted:change.redoTarget??change.original)) throw conflict(change.path)
  }
}

/** Ordinary snapshot checkout removes a verified, already journaled entry
 * from the workspace. It is not a user Delete or Recycle Bin operation. Stage
 * first on the same volume; only clean exact known staged entries, never a
 * recursive path or an unverified file. A failed cleanup leaves a backup. */
async function withdrawJournaledEntry(root:string,change:RollbackChange,current:Snapshot) {
  const parts=checked(change.path)
  const target=await inspectProjectTarget(root,parts)
  const parent=await inspectProjectTarget(root,parts.slice(0,-1))
  const stage=await mkdtemp(path.join(parent.target,'.tidecode-save-rollback-'))
  const stageIdentity=await lstat(stage), material=path.join(stage,'entry')
  const reveal=hideActiveSaveStage(stage)
  try {
    if(!sameSnapshot(await captureSnapshot(root,change.path),current))throw conflict(change.path)
    const latest=await inspectProjectTarget(root,parts)
    if(!sameEntry(target.info,latest.info)||!sameEntry(parent.info,(await inspectProjectTarget(root,parts.slice(0,-1))).info)||
        !sameEntry(stageIdentity,await lstat(stage)))throw conflict(change.path)
    if(latest.info.isDirectory()) await moveDirectoryWithoutReplacing(latest.target,material)
    else {
      await link(latest.target,material)
      if(!sameEntry(latest.info,await lstat(material))||!sameEntry(latest.info,await lstat(latest.target)))throw conflict(change.path)
      await unlink(latest.target)
    }
    const rootEntry=current.find(entry=>key(entry.path)===key(change.path))!
    const expected=current.map(entry=>({...entry,path:'entry'+entry.path.slice(rootEntry.path.length)}))
    const staged=await captureSnapshot(stage,'entry')
    // A racing write or move must leave the unexpected staged entry intact.
    if(!sameSnapshot(staged,expected))throw conflict(change.path)
    const identities=new Map<string,Stats>()
    for(const entry of staged) identities.set(entry.path,await lstat(path.join(stage,...entry.path.split('/'))))
    for(const entry of [...staged].sort((a,b)=>b.path.split('/').length-a.path.split('/').length)){
      try {
        if(!sameEntry(stageIdentity,await lstat(stage)))break
        const filename=path.join(stage,...entry.path.split('/'))
        const info=await lstat(filename)
        if(!sameEntry(identities.get(entry.path)!,info)||info.isSymbolicLink())continue
        if(entry.kind==='directory'){if(info.isDirectory())await rmdir(filename)}
        else if(info.isFile()&&sameSnapshot(await captureSnapshot(stage,entry.path),[entry]))await unlink(filename)
      }catch{ /* Leave a recoverable staged copy instead of deleting unknown content. */ }
    }
  }finally{
    if(await lstat(stage).then(info=>sameEntry(info,stageIdentity),()=>false))await rmdir(stage).catch(()=>undefined)
    reveal()
  }
}

/** Each effect is journaled before publication. Only conflicting newer work
 * uses the Recycle Bin; ordinary backed-up entries use snapshot checkout. */
async function applyChange(root: string, change: RollbackChange, current: Snapshot, desired: Snapshot, recycle: (target:string)=>Promise<void>, displace=false) {
  if (sameSnapshot(current,desired)) return
  const now=await captureSnapshot(root,change.path)
  if (!sameSnapshot(now,current)) throw conflict(change.path)
  if(!displace && current.length===1 && desired.length===1 && current[0].kind==='file' && desired[0].kind==='file' && current[0].path===desired[0].path) {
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
    if(displace){
      const entry=current.find(e=>key(e.path)===key(change.path))!
      const captured=entry.kind==='directory'?await captureProjectFolder(root,entry.path):await captureProjectFile(root,entry.path)
      if(!sameSnapshot(await captureSnapshot(root,change.path),current)) throw conflict(change.path)
      await recycleProjectEntry(root,captured,recycle)
    }else await withdrawJournaledEntry(root,change,current)
    if((await captureSnapshot(root,change.path)).length) throw conflict(change.path)
  }
  if(desired.length) await publishAbsent(root,change.path,desired)
}

/** For normal undo/redo require the complete expected state first. Recovery
 * accepts only a known original/reverted state, or a journaled absent midpoint. */
export async function executeRollback(session: RollbackSession, redo: boolean, recover: boolean,
  mark: (state: RollbackSession['state'], inflight: string|null)=>Promise<void>, recycle:(path:string)=>Promise<void>, allowAbsent=false, recordParent?: (root:string, previous:CreatedParent, current:CreatedParent)=>Promise<void>) {
  if(!session.changes.length) { await mark(redo?'redoing':'preview',null);return }
  const ordered=redo?[...session.changes].reverse():session.changes
  const planned: {change:RollbackChange;current:Snapshot;desired:Snapshot}[]=[]
  for(const change of ordered) {
    const root=checkedRoot(session.root,change)
    if(change.createdParent){
      if(key(change.createdParent.path)!==key(change.path))throw conflict(change.path)
      try{if(!(await inspectProjectTarget(root,checked(change.path))).info.isDirectory())throw conflict(change.path)}
      catch(error){if(!missing(error))throw error}
      planned.push({change,current:[],desired:[]});continue
    }
    const current=await captureSnapshot(root,change.path)
    const from=redo?(change.redoSource??change.reverted):change.original
    // Automatic recovery of interrupted undo restores actual pre-undo bytes.
    // Explicit redo (including restart midway through a journaled redo) uses
    // this chat's historical after snapshot instead.
    const desired=redo?((!recover||change.redoPrepared)?change.redoTarget??change.original:change.original):change.reverted
    const journaledMidpoint=redo&&(session.state==='redoing'||session.state==='undoing')&&session.inflight===rollbackDisplayPath(change)&&!current.length
    if(!sameSnapshot(current,from) && !(recover && (sameSnapshot(current,desired) || journaledMidpoint || (allowAbsent && (sameContent(current,from)||sameContent(current,desired)||(!current.length && session.inflight===rollbackDisplayPath(change))))))) throw conflict(change.path)
    planned.push({change,current,desired})
  }
  const state=redo?'redoing':'undoing'
  for(const {change,current,desired} of planned) {
    const root=checkedRoot(session.root,change)
    if(change.createdParent){
      await mark(state,rollbackDisplayPath(change))
      if(redo){
        const created=await restoreOwnedParent(root,change.path)
        if(created)await recordParent?.(root,change.createdParent,created)
      }else await removeOwnedParent(root,change.createdParent)
      await mark(state,null);continue
    }
    if(sameSnapshot(current,desired)) continue
    await mark(state,rollbackDisplayPath(change))
    await applyChange(root,change,current,desired,recycle,redo?(change.redoSource!==undefined&&!sameSnapshot(change.redoSource,change.reverted)):!!change.undoDisplace)
    if(!sameSnapshot(await captureSnapshot(root,change.path),desired)) throw conflict(change.path)
    await mark(state,null)
  }
  await mark(redo?'redoing':'preview',null)
}
