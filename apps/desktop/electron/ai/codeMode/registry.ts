import { isJavaScriptCodeMode } from '../../../src/shared/codeModeLanguage.ts'
import { isMcpFunctionName, maxDescribeFunctionNameLength } from '../../../src/shared/mcpNames.ts'
import { formatToolResultMarkdown } from './resultMarkdown.ts'
import { skillContracts, readContracts, mutationContracts, terminalContracts } from '../../../src/shared/builtinFunctions.ts'
import type { SkillsStore } from '../../skills/store.ts'
import type { McpManager } from '../../mcp/manager.ts'
import type { AiTerminalProcesses, TerminalScope } from '../terminal/processes.ts'
import { validateTerminalInput } from '../terminal/terminalScreen.ts'
import { createHash, randomUUID } from 'node:crypto'
import { normalizeDiscoveryQuery, rankDiscovery } from './discovery.ts'
import { discoverySummary, mcpExecUsage, builtinTypeScriptSignature, renderTypeScriptSignature, mcpTypeScriptOutput } from '../../../src/shared/discoveryPresentation.ts'
import { DeferredOperation } from './approval.ts'
import { maxResultBytes } from './executor.ts'
import { prepareMutation, type PreparedMutation, type MutationName } from './mutations.ts'
import type { ApprovalMode, MutationPreview, WorkspaceToolReceipt } from '../../../src/shared/ai.ts'
import path from 'node:path'
import { opendir } from 'node:fs/promises'
import { inspectProjectTarget, parseProjectReference, readProjectDirectory, readProjectBytes, normalizeProjectLineEndings, sameEntry, WorkspaceAccessError, workspaceErrorMessage } from '../../projects/projectFilesystem.ts'
import { readProjectDocument } from '../../projects/projectDocuments.ts'
import { searchProject } from '../../projects/projectSearch.ts'
import { createProjectRegexScanner } from '../../projects/projectRegexWorker.ts'
import { excludedSearchDirectory } from '../../projects/searchExclusions.ts'

import { projectReference, location, absoluteToolPath, protectedMutationPath, protectControlRead, publicPath } from './locations.ts'
export { projectReference } from './locations.ts'
import { ImageRead, visionMediaType, maxImageBytes } from './imageRead.ts'
import { withLineCounts } from './listLineCounts.ts'

export interface WorkspaceMutationPolicy {
  mode: ApprovalMode
  recycle: (target:string)=>Promise<void>
  ask: (preview:MutationPreview,signal:AbortSignal)=>Promise<boolean>
  apply: (prepared:PreparedMutation,signal:AbortSignal)=>Promise<unknown>
}

export type ReadAttachment = (alias:string,signal:AbortSignal)=>Promise<{bytes:Buffer;mediaType:string}>

