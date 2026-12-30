import { createHash, randomUUID } from 'node:crypto'
import { lstat, opendir } from 'node:fs/promises'
import path from 'node:path'
import { diffLines } from 'diff'
import type { MutationFile, MutationPreview, WorkspaceDiff, WorkspaceToolReceipt } from '../../../src/shared/ai.ts'
import { decodeProjectText, inspectProjectTarget, maxPreviewBytes, normalizeProjectLineEndings, parseProjectReference, readProjectBytes, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
import { createProjectDocumentBytes, projectDocumentVersion, saveProjectDocumentBytes } from '../../projects/projectDocuments.ts'
import { applyTextEdits, preferredEnding, type TextEdit } from './patch.ts'
import { createParents, prepareParents, removeOwnedParent, type CreatedParent } from './createdParents.ts'

const reject=(message: string): never=>{throw new WorkspaceAccessError(message)}
const missing=(error: unknown)=>(error as NodeJS.ErrnoException)?.code==='ENOENT'
const hash=(bytes: Buffer|string)=>createHash('sha256').update(bytes).digest('hex')
const bom=Buffer.from([0xef,0xbb,0xbf])
const maxArtifact=512*1024
const maxDeletionEntries=128
export type MutationName='edit'|'write'|'delete'
export type PreparedMutation = {
  root: string
  workspaceRoot?: string|null
  relative?: string
  preview: MutationPreview
  beforeHash: string|null
  afterHash: string|null
  apply(signal: AbortSignal): Promise<{ revision?: string; changed: boolean; createdParents?: CreatedParent[] }>
}
function assertPath(relative: string) {
  const parts=parseProjectReference(relative)
  if (!parts.length || parts.some(segment=>['.git','.hg','.svn'].includes(segment.toLowerCase())||segment.startsWith('.tidecode-save-')))
    reject('The project root, repository metadata and recovery files cannot be modified by workspace tools.')
  return parts
}
function text(value: unknown, label: string) {
  if(typeof value!=='string')return reject('Invalid '+label+'. Use a text string.');
  if (value.includes('\0')||/[\uD800-\uDFFF]/u.test(value)||Buffer.byteLength(value)>maxPreviewBytes) reject('Invalid '+label+'.')
  return value as string
}
function only(args: Record<string,unknown>, allowed: string[]) {
  if(Object.keys(args).some(key=>!allowed.includes(key)))reject('Unknown mutation parameter. Allowed: '+allowed.join(', ')+'. Use the built-in function reference.')
}
function counts(oldContent: string,newContent: string) {
  const changes=diffLines(normalizeProjectLineEndings(oldContent),normalizeProjectLineEndings(newContent),{timeout:250})
  if(!changes) reject('The change is too complex to preview reliably.')
  return {addedLines:changes!.filter(change=>change.added).reduce((sum,change)=>sum+(change.count??0),0),
    removedLines:changes!.filter(change=>change.removed).reduce((sum,change)=>sum+(change.count??0),0)}
}
function makeDiff(relative: string, oldContent: string,newContent: string,status: WorkspaceDiff['status']) {
  const diff:WorkspaceDiff={filename:relative,oldContent,newContent,status}
  const file:MutationFile={path:relative,...counts(oldContent,newContent)}
  return {diff,file}
}
function enforcePreview(preview: MutationPreview) {
  if(Buffer.byteLength(JSON.stringify(preview))>maxArtifact) reject('The proposed change exceeds the 512 KiB review limit. Split the operation into smaller changes.')
}
async function newEnding(root: string,parts: string[]) {
  // Respect root-contained EditorConfig declarations without reading any parent
  // outside the project. This supports standard glob sections and end_of_line.
  let ending='\n'
  for(let depth=0;depth<parts.length;depth++){
    const reference=[...parts.slice(0,depth),'.editorconfig'].join('/')
    let config:string
    try{config=decodeProjectText((await readProjectBytes(root,reference,64*1024)).bytes)}
    catch(error){if(missing(error))continue;throw error}
    const local=parts.slice(depth).join('/')
    let applicable=false
    for(const raw of normalizeProjectLineEndings(config).split('\n')){
      const line=raw.trim()
      if(!line||line.startsWith('#')||line.startsWith(';'))continue
      if(line.startsWith('[')&&line.endsWith(']')){
        const glob=line.slice(1,-1).trim().replace(/^\//,'')
        try{applicable=path.posix.matchesGlob(glob.includes('/')?local:parts.at(-1)!,glob)}
        catch{applicable=false}
      }else if(/^root\s*=\s*true$/i.test(line)){ending='\n'}
      else if(applicable){
        const matches=/^end_of_line\s*=\s*(lf|crlf|cr|unset)$/i.exec(line)
        if(matches) ending=matches[1].toLowerCase()==='crlf'?'\r\n':matches[1].toLowerCase()==='cr'?'\r':'\n'
      }
    }
  }
  return ending
}
async function existing(root: string,relative: string) {
  const snapshot=await readProjectBytes(root,relative)
  if(!snapshot.info.ino||snapshot.info.nlink!==1||!(snapshot.info.mode&0o200))reject('Read-only and linked files cannot be modified.')
  return {snapshot,source:decodeProjectText(snapshot.bytes),revision:projectDocumentVersion(snapshot),hasBom:snapshot.bytes.subarray(0,bom.length).equals(bom)}
}
function withBom(source: string,hasBom:boolean) {
  const bytes=Buffer.from((hasBom?'\uFEFF':'')+source,'utf8')
  if(bytes.length>maxPreviewBytes) reject('The file exceeds the 2 MiB write limit.')
  return bytes
}
type DeleteSnapshot = { fingerprint: string; files: MutationFile[]; diffs: WorkspaceDiff[]; folder: boolean }
async function deletionSnapshot(root:string,relative:string,recursive:boolean,signal:AbortSignal):Promise<DeleteSnapshot>{
  const stack=[assertPath(relative)], identities:unknown[]=[]
  const files:MutationFile[]=[],diffs:WorkspaceDiff[]=[]
  let folder=false,totalBytes=0
  while(stack.length){
    signal.throwIfAborted()
    const parts=stack.pop()!, name=parts.join('/')
    assertPath(name)
    if(identities.length>=maxDeletionEntries)reject('Delete exceeds the 128-entry review limit.')
    const {target,info}=await inspectProjectTarget(root,parts)
    if(!info.ino)reject('The selected entry has no stable identity.')
    if(info.isDirectory()){
      if(name===relative)folder=true
      identities.push([name,'directory',info.dev,info.ino,info.birthtimeMs,info.mtimeMs,info.ctimeMs])
      const directory=await opendir(target)
      for await(const entry of directory){
        signal.throwIfAborted()
        if(!recursive)reject('A non-empty folder requires recursive:true.')
        if(entry.isSymbolicLink()||(!entry.isFile()&&!entry.isDirectory()))reject('A linked or special entry prevents recursive deletion.')
        if(stack.length+identities.length>=maxDeletionEntries)reject('Delete exceeds the 128-entry review limit.')
        stack.push([...parts,entry.name])
      }
    }else{
      if(info.nlink!==1)reject('Linked files cannot be deleted by workspace tools.')
      const snapshot=await readProjectBytes(root,name)
      totalBytes+=snapshot.bytes.length
      if(totalBytes>maxArtifact)reject('Delete exceeds the 512 KiB review limit. Split the operation.')
      identities.push([name,'file',projectDocumentVersion(snapshot)])
      let source:string|undefined
      try{source=decodeProjectText(snapshot.bytes)}catch{/* Binary: no text diff. */}
      if(source===undefined)files.push({path:name,binary:true,addedLines:0,removedLines:0})
      else{
        const {file,diff}=makeDiff(name,source,'','deleted')
        files.push(file);diffs.push(diff)
      }
    }
  }
  identities.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
  files.sort((a,b)=>a.path.localeCompare(b.path))
  diffs.sort((a,b)=>a.filename.localeCompare(b.filename))
  return {fingerprint:hash(JSON.stringify(identities)),files,diffs,folder}
}

/** Prepare a guarded operation and exact review material without altering files. */
export async function prepareMutation(root:string,name:MutationName,relative:string,args:Record<string,unknown>,signal:AbortSignal,recycle:(target:string)=>Promise<void>):Promise<PreparedMutation>{
  const parts=assertPath(relative)
  signal.throwIfAborted()
  if(name==='delete'){
    only(args,['path','recursive'])
    if(args.recursive!==undefined&&typeof args.recursive!=='boolean')reject('recursive must be a boolean.')
    const recursive=args.recursive===true
    const snapshot=await deletionSnapshot(root,relative,recursive,signal)
    const preview:MutationPreview={id:randomUUID(),kind:'delete',path:relative,folder:snapshot.folder,
      summary:'Move '+relative+' to the Recycle Bin',files:snapshot.files,diffs:snapshot.diffs}
    enforcePreview(preview)
    return {root,preview,beforeHash:snapshot.fingerprint,afterHash:null,async apply(signal){
      const latest=await deletionSnapshot(root,relative,recursive,signal)
      if(latest.fingerprint!==snapshot.fingerprint)reject('The deletion target changed since it was prepared. Request a fresh review.')
      const target=await inspectProjectTarget(root,parts)
      signal.throwIfAborted()
      await recycle(target.target)
      try{await lstat(target.target);reject('The target still exists after recycling. Check the workspace.')}
      catch(error){if(!missing(error))throw error}
      return {changed:true}
    }}
  }
  if(name==='write'){
    only(args,['path','content','revision'])
    if(typeof args.content!=='string')reject('New file content must be a string.')
    const draft=text(args.content,'file content')
    if(args.revision===undefined||args.revision===null){
      const parent=await prepareParents(root,parts.slice(0,-1))
      try{await inspectProjectTarget(root,parts);reject('The destination already exists. Use tools.edit_file instead.')}
      catch(error){if(!missing(error))throw error}
      const ending=await newEnding(root,parts)
      const content=normalizeProjectLineEndings(draft).replace(/\n/g,ending)
      const bytes=withBom(content,false),{file,diff}=makeDiff(relative,'',content,'added')
      const preview:MutationPreview={id:randomUUID(),kind:'create',path:relative,summary:'Create '+relative+(parent.missing.length?' and missing parent directories':''),files:[file],diffs:[diff]}
      enforcePreview(preview)
      return {root,preview,beforeHash:null,afterHash:hash(bytes),async apply(signal){
        const owned:CreatedParent[]=[]
        try {
          const destination=await createParents(root,parts.slice(0,-1),parent,signal,owned)
          const saved=await createProjectDocumentBytes(root,relative,bytes,signal,destination.info)
          return {changed:true,revision:saved.version,...(owned.length?{createdParents:owned}:{})}
        } catch(error) {
          for(const directory of owned.reverse())await removeOwnedParent(root,directory).catch(()=>undefined)
          throw error
        }
      }}
    }
    if(typeof args.revision!=='string')reject('Omit revision (or use null) to create; replacement requires the current Read revision.')
  }else only(args,['path','edits'])
  const original=await existing(root,relative)
  let content:string
  if(name==='edit'){
    if(!Array.isArray(args.edits)||args.edits.some(item=>!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>key!=='oldText'&&key!=='newText')))reject('Provide an array of oldText/newText replacements.')
    const edits=(args.edits as Record<string,unknown>[]).map(item=>({oldText:text(item.oldText,'oldText'),newText:text(item.newText,'newText')})) satisfies TextEdit[]
    content=applyTextEdits(original.source,edits,relative)
  }else{
    if(args.revision!==original.revision)reject('The file has changed since Read. Get its current revision.')
    const draft=text(args.content,'file content')
    // A whole-file Write intentionally replaces text, but respects the existing convention.
    content=normalizeProjectLineEndings(draft)===normalizeProjectLineEndings(original.source)?original.source:normalizeProjectLineEndings(draft).replace(/\n/g,preferredEnding(original.source))
  }
  const bytes=withBom(content,original.hasBom)
  signal.throwIfAborted()
  const {file,diff}=makeDiff(relative,original.source,content,'modified')
  const preview:MutationPreview={id:randomUUID(),kind:'edit',path:relative,summary:'Modify '+relative,files:[file],diffs:[diff]}
  enforcePreview(preview)
  return {root,preview,beforeHash:hash(original.snapshot.bytes),afterHash:hash(bytes),async apply(signal){
    const saved=await saveProjectDocumentBytes(root,relative,original.revision,bytes,signal)
    return {changed:!bytes.equals(original.snapshot.bytes),revision:saved.version}
  }}
}
export function appliedReceipt(preview:MutationPreview):WorkspaceToolReceipt{
  if(preview.kind==='inspect'||preview.kind==='command'||preview.kind==='mcp')throw new Error('This operation is not a file mutation.')
  return {id:preview.id,label:(preview.kind==='create'?'Created ':preview.kind==='delete'?'Deleted ':'Edited ')+preview.path,
    kind:'mutation',action:preview.kind,path:preview.path,folder:preview.folder,files:preview.files,
    addedLines:preview.files.reduce((n,file)=>n+file.addedLines,0),removedLines:preview.files.reduce((n,file)=>n+file.removedLines,0)}
}

