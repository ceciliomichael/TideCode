import path from 'node:path'
import { homedir } from 'node:os'
import { parseProjectReference, WorkspaceAccessError } from '../../projects/projectFilesystem.ts'
const fail = (message:string):never => {throw new WorkspaceAccessError(message)}
function string(value:unknown,label:string){if(typeof value!=='string'||value.length>4096||value.includes('\0'))fail('Invalid '+label+'.');return value as string}
export function projectReference(root: string, value: unknown) {
  const raw = string(value, 'path')
  // Reject traversal before any normalization (including absolute aliases).
  if (raw.split(/[\\/]/).includes('..')) fail('Path traversal is not allowed.')
  // Windows device namespaces are not normal project paths.
  if (/^[\\/]{2}[?.][\\/]/.test(raw)) fail('Special device paths are not allowed.')
  const relative = path.isAbsolute(raw) ? path.relative(root, raw) : raw
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) fail('Path is outside the selected project.')
  // Accept harmless spelling variations: ".", "./", ".\", "./src", "src/",
  // interior current-directory markers and repeated separators. Keep the
  // shared segment validator authoritative for all real path components.
  if (/^[\\/]/.test(relative)) fail('Invalid workspace location.')
  let normalized = relative.split(/[\\/]/).filter(segment => segment !== '' && segment !== '.').join('/')
  // A virtual workspace alias has the same canonical identity as a relative
  // path; absolute paths still refer to their actual filesystem location.
  if (!path.isAbsolute(raw) && /^@workspace(?:\/|$)/i.test(normalized)) {
    normalized = normalized.slice('@workspace'.length).replace(/^\//,'')
  }
  parseProjectReference(normalized)
  return normalized
}
export function insidePath(root:string,target:string) {
  const rel=path.relative(root,target)
  return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
}
export function absoluteToolPath(root:string,relative:string) {
  return path.join(root,...parseProjectReference(relative))
}
export function location(workspace:string|null,value:unknown,allowExternal:boolean) {
  const raw=string(value,'path')
  if(raw.split(/[\\/]/).includes('..')||/^[\\/]{2}[?.][\\/]/.test(raw))fail('Use an ordinary absolute path, not traversal or a device path.')
  if(process.platform==='win32'&&path.isAbsolute(raw)&&!/^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/.test(raw))fail('Specify the drive or UNC share explicitly.')
  if(!path.isAbsolute(raw)&&raw.split(/[\\/]/).filter(segment=>segment!==''&&segment!=='.')[0]==='@')
    fail('Use "." or "@workspace" for the project root, not "@". For a real @ path, use its absolute path.')
  if(workspace&&(!path.isAbsolute(raw)||insidePath(workspace,raw))){
    const relative=projectReference(workspace,raw)
    return {root:workspace,relative,display:relative,external:false}
  }
  if(!allowExternal||!path.isAbsolute(raw)||(process.platform==='win32'&&!/^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/.test(raw)))fail('Use an absolute file or directory path outside the workspace.')
  const target=path.normalize(raw),root=path.parse(target).root
  const relative=projectReference(root,target)
  return {root,relative,display:absoluteToolPath(root,relative),external:true}
}
export function protectControlRead(target:string) {
  if(insidePath(path.join(homedir(),'.tidecode'),target))fail('TideCode control storage is not a file-tool target. Read current-chat attachments by their alias.')
}
export function protectedMutationPath(target:string,workspace:string|null) {
  const control=path.join(homedir(),'.tidecode')
  if(insidePath(control,target)||insidePath(target,control)||(workspace&&insidePath(target,workspace)))
    fail('The workspace root, its ancestors, and TideCode control storage cannot be modified by file tools.')
}
export function publicPath(root:string,relative:string,external:boolean) {
  return external?absoluteToolPath(root,relative):relative
}
