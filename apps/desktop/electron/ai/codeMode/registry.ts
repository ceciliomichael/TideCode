import { randomUUID } from 'node:crypto'
import { DeferredOperation } from './approval.ts'
import { prepareMutation, type PreparedMutation } from './mutations.ts'
import type { ApprovalMode, MutationPreview, WorkspaceToolReceipt } from '../../../src/shared/ai.ts'
import path from 'node:path'
import { opendir } from 'node:fs/promises'
import { inspectProjectTarget, parseProjectReference, readProjectDirectory, normalizeProjectLineEndings, WorkspaceAccessError, workspaceErrorMessage } from '../../projects/projectFilesystem.ts'
import { readProjectDocument } from '../../projects/projectDocuments.ts'
import { searchProject } from '../../projects/projectSearch.ts'
import { createProjectRegexScanner } from '../../projects/projectRegexWorker.ts'
import { excludedSearchDirectory } from '../../projects/searchExclusions.ts'

const readContracts = [
  { name: 'read', category: 'workspace', description: 'Read text lines or list directory children.', parameters: { path: 'string', startLine: 'number?', lineCount: 'number?', cursor: 'string?' }, result: 'file: text, startLine, endLine, totalLines, revision, limited; directory: entries, nextCursor', example: 'return await tools.read({path:"src/index.ts",startLine:1,lineCount:40})' },
  { name: 'search', category: 'workspace', description: 'Search filenames or text with bounded results.', parameters: { query: 'string', path: 'string?', mode: '"files"|"content"?', regex: 'boolean?', caseSensitive: 'boolean?', limit: 'number?' }, result: 'matches with relative paths and content snippets, limited', example: 'return await tools.search({query:"theme",mode:"content",limit:10})' },
] as const

const mutationContracts = [
  { name:'patch', category:'workspace', description:'Replace exact or safely whitespace-normalized text in an existing file.', parameters:{path:'string',edits:'Array<{oldText:string,newText:string}>'},result:'status, revision, path; no filesystem deletion',example:'return await tools.patch({path:"src/example.ts",edits:[{oldText:"const value = 1",newText:"const value = 2"}]})' },
  { name:'write', category:'workspace', description:'Create a file or replace its complete contents. Read a revision before replacing.', parameters:{path:'string',content:'string',revision:'string|null (null=create only)'},result:'status,revision,path',example:'return await tools.write({path:"notes.md",content:"# Notes",revision:null})' },
  { name:'delete', category:'workspace', description:'Move an explicit file or folder to the Recycle Bin. Non-empty folders require recursive:true.', parameters:{path:'string',recursive:'boolean?'},result:'status,path',example:'return await tools.delete({path:"obsolete.txt"})' },
] as const

export interface WorkspaceMutationPolicy {
  mode: ApprovalMode
  recycle: (target:string)=>Promise<void>
  ask: (preview:MutationPreview,signal:AbortSignal)=>Promise<boolean>
  apply: (prepared:PreparedMutation,signal:AbortSignal)=>Promise<unknown>
}
export interface RuntimeDiscovery { info: Record<string,unknown>; delivered: () => void }

const fail = (message: string) => { throw new WorkspaceAccessError(message) }
function object(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Expected an object.')
  return value as Record<string, unknown>
}
function fields(args: Record<string, unknown>, names: string[]) {
  if (Object.keys(args).some(key => !names.includes(key))) fail('Unknown parameter. Inspect tools.describe first.')
}
function string(value: unknown, label: string, limit = 4096): string {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) fail('Invalid ' + label + '.')
  return value as string
}
function integer(value: unknown, fallback: number, max: number) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) fail('Invalid numeric limit or range.')
  return value as number
}
function bool(value: unknown) {
  if (value === undefined) return false
  if (typeof value !== 'boolean') fail('Expected a boolean.')
  return value as boolean
}
export function projectReference(root: string, value: unknown) {
  const raw = string(value, 'path')
  if (raw === '.' || raw === '') return ''
  // Absolute references must be inside the already authorized project. Reject
  // traversal before normalization, drive-relative paths and special device names.
  if (raw.split(/[\\/]/).includes('..')) fail('Path traversal is not allowed.')
  const relative = path.isAbsolute(raw) ? path.relative(root, raw) : raw
  const normalized = relative.replaceAll('\\', '/')
  parseProjectReference(normalized)
  return normalized
}
function cursor(value: unknown, key: string) {
  if (value === undefined) return undefined
  try {
    const decoded = JSON.parse(Buffer.from(string(value, 'cursor', 8192), 'base64url').toString('utf8'))
    if (decoded.key !== key) fail('Cursor belongs to a different query.')
    return decoded.after
  } catch { fail('Invalid cursor.') }
}
const nextCursor = (key: string, after: unknown) => Buffer.from(JSON.stringify({ key, after })).toString('base64url')
function boundedRows<T>(rows: T[], limit: number, budget = 12_000) {
  const result: T[] = []
  let bytes = 0
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row)) + 1
    if (result.length >= limit || bytes + size > budget) break
    result.push(row); bytes += size
  }
  return result
}