// Reserve this virtual namespace and reject attempts to write or list it.
function attachmentPath(value:unknown) {
  if(typeof value!=='string')return undefined
  const normalized=value.split(/[\\/]/).filter(part=>part&&part!=='.').join('/')
  if(!/^@attachments(?:\/|$)/i.test(normalized))return undefined
  if(!/^@attachments\/[^\\/]+$/.test(value)||value.split('/').includes('..'))throw new WorkspaceAccessError('Use the exact @attachments/<name> alias from this chat.')
  parseProjectReference(value)
  return value
}
const fail = (message: string) => { throw new WorkspaceAccessError(message) }
function object(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Expected an object.')
  return value as Record<string, unknown>
}
function fields(args: Record<string, unknown>, names: string[]) {
  if (Object.keys(args).some(key => !names.includes(key))) fail('Unknown parameter. Allowed: ' + names.join(', ') + '. Use tools.describe for exact contracts.')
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

async function read(root: string, args: Record<string, unknown>, signal: AbortSignal, external=false, aliasDisplay?:string) {
  fields(args, ['path', 'startLine', 'lineCount'])
  const relative = projectReference(root, args.path)
  const parts = parseProjectReference(relative)
  let info: Awaited<ReturnType<typeof inspectProjectTarget>>['info']
  try {
    ({ info } = await inspectProjectTarget(root, parts))
  } catch (error) {
    // A missing leaf is distinguishable from a missing parent, blocked path,
    // invalid contents, permission error, or disappearing project root.
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT' || !parts.length) throw error
    const parent = await inspectProjectTarget(root, parts.slice(0, -1))
    if (!parent.info.isDirectory()) fail('The destination parent is not a directory.')
    signal.throwIfAborted()
    return { kind: 'missing' as const, status: 'error', code: 'NOT_FOUND', path: (aliasDisplay??publicPath(root,relative,external)), message: 'The target does not exist in its existing parent directory.' }
  }
  signal.throwIfAborted()
  if (info.isDirectory()) fail('This path is a directory. Use tools.list to list its files and folders.')
  const mediaType=visionMediaType(relative)
  if(mediaType) {
    if(args.startLine!==undefined||args.lineCount!==undefined)fail('Image reads require only path, not line ranges.')
    const {bytes}=await readProjectBytes(root,relative,maxImageBytes)
    signal.throwIfAborted()
    return new ImageRead((aliasDisplay??publicPath(root,relative,external)),bytes,mediaType)
  }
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
  return { kind: 'file' as const, path: (aliasDisplay??publicPath(root,relative,external)), text: output.join('\n'), startLine, endLine, totalLines: lines.length, revision: document.version, limited: startLine > 1 || endLine < lines.length }
}

async function listDirectory(root: string, relative: string, args: Record<string, unknown>, signal: AbortSignal, external=false, aliasDisplay?:string) {
  fields(args, ['path', 'limit', 'cursor'])
  const limit = integer(args.limit, 100, 256)
  const key = 'directory:' + (aliasDisplay??absoluteToolPath(root,relative))
  const page = await readProjectDirectory(root, relative, cursor(args.cursor, key))
  signal.throwIfAborted()
  // Bound both count and bytes, retaining the opaque continuation cursor.
  const entries = boundedRows(await withLineCounts(root,relative,boundedRows(page.entries,limit),signal,!!aliasDisplay),limit)
  return { kind: 'directory' as const, path: (aliasDisplay??publicPath(root,relative,external)), entries, nextCursor: page.limited || entries.length < page.entries.length ? nextCursor(key, entries.at(-1)) : null }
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
export function createWorkspaceRegistry(rootForProject: () => Promise<string|null>, onReceipt?: (receipt: WorkspaceToolReceipt) => Promise<void>, policy?:WorkspaceMutationPolicy, discoveryBytes=8192, readAttachment?:ReadAttachment, terminal?:{manager:AiTerminalProcesses;scope:TerminalScope},mcp?:McpManager,skills?:SkillsStore): {dispatch:CodeModeDispatch} {
  const builtins=policy?[...readContracts,...mutationContracts,...(terminal?terminalContracts:[]),...(skills?skillContracts:[])]:[...readContracts]
  // Independent mutations submitted together are queued, not rejected.
  // Publication stays serial; overlapping targets remain a conflict.
  let mutationTail: Promise<void> = Promise.resolve()
  const pendingTargets = new Set<string>()
  let mutationCount = 0, reviewPreparing = false, deferred = false
  const dispatch:CodeModeDispatch=async(name,raw,signal,rawOptions)=>{

    try {
      signal.throwIfAborted()
      const args = object(raw)
      const options=object(rawOptions)
      fields(options,['requireApproval'])
      const requestedApproval=bool(options.requireApproval)
      const requiresApproval=policy?.mode==='Approve for me'&&requestedApproval
      const contracts=(name==='discover'||name==='describe')?[...builtins,...(policy&&mcp?mcp.contracts():[])]:builtins
      if (name === 'discover') {
        fields(args, ['query', 'category', 'limit', 'cursor'])
        const query = args.query === undefined ? '' : string(args.query, 'query', 256)
        const normalizedQuery = normalizeDiscoveryQuery(query)
        const requestedCategory = args.category === undefined ? '' : normalizeDiscoveryQuery(string(args.category, 'category', 64))
        const category = ['file','filesystem','file system','file operation','file operations','file management','directory','folder','project','workspace file','workspace filesystem'].includes(requestedCategory) ? 'workspace' : requestedCategory
        const limit = integer(args.limit, 5, 10)
        const available = rankDiscovery(contracts, query, category).map(contract=>({name:contract.name,category:contract.category,description:discoverySummary(contract.name,contract.description,contract.category)}))
        // Bind a cursor to the actual ranked public page sequence. Unrelated
        // catalog changes need not invalidate it or serialize large schemas.
        const hash=createHash('sha256').update(JSON.stringify([normalizedQuery,category]))
        for(const summary of available)hash.update(JSON.stringify(summary))
        const key=hash.digest('base64url').slice(0,22)
        const after = cursor(args.cursor, key) ?? 0
        if (!Number.isInteger(after) || after < 0 || after > available.length) fail('Invalid cursor.')
        const page: typeof available = []
        const budget = Math.max(256,Math.min(8192,discoveryBytes))
        function makeResult(tools:typeof available) {
          return {kind:'tool-list' as const,tools,nextCursor:after+tools.length<available.length?nextCursor(key,after+tools.length):null,
            ...(!available.length?{hint:'No matching functions. Omit query or try different wording.'}:{})}
        }
        for(const summary of available.slice(after,after+limit)){
          const candidate=[...page,summary]
          if(Buffer.byteLength(JSON.stringify(makeResult(candidate)))>budget)break
          page.push(summary)
        }
        if(available.length>after&&!page.length)return {status:'error',code:'DISCOVERY_BUDGET',message:'A matching tool summary exceeds the discovery page budget. Use a larger context window.'}
        const result=makeResult(page)
        await onReceipt?.({id:randomUUID(),kind:'discovery',label:'Found tools'+(query?' - '+query.slice(0,100):''),entries:result.tools,limited:!!result.nextCursor})
        return result
      }
      if (name === 'describe') {
        fields(args,['name'])
        const multiple=Array.isArray(args.name)
        const requested=multiple?args.name as unknown[]:[args.name]
        if(!requested.length||requested.length>24)fail('Describe expects a name or an array of 1-24 names.')
        const selected=new Map<string,(typeof contracts)[number]>()
        for(const rawName of requested){
          const toolName=string(rawName,'tool name',maxDescribeFunctionNameLength).replace(/^tools\./,'')
          const contract=contracts.find(item=>item.name===toolName)
          if(!contract)fail('Unknown or unavailable function. Use tools.discover to discover exact names.')
          const available=contract!
          // Terminal and Skills are related workflows; include each enabled
          // member once even if several of its names were requested.
          const group=available.category
          const members=group==='terminal'||group==='skills'?builtins.filter(item=>item.category===group):[available]
          for(const member of members)selected.set(member.name,member)
        }
        const entries=[...selected.values()].map(contract=>{
          // Expose only the callable Code Mode contract, never native MCP
          // schemas or names.
          const publicContract=isJavaScriptCodeMode()
            ? {name:contract.name,category:contract.category,example:contract.example,signature:'inputSchema' in contract
                ? renderTypeScriptSignature({name:'tools.'+contract.name,description:contract.description,inputSchema:contract.inputSchema,outputSchema:mcpTypeScriptOutput(contract.outputSchema),
                  resultDescription:'MCP result wrapper with status, text content, optional structuredContent and images. Inspect status before using the result.'})
                : builtinTypeScriptSignature(contract.name,contract.description,contract.parameters,contract.result)}
            : 'inputSchema' in contract
              ? {name:contract.name,category:contract.category,usage:mcpExecUsage(contract.description,contract.inputSchema,contract.example.code)}
              : contract
          if(('usage' in publicContract && typeof publicContract.usage==='string' && Buffer.byteLength(publicContract.usage)>16000) ||
             ('signature' in publicContract && typeof publicContract.signature==='string' && Buffer.byteLength(publicContract.signature)>16000))
            fail('This function has too many parameter details for Code Mode.')
          return publicContract
        })
        const described=entries.map(item=>({kind:'tool-description' as const,...item}))
        const group=entries[0].category
        const grouped=group==='terminal'||group==='skills'
        const result=multiple?{kind:'tool-descriptions' as const,category:'batch' as const,tools:described}:
          grouped?{kind:'tool-descriptions' as const,category:group,tools:described}:described[0]
        if(Buffer.byteLength(JSON.stringify(result))>maxResultBytes)fail('Descriptions exceed the tool result budget. Describe fewer functions per call.')
        // Preserve one UI receipt per independent contract or related group.
        // The provider still receives one complete deduplicated result.
        const publishedGroups=new Set<string>()
        for(const entry of entries){
          const category=entry.category
          const isGroup=category==='terminal'||category==='skills'
          if(isGroup&&publishedGroups.has(category))continue
          if(isGroup)publishedGroups.add(category)
          const receiptEntries=isGroup?entries.filter(item=>item.category===category):[entry]
          const label=category==='terminal'?'Described terminal functions':category==='skills'?'Described skill functions':'Described '+entry.name
          await onReceipt?.({id:randomUUID(),kind:'discovery',label,entries:receiptEntries})
        }
        return result
      }
      if(name==='skill_list'){
        if(!skills||!policy)fail('Skill functions are unavailable.')
        fields(args,['query','limit','cursor'])
        const run=async(runSignal:AbortSignal)=>{
          const result=await skills!.list(args.query,args.limit,args.cursor,runSignal)
          await onReceipt?.({id:randomUUID(),kind:'skill-list',label:'Found skills',skills:result.skills,limited:!!result.nextCursor})
          return result
        }
        if(requiresApproval){
          if(deferred||reviewPreparing||mutationCount)return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending operation first.'}
          const preview:MutationPreview={id:randomUUID(),kind:'inspect',path:'@skills',summary:'Find skills',files:[],diffs:[]}
          deferred=true
          return new DeferredOperation(preview,async runSignal=>{
            try{
              if(!await policy!.ask(preview,runSignal)){await onReceipt?.({id:preview.id,kind:'denied',label:preview.summary,message:'Not run.'});return {status:'denied'}}
              return await run(runSignal)
            }finally{deferred=false}
          })
        }
        return await run(signal)
      }
      if(isMcpFunctionName(name)){
        if(!mcp||!policy)fail('MCP functions are unavailable.')
        const prepared=mcp!.prepare(name,args)
        const contract=prepared.contract
        const previewArgs=JSON.stringify(args,null,2)
        if(Buffer.byteLength(previewArgs)>128*1024)fail('MCP arguments exceed the review limit.')
        const review=policy!.mode==='Manual'||requiresApproval
        if(deferred||reviewPreparing||(review&&mutationCount>0))return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending approval first.'}
        const preview:MutationPreview={id:randomUUID(),kind:'mcp',path:contract.server+' / '+contract.tool,summary:'Call MCP function',command:previewArgs,files:[],diffs:[]}
        const run=async(runSignal:AbortSignal)=>{
          try{
            if(review&&!await policy!.ask(preview,runSignal)){
              await onReceipt?.({id:preview.id,kind:'denied',label:'MCP call denied: '+contract.tool,message:'Not run.'})
              return {status:'denied'}
            }
            const result=await prepared.run(runSignal)
            await onReceipt?.({id:preview.id,kind:'mcp',label:contract.server+': '+contract.tool,server:contract.server,tool:contract.tool,status:result.status,output:formatToolResultMarkdown(JSON.stringify(result)),format:'markdown'})
            return result
          }catch(error){
            runSignal.throwIfAborted()
            const message='MCP call failed or was disconnected. External effects may already have occurred; verify before retrying.'
            await onReceipt?.({id:preview.id,kind:'error',label:'MCP failed: '+contract.tool,message})
            return {status:'error',message}
          }finally{if(review)deferred=false}
        }
        if(review){deferred=true;return new DeferredOperation(preview,run)}
        mutationCount++
        try{return await run(signal)}finally{mutationCount--}
      }
      if(name==='terminal'||name==='monitor'||name==='terminal_input'||name==='terminate'){
        if(!terminal||!policy)fail('AI terminal is unavailable in this environment.')
        const {manager,scope}=terminal!
        const wait=(value:unknown,fallback:number)=>{
          if(value===undefined)return fallback
          if(typeof value!=='number'||!Number.isInteger(value)||value<0)fail('waitMs must be a nonnegative integer in milliseconds. It waits for output, not process completion; values above 5000 are capped.')
          return Math.min(value as number,5000)
        }
        if(name!=='terminate'&&Object.hasOwn(args,'timeoutMs'))fail('Use waitMs instead of timeoutMs. It waits up to 5000 ms for output, not process completion. A running process keeps its ID; use monitor for later output.')
        if(name==='terminal'){
          fields(args,['command','cwd','waitMs'])
          const command=string(args.command,'command',4096)
          if(!command.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(command))fail('Invalid command text.')
          const waitMs=wait(args.waitMs,1000)
          const review=policy!.mode==='Manual'||requiresApproval
          if(deferred||reviewPreparing||(review&&mutationCount>0))return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending mutation or approval first.'}
          mutationCount++
          if(review)reviewPreparing=true
          try{
            const workspace=await rootForProject()
            const {root,relative}=location(workspace,args.cwd??'@workspace',true)
            if(attachmentPath(args.cwd)||/^@attachments(?:\/|$)/i.test(relative))fail('Terminal cwd cannot be a chat attachment.')
            const inspected=await inspectProjectTarget(root,parseProjectReference(relative))
            if(!inspected.info.isDirectory())fail('Terminal cwd must be a directory.')
            signal.throwIfAborted()
            const preview:MutationPreview={id:randomUUID(),kind:'command',path:inspected.target,summary:'Run terminal command',command,files:[],diffs:[]}
            const run=async(runSignal:AbortSignal)=>{
              try{
                if(review&&!await policy!.ask(preview,runSignal)){
                  await onReceipt?.({id:preview.id,kind:'denied',label:'Terminal command denied',message:'Not run: '+command})
                  return {status:'denied'}
                }
                const currentRoot=await rootForProject()
                if(currentRoot!==workspace)fail('Project location changed.')
                const current=await inspectProjectTarget(root,parseProjectReference(relative))
                if(!sameEntry(inspected.info,current.info)||!current.info.isDirectory())fail('Terminal working directory changed.')
                runSignal.throwIfAborted()
                const result=await manager.start(scope,command,current.target,waitMs,runSignal)
                try{await onReceipt?.({id:preview.id,kind:'terminal',label:(result.status==='failed'?'Terminal failed: ':'Ran ')+command.split(/\s+/).slice(0,4).join(' ').slice(0,100),command,process:result})}
                catch(error){await manager.terminate(scope,result.id,result.nextCursor);throw error}
                return result
              }catch(error){
                runSignal.throwIfAborted()
                const message=workspaceErrorMessage(error,'Terminal command could not be completed.')
                await onReceipt?.({id:preview.id,kind:'error',label:'Terminal failed',message})
                return {status:'error',message}
              }finally{if(review)deferred=false}
            }
            if(review){
              deferred=true
              return new DeferredOperation(preview,run)
            }
            return await run(signal)
          }finally{
            if(--mutationCount===0)pendingTargets.clear()
            if(review)reviewPreparing=false
          }
        }
        if(name==='terminal_input'){
          fields(args,['id','text','key','cursor','waitMs'])
          const id=string(args.id,'process ID',128),position=args.cursor===undefined?undefined:string(args.cursor,'cursor',512)
          let input:ReturnType<typeof validateTerminalInput>
          try{input=validateTerminalInput(args.text,args.key)}catch(error){throw new WorkspaceAccessError((error as Error).message)}
          const waitMs=wait(args.waitMs,1000),review=policy!.mode==='Manual'||requiresApproval
          if(deferred||reviewPreparing||(review&&mutationCount>0))return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending mutation or approval first.'}
          const cwd=manager.inputTarget(scope,id,position)
          const preview:MutationPreview={id:randomUUID(),kind:'command',path:cwd,summary:'Send terminal input',command:[...(input.text!==undefined?['Type '+JSON.stringify(input.text)]:[]),...(input.key?['Press '+input.key]:[])].join('\n'),files:[],diffs:[]}
          const run=async(runSignal:AbortSignal)=>{
            try{
              if(review&&!await policy!.ask(preview,runSignal)){
                await onReceipt?.({id:preview.id,kind:'denied',label:'Terminal input denied',message:'Not sent.'})
                return {status:'denied'}
              }
              runSignal.throwIfAborted()
              const result=await manager.input(scope,id,input.text,input.key,position,waitMs,runSignal)
              await onReceipt?.({id:preview.id,kind:'terminal',label:'Sent terminal input',process:result})
              return result
            }catch(error){
              runSignal.throwIfAborted()
              const message=workspaceErrorMessage(error,'Terminal input could not be sent. Monitor the process before retrying.')
              await onReceipt?.({id:preview.id,kind:'error',label:'Terminal input failed',message})
              return {status:'error',message}
            }finally{if(review)deferred=false}
          }
          if(review){deferred=true;return new DeferredOperation(preview,run)}
          mutationCount++
          try{return await run(signal)}finally{if(--mutationCount===0)pendingTargets.clear()}
        }
        fields(args,name==='monitor'?['id','cursor','waitMs']:['id','cursor'])
        const id=string(args.id,'process ID',128),position=args.cursor===undefined?undefined:string(args.cursor,'cursor',512)
        const result=name==='monitor'?await manager.monitor(scope,id,position,wait(args.waitMs,2000),signal):await manager.terminate(scope,id,position)
        await onReceipt?.({id:randomUUID(),kind:'terminal',label:name==='monitor'?'Monitored terminal':'Stopped terminal',process:result})
        return result
      }
      if (name !== 'read' && name !== 'list' && name !== 'search' && !mutationContracts.some(tool=>tool.name===name)) fail('Unknown or unavailable tool.')
      const alias=attachmentPath(args.path)
      const skillAlias=typeof args.path==='string'&&/^@skills(?:[\\/]|$)/i.test(args.path)?args.path:undefined
      if(skillAlias&&((name!=='read'&&name!=='list')||!skills||!policy))fail('Skill resources are read-only. Use tools.read or tools.list with an enabled skill alias.')
      if(alias&&name!=='read')fail('Chat attachments are read-only; use tools.read with the exact alias.')
      const mutation=name==='create_file'||name==='edit_file'||name==='delete'
      if(mutation){
        if(!policy) fail('Mutation tools are unavailable.')
        const review = policy!.mode === 'Manual' || requiresApproval
        if (deferred || reviewPreparing || (review && mutationCount > 0))
          return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending mutation or approval before requesting another confirmation.'}
        mutationCount++
        if (review) reviewPreparing = true
        const previous=mutationTail
        let release!: ()=>void
        const done=new Promise<void>(resolve=>{release=resolve})
        mutationTail=previous.then(()=>done)
        try{
          // Reserve the FIFO position before asynchronous path resolution.
          // Keep batch targets until the last queued member settles so aliases
          // and parent/child conflicts cannot turn into accidental sequential edits.
          await previous
          signal.throwIfAborted()
          if (deferred) return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending approval first.'}
          const workspace=await rootForProject()
          signal.throwIfAborted()
          if(name==='create_file')fields(args,['path','content'])
          if(name==='edit_file')fields(args,['path','oldText','newText'])
          const operations:{name:MutationName;args:Record<string,unknown>}[] = name==='create_file'
            ? [{name:'write',args}]
            : name==='edit_file' ? [{name:'edit',args:{path:args.path,edits:[{oldText:args.oldText,newText:args.newText}]}}]
            : [{name:'delete',args}]
          const preparedChanges:PreparedMutation[]=[]
          let previewBytes=2
          const reserved=new Set<string>()
          for(const operation of operations){
            signal.throwIfAborted()
            const {root,relative,display,external}=location(workspace,operation.args.path,true)
            protectedMutationPath(absoluteToolPath(root,relative),workspace)
            if(attachmentPath(operation.args.path)||/^@attachments(?:\/|$)/i.test(relative))fail('Chat attachment paths are read-only.')
            const full=absoluteToolPath(root,relative).split(path.sep).join('/')
            const key=process.platform==='win32'||process.platform==='darwin'?full.toLowerCase():full
            if ([...pendingTargets,...reserved].some(target=>target===key || !target || !key || target.startsWith(key+'/') || key.startsWith(target+'/')))
              return {status:'error',code:'MUTATION_CONFLICT',message:'Concurrent mutations target overlapping paths. Await each edit to the same file before starting another.'}
            reserved.add(key)
            const prepared=await prepareMutation(root,operation.name,relative,operation.args,signal,policy!.recycle)
            prepared.workspaceRoot=workspace
            prepared.relative=relative
            if(external){
              const preview=prepared.preview
              prepared.preview={...preview,path:display,summary:preview.summary.replace(relative,display),
                files:preview.files.map(file=>({...file,path:publicPath(root,file.path,true)})),
                diffs:preview.diffs.map(diff=>({...diff,filename:publicPath(root,diff.filename,true)}))}
            }
            previewBytes+=Buffer.byteLength(JSON.stringify(prepared.preview))+1
            if(previewBytes>512*1024)fail('Change exceeds the review limit. Split it into smaller edits.')
            preparedChanges.push(prepared)
          }
          for(const key of reserved)pendingTargets.add(key)
          const execute=async(runSignal:AbortSignal)=>{
            const results:Record<string,unknown>[]=[]
            let stopped=false
            for(const prepared of preparedChanges){
              runSignal.throwIfAborted()
              const {preview}=prepared
              if(stopped){results.push({status:'not_run',path:preview.path});continue}
              if(prepared.beforeHash!==null&&prepared.beforeHash===prepared.afterHash){
                results.push({status:'unchanged',path:preview.path});continue
              }
              try{
                if(review&&!await policy!.ask(preview,runSignal)){
                  await onReceipt?.({id:preview.id,kind:'denied',label:preview.summary,message:'Rejected by user. Not run.'})
                  results.push({status:'denied',path:preview.path});stopped=true;continue
                }
                runSignal.throwIfAborted()
                const value=await policy!.apply(prepared,runSignal)
                const result={path:preview.path,status:'applied',...(value&&typeof value==='object'?value:{})}
                results.push(result)
                if(result.status==='error'||result.status==='denied'){stopped=true}
              }catch(error){
                runSignal.throwIfAborted()
                const message=workspaceErrorMessage(error,'Workspace operation could not be completed.')
                await onReceipt?.({id:preview.id,kind:'error',label:'Change not applied: '+preview.path,message})
                results.push({status:'error',path:preview.path,message})
                stopped=true
              }
            }
            if(results.length===1)return results[0]
            const applied=results.some(result=>result.status==='applied')
            const failure=results.find(result=>result.status==='error'||result.status==='denied')
            return {status:failure?(applied?'partial':failure.status):applied?'applied':'unchanged',results}
          }
          signal.throwIfAborted()
          const first=preparedChanges.find(change=>change.beforeHash===null||change.beforeHash!==change.afterHash)
          if(review&&first){
            deferred=true
            return new DeferredOperation(first.preview,async runSignal=>{
              try{return await execute(runSignal)}finally{deferred=false}
            })
          }
          return await execute(signal)
        }finally{
          if (--mutationCount===0) pendingTargets.clear()
          if(review)reviewPreparing=false
          release()
        }
      }
      if(requiresApproval&&policy){
        if(deferred||reviewPreparing||mutationCount)return {status:'error',code:'APPROVAL_BOUNDARY',message:'Finish the pending mutation or approval before requesting another confirmation.'}
        reviewPreparing=true
        let relative: string
        try {
          if(alias||skillAlias)relative=(alias??skillAlias)!
          else { const root=await rootForProject(); signal.throwIfAborted(); relative=location(root,args.path??'',!!policy).display }
          deferred=true
        } finally {reviewPreparing=false}
        const preview:MutationPreview={id:randomUUID(),kind:'inspect',path:relative||'.',summary:name==='read'?'Read '+(relative||'.'):name==='list'?'List '+(relative||'.'):'Search '+String(args.query).slice(0,100),files:[],diffs:[]}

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
      if(alias) {
        fields(args,['path'])
        if(!readAttachment)fail('This attachment is not available in the current chat.')
        const {bytes,mediaType}=await readAttachment!(alias,signal)
        signal.throwIfAborted()
        const result=new ImageRead(alias,bytes,mediaType)
        await onReceipt?.({id:randomUUID(),label:'Read '+alias,...result.metadata})
        return result
      }
      const workspace = await rootForProject()
      signal.throwIfAborted()
      const skillLocation=skillAlias?await skills!.resolveAlias(skillAlias):undefined
      const {root,relative,external}=skillLocation?{...skillLocation,external:false}:location(workspace,args.path??(name==='search'||name==='list'?'':undefined),!!policy)
      if(!skillLocation)protectControlRead(absoluteToolPath(root,relative))
      const scopedArgs={...args,path:relative}
      if (name === 'list') {
        const result = await listDirectory(root,relative,scopedArgs,signal,external,skillLocation?.display)
        await onReceipt?.({id:randomUUID(),label:'Listed '+(result.path||'.'),kind:'list',path:result.path,entries:result.entries.map(entry=>entry.name),lineCounts:Object.fromEntries(result.entries.filter(entry=>entry.totalLines!==undefined).map(entry=>[entry.name,entry.totalLines!])),limited:!!result.nextCursor})
        return result
      }
      if (name === 'read') {
        const result = await read(root, scopedArgs, signal, external, skillLocation?.display)
        if(result instanceof ImageRead) {
          await onReceipt?.({id:randomUUID(),label:'Read '+result.metadata.path,...result.metadata})
        } else if (result.kind === 'file' && typeof result.text === 'string') {
          await onReceipt?.({ id: randomUUID(), label: 'Read ' + result.path, kind: 'read', path: result.path,
            startLine: result.startLine!, endLine: result.endLine!, text: result.text, limited: result.limited })
        } else if (result.kind === 'missing') {
          await onReceipt?.({ id: randomUUID(), kind: 'error', label: 'Not found: ' + result.path, message: result.message })
        }
        return result
      }
      const result = await search(root, scopedArgs, signal)
      if(external)result.matches=result.matches.map(match=>({...match,path:publicPath(root,match.path,true)}))
      await onReceipt?.({ id: randomUUID(), label: 'Searched ' + String(args.query).slice(0, 100), kind: 'search',
        summary: result.matches.length + ' matches' + (result.limited ? ' (limited)' : ''), matches: result.matches, limited: result.limited })
      return result
    } catch (error) {
      signal.throwIfAborted()
      const message = workspaceErrorMessage(error, 'Workspace operation failed.')
      await onReceipt?.({ id: randomUUID(), label: (name==='discover'?'Find tools':name.charAt(0).toUpperCase()+name.slice(1))+' failed', kind: 'error', message, ...((name==='discover'||name==='describe')?{internalDiscovery:true as const}:{}) })
      return { status: 'error', code: 'TOOL_ERROR', message }
    }
  }
  return {dispatch}
}
export function createReadOnlyRegistry(rootForProject: () => Promise<string>, onReceipt?: (receipt: WorkspaceToolReceipt) => Promise<void>): CodeModeDispatch {
  return createWorkspaceRegistry(rootForProject,onReceipt).dispatch
}