async function read(root: string, args: Record<string, unknown>, signal: AbortSignal) {
  fields(args, ['path', 'startLine', 'lineCount', 'cursor'])
  const relative = projectReference(root, args.path)
  const { info } = await inspectProjectTarget(root, parseProjectReference(relative))
  signal.throwIfAborted()
  if (info.isDirectory()) {
    if (args.startLine !== undefined || args.lineCount !== undefined) fail('Line ranges apply only to files.')
    const key = 'directory:' + relative
    const page = await readProjectDirectory(root, relative, cursor(args.cursor, key))
    // Return a small page rather than the entire Explorer-oriented page.
    const entries = boundedRows(page.entries, 32)
    return { kind: 'directory', path: relative, entries, nextCursor: page.limited || entries.length < page.entries.length ? nextCursor(key, entries.at(-1)) : null }
  }
  if (args.cursor !== undefined) fail('Cursor applies only to directories.')
  const startLine = integer(args.startLine, 1, 2_000_000)
  const lineCount = integer(args.lineCount, 80, 500)
  const document = await readProjectDocument(root, relative)
  signal.throwIfAborted()
  const lines = normalizeProjectLineEndings(document.text).split('\n')
  if (startLine > lines.length) fail('Start line is beyond the end of the file.')
  const output: string[] = []
  let bytes = 0
  for (const line of lines.slice(startLine - 1, startLine - 1 + lineCount)) {
    const size = Buffer.byteLength(JSON.stringify(line)) + 1
    if (bytes + size > 12_000) break
    output.push(line); bytes += size
  }
  if (!output.length) fail('The selected line is too long; use Search to locate a shorter snippet.')
  const endLine = startLine + output.length - 1
  return { kind: 'file', path: relative, text: output.join('\n'), startLine, endLine, totalLines: lines.length, revision: document.version, limited: startLine > 1 || endLine < lines.length }
}

async function findNames(root: string, relative: string, query: string, regex: boolean, caseSensitive: boolean, limit: number, signal: AbortSignal) {
  const folders = [parseProjectReference(relative)], names: string[] = []
  let visited = 0, bytes = 0, limited = false
  const deadline = Date.now() + 3000
  outer: while (folders.length) {
    signal.throwIfAborted()
    const parts = folders.pop()!
    const { target, info } = await inspectProjectTarget(root, parts)
    if (info.isFile()) { names.push(parts.join('/')); continue }
    const dir = await opendir(target)
    for await (const entry of dir) {
      signal.throwIfAborted()
      if (++visited > 12_000 || Date.now() > deadline) { limited = true; break outer }
      if (entry.isSymbolicLink() || entry.name.startsWith('.tidecode-save-')) continue
      const child = [...parts, entry.name]
      const ref = child.join('/')
      try { parseProjectReference(ref) } catch { continue }
      if (entry.isDirectory() && !excludedSearchDirectory(entry.name)) folders.push(child)
      else if (entry.isFile()) {
        names.push(ref); bytes += Buffer.byteLength(ref) + 1
        if (bytes > 512_000) { limited = true; break outer }
      }
    }
  }
  if (regex) {
    const flags = caseSensitive ? 'gud' : 'giud'
    try { new RegExp(query, flags) } catch { fail('Invalid regular expression.') }
    const scanner = createProjectRegexScanner(query, flags, signal)
    try {
      const found = await scanner.scan(names.join('\n'), 12_001)
      const matching = [...new Set(found.map(item => names[item.line - 1]).filter(Boolean))]
      const matches = boundedRows(matching.map(path => ({ path })), limit)
      return { matches, limited: limited || matching.length > matches.length || found.length >= 12_001 }
    } finally { scanner.stop() }
  }
  const term = caseSensitive ? query : query.toLowerCase()
  const matching = names.filter(name => (caseSensitive ? name : name.toLowerCase()).includes(term))
  const matches = boundedRows(matching.map(path => ({ path })), limit)
  return { matches, limited: limited || matching.length > matches.length }
}
async function search(root: string, args: Record<string, unknown>, signal: AbortSignal) {
  fields(args, ['query', 'path', 'mode', 'regex', 'caseSensitive', 'limit'])
  const query = string(args.query, 'query', 256)
  if (!query.trim() || /[\r\n]/.test(query)) fail('Enter a single search query.')
  const relative = projectReference(root, args.path ?? '')
  const regex = bool(args.regex), caseSensitive = bool(args.caseSensitive)
  const limit = integer(args.limit, 20, 100)
  const mode = args.mode ?? 'content'
  if (mode === 'files') return findNames(root, relative, query, regex, caseSensitive, limit, signal)
  if (mode !== 'content') fail('Unknown search mode.')
  const { target, info } = await inspectProjectTarget(root, parseProjectReference(relative))
  const { results } = await searchProject(info.isDirectory() ? target : root, query, { matchCase: caseSensitive, wholeWord: false, regex }, signal, undefined, 'auto', info.isFile() ? relative : undefined)
  signal.throwIfAborted()
  const candidates = results.matches.slice(0, limit).map(m => ({
    path: info.isDirectory() && relative ? relative + '/' + m.path : m.path,
    line: m.line, column: m.column, text: m.before + m.match + m.after,
  }))
  const matches = boundedRows(candidates, limit)
  return { matches, limited: results.limited || results.matches.length > matches.length }
}

export type CodeModeDispatch = (name: string, args: unknown, signal: AbortSignal, options?: unknown) => Promise<unknown>
export function createWorkspaceRegistry(rootForProject: () => Promise<string>, onReceipt?: (receipt: WorkspaceToolReceipt) => Promise<void>, policy?:WorkspaceMutationPolicy): {dispatch:CodeModeDispatch; runtime?:RuntimeDiscovery} {
  const contracts=policy?[...readContracts,...mutationContracts]:[...readContracts]
  const runtimeInfo=policy?{approvalMode:policy.mode,...(policy.mode==='Approve for me'?{executionOptions:{secondArgument:'{requireApproval?:boolean}',description:'Choose requireApproval:true for an exact operation needing user confirmation.'}}:{})}:undefined
  let operations=0, modeDelivered=false, mutationBusy=false, deferred=false
  const dispatch:CodeModeDispatch=async(name,raw,signal,rawOptions)=>{

    try {
      signal.throwIfAborted()
      const args = object(raw)
      const options=object(rawOptions)
      fields(options,['requireApproval'])
      const requiresApproval=bool(options.requireApproval)
      if (name === 'list') {
        if (++operations > 64) fail('Workspace operation limit reached.')
        fields(args, ['query', 'category', 'limit', 'cursor'])
        const query = args.query === undefined ? '' : string(args.query, 'query', 256).toLowerCase()
        const category = args.category === undefined ? '' : string(args.category, 'category', 64)
        const limit = integer(args.limit, 10, 50)
        const key = JSON.stringify([query, category])
        const after = cursor(args.cursor, key) ?? 0
        if (!Number.isInteger(after) || after < 0 || after > contracts.length) fail('Invalid cursor.')
        const available = contracts.filter(tool => (!category || category === tool.category) && (!query || (tool.name + ' ' + tool.description).toLowerCase().includes(query)))
          .sort((a,b) => Number(b.name === query) - Number(a.name === query))
        const result = { ...runtimeInfo, categories: ['workspace'], tools: available.slice(after, after + limit).map(({ name, category, description }) => ({ name, category, description })), nextCursor: after + limit < available.length ? nextCursor(key, after + limit) : null }
        await onReceipt?.({id:randomUUID(),kind:'discovery',label:'Listed tools'+(query?' · '+query.slice(0,100):''),entries:result.tools.map(({name,description})=>({name,description})),limited:!!result.nextCursor})
        return result
      }
      if (name === 'describe') {
        if (++operations > 64) fail('Workspace operation limit reached.')
        fields(args, ['name'])
        const tool = contracts.find(tool => tool.name === args.name)
        if (!tool) throw new WorkspaceAccessError('Unknown or unavailable tool.')
        await onReceipt?.({id:randomUUID(),kind:'discovery',label:'Described '+tool.name,entries:[{name:tool.name,description:tool.description},...Object.entries(tool.parameters).map(([name,description])=>({name,description}))]})
        return { ...tool, ...runtimeInfo }
      }
      if (name !== 'read' && name !== 'search' && !mutationContracts.some(tool=>tool.name===name)) fail('Unknown or unavailable tool.')
      const mutation=name==='patch'||name==='write'||name==='delete'
      if(mutation){
        if(!policy) fail('Mutation tools are unavailable.')
        if(!modeDelivered) return {status:'error',code:'MODE_DISCOVERY_REQUIRED',message:'The current approval mode must be received before modifying files. Retry after inspecting this result.',...runtimeInfo}
        if(mutationBusy||deferred) return {status:'error',message:'Finish the previous mutation or approval first.'}
        if (++operations>64)fail('Workspace operation limit reached.')
        mutationBusy=true
        try{
          const root=await rootForProject()
          const relative=projectReference(root,args.path)
          const prepared=await prepareMutation(root,name,args.path===undefined?'':relative,args,signal,policy!.recycle)
          signal.throwIfAborted()
          if(prepared.beforeHash!==null&&prepared.beforeHash===prepared.afterHash)return {status:'unchanged',path:relative}
          if(policy!.mode==='Manual'||requiresApproval){
            deferred=true
            return new DeferredOperation(prepared.preview,async runSignal=>{
              try{
                if(!await policy!.ask(prepared.preview,runSignal)){
                  await onReceipt?.({id:prepared.preview.id,kind:'denied',label:prepared.preview.summary,message:'Rejected by user. Not run.'})
                  return {status:'denied',path:relative}
                }
                runSignal.throwIfAborted()
                return await policy!.apply(prepared,runSignal)
              }catch(error){
                runSignal.throwIfAborted()
                const message=workspaceErrorMessage(error,'Workspace operation could not be completed.')
                await onReceipt?.({id:prepared.preview.id,kind:'error',label:'Change not applied: '+relative,message})
                return {status:'error',message}
              }finally{deferred=false}
            })
          }
          return await policy!.apply(prepared,signal)
        }finally{mutationBusy=false}
      }
      if(requiresApproval&&policy){
        if(deferred)return {status:'error',message:'Finish the previous approval first.'}
        if(!modeDelivered)return {status:'error',code:'MODE_DISCOVERY_REQUIRED',...runtimeInfo}
        const root=await rootForProject(), relative=projectReference(root,args.path??'')
        const preview:MutationPreview={id:randomUUID(),kind:'inspect',path:relative||'.',summary:name==='read'?'Read '+(relative||'.'):'Search '+String(args.query).slice(0,100),files:[],diffs:[]}
        deferred=true
        return new DeferredOperation(preview,async runSignal=>{
          try{
            if(!await policy.ask(preview,runSignal)){
              await onReceipt?.({id:preview.id,kind:'denied',label:preview.summary,message:'Rejected by user. Not run.'})
              return {status:'denied'}
            }
            return await dispatch(name,raw,runSignal)
          }finally{deferred=false}
        })
      }
      if (++operations > 64) fail('Workspace operation limit reached.')
      const root = await rootForProject()
      signal.throwIfAborted()
      if (name === 'read') {
        const result = await read(root, args, signal)
        if (result.kind === 'file' && typeof result.text === 'string') {
          await onReceipt?.({ id: randomUUID(), label: 'Read ' + result.path, kind: 'read', path: result.path,
            startLine: result.startLine!, endLine: result.endLine!, text: result.text, limited: result.limited })
        } else if (result.kind === 'directory' && result.entries) {
          await onReceipt?.({ id: randomUUID(), label: 'Listed ' + (result.path || '.'), kind: 'list', path: result.path,
            entries: result.entries.map(entry => entry.name), limited: !!result.nextCursor })
        }
        return result
      }
      const result = await search(root, args, signal)
      await onReceipt?.({ id: randomUUID(), label: 'Searched ' + String(args.query).slice(0, 100), kind: 'search',
        summary: result.matches.length + ' matches' + (result.limited ? ' (limited)' : ''), matches: result.matches, limited: result.limited })
      return result
    } catch (error) {
      signal.throwIfAborted()
      const message = workspaceErrorMessage(error, 'Workspace operation failed.')
      await onReceipt?.({ id: randomUUID(), label: name.charAt(0).toUpperCase()+name.slice(1)+' failed', kind: 'error', message })
      return { status: 'error', code: 'TOOL_ERROR', message }
    }
  }
  return {dispatch,...(runtimeInfo?{runtime:{info:runtimeInfo,delivered:()=>{modeDelivered=true}}}:{})}
}
export function createReadOnlyRegistry(rootForProject: () => Promise<string>, onReceipt?: (receipt: WorkspaceToolReceipt) => Promise<void>): CodeModeDispatch {
  return createWorkspaceRegistry(rootForProject,onReceipt).dispatch
}
