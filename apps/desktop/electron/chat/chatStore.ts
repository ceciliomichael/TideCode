import { approvalOn, approvalOff, readApprovalOption, storedApprovalOption } from '../../src/shared/codeModeApproval.ts'
import type { CodeModeLanguage } from '../../src/shared/codeModeLanguage.ts'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { inspectProjectTarget, parseProjectReference, readProjectBytes } from '../projects/projectFilesystem.ts'
import { profileDirectory, isMissing } from '../projects/profileStorage.ts'
import type { ModelMessage } from 'ai'
import { normalizeContextCompaction, type CompactionReceipt } from '../../src/shared/contextCompaction.ts'
import type { CreatedParent } from '../ai/codeMode/createdParents.ts'
import { nextPreflightCheckpoint, parsePreflightCheckpoint, type PreflightCall } from '../ai/codeMode/preflight.ts'
import type { AiRunEvent, AiTextMessage, AiContextEstimate, WorkspaceToolReceipt, MutationPreview, WorkspaceDiff } from '../../src/shared/ai'
import type { FollowUpEntry, ChatStartRequest, ChatThreadMetadata, ChatThreadPatch, StoredChatMessage } from '../../src/shared/chatHistory'
import { ChatAttachments, ChatAttachmentError, isAttachmentAlias } from './chatAttachments.ts'
import { validateChatDraft } from './chatDraft.ts'
import { codeModeExample, type CodeModeExample } from '../../src/shared/codeModePrompt.ts'
import { spliceDraft, type ComposerDraft } from '../../src/shared/composerMentions.ts'
import type { Snapshot, RollbackOperation, RollbackChange, RollbackSession } from '../ai/codeMode/rollback.ts'

type ThreadRow = { example_json?: string | null; id: string; title: string; project_id: string; updated_at: number; profile_id: string; pinned: number; archived: number }
type TurnRow = { activity_deferred?: number; reasoning_segments_json?: string | null; text_segments_json?: string | null; run_id: string; user_text: string; assistant_text: string; reasoning: string; model: string; status: 'running' | 'completed' | 'cancelled' | 'error'; started_at: number; thinking_at: number | null; text_at: number | null; finished_at: number | null; error: string | null; input_tokens: number | null; output_tokens: number | null; owner_pid: number; draft_json: string | null; draft_relative_text: string | null; tool_receipts_json: string | null; context_json: string | null }
type RollbackSessionHeader = Omit<RollbackSession, 'changes' | 'draft'>
export type RollbackSessionSummary = RollbackSessionHeader & { paths: Pick<RollbackChange, 'path' | 'root'>[]; draft?: ComposerDraft }
const rollbackHeaderColumns = 'id,thread_id,project_id,target_id,tail_id,root,state,inflight,owner_pid'
function rollbackHeader(row: Record<string, unknown>): RollbackSessionHeader {
  return {
    id: String(row.id), threadId: String(row.thread_id), turnId: String(row.target_id),
    tailId: String(row.tail_id), projectId: String(row.project_id), root: row.root === null ? null : String(row.root),
    state: row.state as RollbackSession['state'], inflight: row.inflight === null ? null : String(row.inflight),
    ownerPid: Number(row.owner_pid),
  }
}
function rollbackDraft(raw: unknown): ComposerDraft | undefined {
  try { return raw ? validateChatDraft(JSON.parse(String(raw))) : undefined }
  catch { return undefined /* Optional draft damage never invalidates the actual journal. */ }
}
const metadata = (row: ThreadRow): ChatThreadMetadata => ({ id: row.id, title: row.title, projectId: row.project_id, updatedAt: row.updated_at, providerProfileId: row.profile_id, pinned: !!row.pinned, archived: !!row.archived, codeModeExample })
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' } }
type ProviderTrace = { profileId:string; messages:ModelMessage[] }
type CompactionState = { profileId:string; stepCount:number; rawPrefixHash:string; history:ModelMessage[] }
type CompactionCheckpoint = CompactionState & {digest:string}
const hashJson=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const isProviderHistory=(messages:unknown):messages is ModelMessage[] => Array.isArray(messages)&&messages.every(message=>
  !!message&&typeof message==='object'&&['assistant','tool','user'].includes(message.role)&&
  (message.role==='tool'?Array.isArray(message.content):typeof message.content==='string'||Array.isArray(message.content)))
function providerTrace(raw:string|null):ProviderTrace|undefined {
  if(!raw)return undefined
  const trace=JSON.parse(raw) as ProviderTrace
  if(!trace||typeof trace.profileId!=='string'||!isProviderHistory(trace.messages))throw new Error('Invalid saved Code Mode history.')
  return trace
}
function parseCompaction(raw:string,trace:ProviderTrace|undefined):CompactionCheckpoint {
  const saved=JSON.parse(raw) as CompactionCheckpoint
  if(!saved||typeof saved.profileId!=='string'||!Number.isSafeInteger(saved.stepCount)||saved.stepCount<0||
    saved.stepCount>(trace?.messages.length??0)||(trace&&trace.profileId!==saved.profileId)||!isProviderHistory(saved.history)||!saved.history.length)
    throw new Error('Invalid saved context compaction checkpoint.')
  const {digest,...state}=saved
  if(digest!==hashJson(state)||saved.rawPrefixHash!==hashJson(trace?.messages.slice(0,saved.stepCount)??[]))throw new Error('Saved context compaction checkpoint changed.')
  return saved
}
/** Same connection keeps actual provider parts. Switching connections only
 * carries generic user/text/tool data plus host-owned image references. */
function appendProviderHistory(target:ModelMessage[],saved:ModelMessage[],sameProfile:boolean) {
  if(sameProfile){for(const message of saved)target.push(message);return}
  for(const message of saved){
    if(message.role==='assistant'&&Array.isArray(message.content)){
      const content=message.content.flatMap<import('ai').TextPart|import('ai').ToolCallPart>(part=>{
        if(part.type==='text')return [{type:'text',text:part.text}]
        if(part.type==='tool-call')return [{type:'tool-call',toolCallId:part.toolCallId,toolName:part.toolName,input:part.input}]
        return []
      })
      if(content.length)target.push({role:'assistant',content})
    }else if(message.role==='tool'){
      const content=message.content.flatMap<import('ai').ToolResultPart>(part=>part.type==='tool-result'?[{
        type:'tool-result',toolCallId:part.toolCallId,toolName:part.toolName,output:part.output,
        ...(Array.isArray(part.providerOptions?.tidecode?.readImages)?{providerOptions:{tidecode:{readImages:part.providerOptions.tidecode.readImages}}}:{})
      }]:[])
      if(content.length)target.push({role:'tool',content})
    }else target.push(message)
  }
}
function plainProviderHistory(messages:ModelMessage[]):AiTextMessage[] {
  const result:AiTextMessage[]=[]
  for(const message of messages){
    if(message.role!=='user'&&message.role!=='assistant')continue
    const text=typeof message.content==='string'?message.content:message.content.flatMap(part=>part.type==='text'?[part.text]:[]).join('')
    if(text.trim())result.push({role:message.role,content:text})
  }
  return result
}
/** One replay path for real requests and legacy display-only estimates.
 * A preview never creates a user turn or rewrites a saved provider trace. */
function replayProviderHistory(db:DatabaseSync,threadId:string,profileId:string,providerHistory:ModelMessage[],beforeSeq:number|null=null,visit?:(messages:readonly ModelMessage[])=>void,signal?:AbortSignal) {
  const latest=db.prepare('SELECT seq,compaction_json FROM turns WHERE thread_id=? AND (? IS NULL OR seq<?) AND compaction_json IS NOT NULL ORDER BY seq DESC LIMIT 1').get(threadId,beforeSeq,beforeSeq)
  let history:AiTextMessage[]=[]
  let previousOption=false
  let previousLanguage:CodeModeLanguage='python'
  const rows=db.prepare('SELECT seq,user_text,assistant_text,status,provider_json,tool_receipts_json,approval_option,preflight_json FROM turns WHERE thread_id=? AND (? IS NULL OR seq>=?) AND (? IS NULL OR seq<?) ORDER BY seq').iterate(threadId,latest?.seq??null,latest?.seq??null,beforeSeq,beforeSeq) as Iterable<Pick<TurnRow,'user_text'|'assistant_text'|'status'>&{seq:number;provider_json:string|null;tool_receipts_json:string|null;approval_option:string|null;preflight_json:string|null}>
  for(const row of rows){
    signal?.throwIfAborted()
    const {enabled:option,language}=readApprovalOption(row.approval_option)
    const trace=providerTrace(row.provider_json)
    if(latest&&row.seq===latest.seq){
      const compacted=parseCompaction(String(latest.compaction_json),trace)
      appendProviderHistory(providerHistory,compacted.history,compacted.profileId===profileId)
      // The owning prompt and host transitions already belong to the
      // projection. Replay only newly saved genuine output after it.
      if(trace)appendProviderHistory(providerHistory,trace.messages.slice(compacted.stepCount),trace.profileId===profileId)
      previousOption=option
      previousLanguage=language
    }else{
      // Only the optional confirmation capability is disclosed, once on a
      // transition. Saved user text and the stable system prefix stay intact.
      const update=option===previousOption&&(!option||language===previousLanguage)?'':'\n\n'+(option?approvalOn(language):approvalOff)
      if(row.user_text.trim())providerHistory.push({role:'user',content:row.user_text+update})
      previousOption=option
      previousLanguage=language
      if(row.preflight_json){
        const preflight=parsePreflightCheckpoint(row.preflight_json)
        if(!preflight.initial)providerHistory.push(...preflight.messages)
      }
      if(trace){
        const saved=trace.messages
        if(row.approval_option===null){
          const first=saved.find(message=>message.role==='tool')
          if(first?.role==='tool'){
            const part=first.content[0]
            if(part?.type==='tool-result'&&part.output.type==='text'){
              try{
                const envelope=JSON.parse(part.output.value)
                if(envelope&&Object.keys(envelope).length===2&&Object.hasOwn(envelope,'result')&&['Manual','Approve for me','Full access'].includes(envelope.runtime?.approvalMode))
                  part.output={type:'text',value:JSON.stringify(envelope.result)}
              }catch{/* Leave non-envelope historical output unchanged. */}
            }
          }
        }
        appendProviderHistory(providerHistory,saved,trace.profileId===profileId)
      }else if(row.status==='completed'&&row.assistant_text.trim())providerHistory.push({role:'assistant',content:row.assistant_text})
    }
    if(row.status!=='completed'&&row.tool_receipts_json){
      const operations=(JSON.parse(row.tool_receipts_json) as WorkspaceToolReceipt[]).filter(receipt=>receipt.kind==='mutation')
      if(operations.length)providerHistory.push({role:'assistant',content:'Recorded workspace operations before the interrupted response (do not replay): '+operations.map(operation=>operation.label).join('; ')})
    }
    if(visit){visit(providerHistory);providerHistory.length=0}
    else if(!latest){
      if(row.user_text.trim())history.push({role:'user',content:row.user_text})
      if(row.status==='completed'&&row.assistant_text.trim())history.push({role:'assistant',content:row.assistant_text})
    }
  }
  if(latest&&!visit)history=plainProviderHistory(providerHistory)
  return {history,compacted:!!latest}
}
export class ChatStore {
  private database?: Promise<DatabaseSync>
  private closing = false
  private readonly attachments:ChatAttachments
  private readonly home: string
  private readonly rootForProject?: (id:string)=>Promise<string>
  constructor(home:string,rootForProject?:(id:string)=>Promise<string>){this.home=home;this.rootForProject=rootForProject;this.attachments=new ChatAttachments(home)}
  private async open() {
    const directory = await profileDirectory(this.home, true)
    const file = path.join(directory, 'chats.sqlite')
    for (const candidate of [file, file + '-wal', file + '-shm', file + '-journal']) {
      try { const info = await lstat(candidate); if (!info.isFile() || info.isSymbolicLink() || path.relative(candidate, await realpath(candidate))) throw new Error('Invalid chat database location.') }
      catch (error) { if (!isMissing(error)) throw error }
    }
    const db = new DatabaseSync(file)
    try {
      db.exec('PRAGMA busy_timeout=1500; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;')
      db.exec('BEGIN IMMEDIATE')
      const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
      if (version > 10) throw new Error('Chat database belongs to a newer TideCode version.')
      db.exec(`
        CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY,title TEXT NOT NULL,project_id TEXT NOT NULL,profile_id TEXT NOT NULL,updated_at INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS threads_project_history ON threads(project_id,archived,pinned,updated_at DESC);
        CREATE TABLE IF NOT EXISTS turns(seq INTEGER PRIMARY KEY,run_id TEXT UNIQUE NOT NULL,thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,user_text TEXT NOT NULL,assistant_text TEXT NOT NULL DEFAULT '',reasoning TEXT NOT NULL DEFAULT '',model TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('running','completed','cancelled','error')),owner_pid INTEGER NOT NULL,started_at INTEGER NOT NULL,thinking_at INTEGER,text_at INTEGER,finished_at INTEGER,error TEXT,input_tokens INTEGER,output_tokens INTEGER);
        CREATE INDEX IF NOT EXISTS turns_thread_order ON turns(thread_id,seq);
        CREATE UNIQUE INDEX IF NOT EXISTS turns_one_running ON turns(thread_id) WHERE status='running';
      `)
      if (!db.prepare('PRAGMA table_info(threads)').all().some(info => info.name === 'example_json')) db.exec('ALTER TABLE threads ADD COLUMN example_json TEXT')
      if (version < 2) db.exec(`ALTER TABLE turns ADD COLUMN draft_json TEXT;
        ALTER TABLE turns ADD COLUMN replacement INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version=2;`)
      // Keep exact relative presentation validation independent of the absolute
      // provider text; saved references never depend on today's project root.
      if (!db.prepare('PRAGMA table_info(turns)').all().some(column => column.name === 'draft_relative_text')) db.exec('ALTER TABLE turns ADD COLUMN draft_relative_text TEXT')
      if (!db.prepare('PRAGMA table_info(turns)').all().some(column => column.name === 'provider_json')) db.exec('ALTER TABLE turns ADD COLUMN provider_json TEXT')
      for (const column of ['tool_receipts_json', 'context_json', 'reasoning_segments_json', 'text_segments_json', 'approval_option', 'preflight_json', 'compaction_json']) {
        if (!db.prepare('PRAGMA table_info(turns)').all().some(info => info.name === column)) db.exec('ALTER TABLE turns ADD COLUMN ' + column + ' TEXT')
      }
      db.exec("CREATE TABLE IF NOT EXISTS code_mutations(run_id TEXT NOT NULL REFERENCES turns(run_id) ON DELETE CASCADE,id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('started','applied','unchanged','uncertain')),root TEXT NOT NULL,before_hash TEXT,after_hash TEXT,preview_json TEXT NOT NULL,PRIMARY KEY(run_id,id)); PRAGMA user_version=4;")
      for (const column of ['before_snapshot','after_snapshot']) {
        if (!db.prepare('PRAGMA table_info(code_mutations)').all().some(info=>info.name===column)) db.exec('ALTER TABLE code_mutations ADD COLUMN '+column+' TEXT')
      }
      if (!db.prepare('PRAGMA table_info(code_mutations)').all().some(info=>info.name==='owned')) db.exec('ALTER TABLE code_mutations ADD COLUMN owned INTEGER NOT NULL DEFAULT 1')
      db.exec(`CREATE TABLE IF NOT EXISTS code_reverts(
        id TEXT PRIMARY KEY,thread_id TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL,target_id TEXT NOT NULL,tail_id TEXT NOT NULL,
        root TEXT,changes_json TEXT NOT NULL,state TEXT NOT NULL,inflight TEXT,owner_pid INTEGER NOT NULL DEFAULT 0,draft_json TEXT
      );`)
      if(!db.prepare('PRAGMA table_info(code_reverts)').all().some(info=>info.name==='owner_pid'))db.exec('ALTER TABLE code_reverts ADD COLUMN owner_pid INTEGER NOT NULL DEFAULT 0')

      if(!db.prepare('PRAGMA table_info(code_reverts)').all().some(info=>info.name==='draft_json'))db.exec('ALTER TABLE code_reverts ADD COLUMN draft_json TEXT')

      if(version < 8) db.exec(`CREATE TABLE code_reverts_v8(
        id TEXT PRIMARY KEY,thread_id TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL,target_id TEXT NOT NULL,tail_id TEXT NOT NULL,
        root TEXT,changes_json TEXT NOT NULL,state TEXT NOT NULL,inflight TEXT,owner_pid INTEGER NOT NULL DEFAULT 0,draft_json TEXT
      );
      INSERT INTO code_reverts_v8 SELECT id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid,draft_json FROM code_reverts;
      DROP TABLE code_reverts;
      ALTER TABLE code_reverts_v8 RENAME TO code_reverts;`)
      db.exec('CREATE INDEX IF NOT EXISTS code_reverts_project ON code_reverts(project_id); PRAGMA user_version=10;')
      db.exec(`CREATE TABLE IF NOT EXISTS chat_followups(
        id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL, position INTEGER NOT NULL, behavior TEXT NOT NULL CHECK(behavior IN ('queue','steer')),
        entry_json TEXT NOT NULL, canonical_text TEXT NOT NULL
      ); CREATE INDEX IF NOT EXISTS chat_followups_order ON chat_followups(thread_id,position);`)
      db.exec('CREATE TABLE IF NOT EXISTS attachment_deletions(thread_id TEXT PRIMARY KEY)')
      db.exec('COMMIT')
      for(const row of db.prepare('SELECT thread_id FROM attachment_deletions').all()){
        const id=String(row.thread_id)
        // A crash between DB deletion and safe disk cleanup must not leave a forgotten private attachment folder.
        try{await this.attachments.remove(id);db.prepare('DELETE FROM attachment_deletions WHERE thread_id=?').run(id)}catch{/* Refuse unsafe cleanup; retry when storage is available. */}
      }
      const running = db.prepare("SELECT run_id,owner_pid FROM turns WHERE status='running'").all() as { run_id: string; owner_pid: number }[]
      for (const row of running) if (!alive(row.owner_pid)) {
        db.prepare("UPDATE turns SET status='cancelled',finished_at=? WHERE run_id=? AND status='running'").run(Date.now(),row.run_id)
      }
      const interrupted=db.prepare("SELECT DISTINCT m.run_id,u.owner_pid,u.status FROM code_mutations m JOIN turns u ON u.run_id=m.run_id WHERE m.state='started'").all() as {run_id:string;owner_pid:number;status:string}[]
      for(const row of interrupted)if(row.status!=='running'||!alive(row.owner_pid))await this.reconcileInterrupted(db,row.run_id)
      return db
    } catch (error) { db.close(); throw error }
  }
  private db() { if (this.closing) throw new Error('Chat storage is closing.'); return this.database ??= this.open().catch(error => { this.database = undefined; throw error }) }
  async attachImage(threadId:string,input:{name:string;bytes:Uint8Array}){
    const db=await this.db()
    if(db.prepare('SELECT thread_id FROM attachment_deletions WHERE thread_id=?').get(threadId))throw new ChatAttachmentError('This chat is being deleted.')
    const thread=db.prepare('SELECT archived FROM threads WHERE id=?').get(threadId)
    if(thread?.archived)throw new ChatAttachmentError('Restore this archived chat before attaching an image.')
    if(!thread&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(threadId))throw new ChatAttachmentError('Invalid draft chat.')
    return this.attachments.add(threadId,input)
  }
  async discardAttachments(threadId:string,aliases:string[]){return this.attachments.discard(threadId,aliases)}
  private attachmentAliases(draft?:ComposerDraft){return draft?.mentions.filter(item=>isAttachmentAlias(item.path)).map(item=>item.path)??[]}
  private persistentDraft(threadId:string,draft:ComposerDraft){
    // A saved revert can survive an exit; unsent images deliberately cannot.
    let result=draft
    for(const item of [...draft.mentions].reverse()){
      if(isAttachmentAlias(item.path)&&this.attachments.isPending(threadId,item.path))result=spliceDraft(result,item.start,item.end,'')
    }
    return result
  }
  /** Derive logical membership from durable messages, not filenames on disk.
   * During Revert, the visible history prefix owns the active attachment
   * library. The suffix remains intact for exact Redo and historical hover. */
  private attachmentReferences(db:DatabaseSync,threadId:string,activeOnly:boolean){
    const cutoff=activeOnly?db.prepare('SELECT t.seq FROM code_reverts r JOIN turns t ON t.thread_id=r.thread_id AND t.run_id=r.target_id WHERE r.thread_id=?').get(threadId)?.seq:null
    const aliases=new Set<string>()
    for(const row of db.prepare("SELECT draft_json FROM turns WHERE thread_id=? AND draft_json LIKE '%@attachments/%' AND (? IS NULL OR seq<?)").all(threadId,cutoff??null,cutoff??null)){
      try{for(const alias of this.attachmentAliases(validateChatDraft(JSON.parse(String(row.draft_json)))))aliases.add(alias)}catch{/* An invalid historical draft cannot introduce an attachment. */}
    }
    // Accepted queued or pending steering turns already own their images.
    for(const row of db.prepare("SELECT entry_json FROM chat_followups WHERE thread_id=? AND entry_json LIKE '%@attachments/%'").all(threadId)){
      try{for(const alias of this.attachmentAliases(validateChatDraft(JSON.parse(String(row.entry_json)).draft)))aliases.add(alias)}catch{/* Invalid saved follow-up. */}
    }
    return aliases
  }
  async listAttachments(threadId:string){
    const entries=await this.attachments.list(threadId)
    if(!entries.length)return entries
    const aliases=this.attachmentReferences(await this.db(),threadId,true)
    return entries.filter(entry=>aliases.has(entry.path))
  }
  async validateAttachment(threadId:string,alias:string){
    if(!this.attachments.isPending(threadId,alias)&&!this.attachmentReferences(await this.db(),threadId,false).has(alias))
      throw new ChatAttachmentError('This attachment is not in the conversation.')
    await this.attachments.validateReference(threadId,alias)
  }
  async readAttachment(threadId:string,alias:string,signal?:AbortSignal){
    signal?.throwIfAborted()
    if(!this.attachmentReferences(await this.db(),threadId,true).has(alias))
      throw new ChatAttachmentError('This attachment is not in the active conversation.')
    return this.attachments.read(threadId,alias,signal)
  }
  async attachmentPreview(threadId:string,alias:string){
    await this.validateAttachment(threadId,alias)
    const {bytes,mediaType}=await this.attachments.preview(threadId,alias)
    return { mime: mediaType, bytes: Uint8Array.from(bytes).buffer }
  }
  async saveReadImage(threadId:string,bytes:Buffer,mediaType:string,signal?:AbortSignal){return this.attachments.saveRead(threadId,bytes,mediaType,signal)}
  async readReadImage(threadId:string,id:string,signal?:AbortSignal){return this.attachments.readSaved(threadId,id,signal)}
  async list() { const db = await this.db(); return (db.prepare('SELECT * FROM threads ORDER BY updated_at DESC').all() as ThreadRow[]).map(metadata) }
  async threadExample(threadId: string): Promise<CodeModeExample> {
    const db = await this.db()
    const row = db.prepare('SELECT 1 FROM threads WHERE id=?').get(threadId)
    if (!row) throw new Error('Thread not found.')
    return codeModeExample
  }
  async read(id: string, deferActivity = false): Promise<StoredChatMessage[]> {
    const db = await this.db()
    if (!db.prepare('SELECT id FROM threads WHERE id=?').get(id)) throw new Error('Thread not found.')
    // Rich activity of settled turns is collapsed by default. Keep the
    // original text/timeline, context and legacy steer bubbles in the initial
    // payload; fetch only bulky, genuinely collapsed details on expansion.
    const deferred = deferActivity ? `CASE WHEN status <> 'running' AND finished_at IS NOT NULL
      AND length(CAST(reasoning AS BLOB)) + coalesce(length(CAST(tool_receipts_json AS BLOB)),0) > 4096
      AND instr(coalesce(tool_receipts_json,''),'"steer"') = 0
      AND (thinking_at IS NOT NULL OR coalesce(length(CAST(tool_receipts_json AS BLOB)),0)>2)
      AND (trim(reasoning,char(9)||char(10)||char(13)||' ')<>'' OR coalesce(length(CAST(tool_receipts_json AS BLOB)),0)>2)
      THEN 1 ELSE 0 END` : '0'
    const rows = db.prepare(deferActivity ? `WITH flags AS MATERIALIZED (SELECT run_id, ${deferred} AS activity_deferred FROM turns WHERE thread_id=?)
      SELECT turns.run_id,user_text,assistant_text,CASE WHEN activity_deferred THEN '' ELSE reasoning END AS reasoning,
      model,status,owner_pid,started_at,thinking_at,text_at,finished_at,error,input_tokens,output_tokens,draft_json,draft_relative_text,
      CASE WHEN activity_deferred THEN NULL ELSE reasoning_segments_json END AS reasoning_segments_json,text_segments_json,
      CASE WHEN activity_deferred THEN NULL ELSE tool_receipts_json END AS tool_receipts_json,context_json,activity_deferred
      FROM flags JOIN turns ON turns.run_id=flags.run_id ORDER BY seq` : `SELECT run_id,user_text,assistant_text,reasoning,model,status,owner_pid,started_at,thinking_at,text_at,finished_at,
      error,input_tokens,output_tokens,draft_json,draft_relative_text,reasoning_segments_json,text_segments_json,tool_receipts_json,context_json FROM turns WHERE thread_id=? ORDER BY seq`).all(id) as TurnRow[]
    return rows.flatMap(row => {
      let draft: StoredChatMessage['draft']
      try { if (row.draft_json !== null) draft = validateChatDraft(JSON.parse(row.draft_json), row.draft_relative_text ?? row.user_text) }
      catch { /* A damaged optional presentation record never hides the saved canonical message. */ }
      return [{ role: 'user', text: row.user_text, turnId: row.run_id, ...(draft ? {draft} : {}) }, { role: 'assistant', text: row.assistant_text, live: { id: row.run_id, model: row.model, status: row.status === 'running' && !alive(row.owner_pid) ? 'cancelled' : row.status, startedAt: row.started_at, ...(row.activity_deferred ? {activityDeferred:true as const} : {}), reasoning: row.reasoning, ...(row.reasoning_segments_json ? {reasoningSegments:JSON.parse(row.reasoning_segments_json)} : {}), ...(row.text_segments_json ? {textSegments:JSON.parse(row.text_segments_json)} : {}), reasoningStartedAt: row.thinking_at ?? undefined, firstTextAt: row.text_at ?? undefined, finishedAt: row.finished_at ?? undefined, error: row.error ?? undefined, ...(row.tool_receipts_json ? {toolReceipts: JSON.parse(row.tool_receipts_json) as WorkspaceToolReceipt[]} : {}), ...(row.context_json ? {contextEstimate: JSON.parse(row.context_json) as AiContextEstimate} : {}), usage: row.input_tokens !== null && row.output_tokens !== null ? { inputTokens: row.input_tokens, outputTokens: row.output_tokens } : undefined } }]
    })
  }
  async readActivity(threadId: string, runId: string): Promise<import('../../src/shared/chatHistory').SavedChatActivity> {
    const row = (await this.db()).prepare('SELECT reasoning,reasoning_segments_json,tool_receipts_json FROM turns WHERE thread_id=? AND run_id=?').get(threadId,runId)
    if (!row) throw new Error('Saved activity is unavailable.')
    return { reasoning: String(row.reasoning), ...(row.reasoning_segments_json ? {reasoningSegments:JSON.parse(String(row.reasoning_segments_json))} : {}),
      ...(row.tool_receipts_json ? {toolReceipts:JSON.parse(String(row.tool_receipts_json))} : {}) }
  }
  async followUps(): Promise<FollowUpEntry[]> {
    return (await this.db()).prepare('SELECT entry_json FROM chat_followups ORDER BY thread_id,position').all().map(row=>JSON.parse(String(row.entry_json)))
  }
  async enqueueFollowUp(entry:FollowUpEntry, canonicalText:string) {
    const db=await this.db()
    return this.attachments.commit(entry.threadId,this.attachmentAliases(entry.draft),()=>{
    db.exec('BEGIN IMMEDIATE')
    try {
      const thread=db.prepare('SELECT project_id,profile_id,archived FROM threads WHERE id=?').get(entry.threadId)
      const turn=db.prepare('SELECT status,owner_pid FROM turns WHERE run_id=? AND thread_id=?').get(entry.runId,entry.threadId)
      if(!thread||thread.archived||thread.project_id!==entry.projectId||thread.profile_id!==entry.profileId||!turn||turn.owner_pid!==process.pid)
        throw new Error('The conversation is no longer available for this follow-up.')
      const count=Number(db.prepare('SELECT COUNT(*) AS n FROM chat_followups WHERE thread_id=?').get(entry.threadId)?.n)
      if(count>=64)throw new Error('This conversation already has 64 pending messages.')
      const serialized=JSON.stringify(entry)
      const bytes=Buffer.byteLength(serialized)+Buffer.byteLength(canonicalText)
      const perThread=Number(db.prepare("SELECT COALESCE(SUM(length(CAST(entry_json AS BLOB))+length(CAST(canonical_text AS BLOB))),0) AS n FROM chat_followups WHERE thread_id=?").get(entry.threadId)?.n)
      const total=Number(db.prepare("SELECT COALESCE(SUM(length(CAST(entry_json AS BLOB))+length(CAST(canonical_text AS BLOB))),0) AS n FROM chat_followups").get()?.n)
      if(perThread+bytes>4_000_000||total+bytes>16_000_000)throw new Error('Pending messages are too large. Remove or send some before adding more.')

      const position=Number(db.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM chat_followups WHERE thread_id=?').get(entry.threadId)?.p)
      db.prepare('INSERT INTO chat_followups(id,thread_id,run_id,position,behavior,entry_json,canonical_text) VALUES(?,?,?,?,?,?,?)').run(entry.id,entry.threadId,entry.runId,position,entry.behavior,serialized,canonicalText)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
    })
  }
  async removeFollowUp(id:string) { (await this.db()).prepare('DELETE FROM chat_followups WHERE id=?').run(id) }
  async moveFollowUp(id:string,beforeId:string|null) {
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      const item=db.prepare('SELECT thread_id FROM chat_followups WHERE id=?').get(id)
      if(!item)throw new Error('This pending message is no longer available.')
      const ids=db.prepare('SELECT id FROM chat_followups WHERE thread_id=? ORDER BY position').all(item.thread_id).map(row=>String(row.id))
      const rest=ids.filter(value=>value!==id)
      if(beforeId===id){db.exec('COMMIT');return}
      const index=beforeId===null?rest.length:rest.indexOf(beforeId)
      if(index<0)throw new Error('The pending messages changed.')
      rest.splice(index,0,id)
      const update=db.prepare('UPDATE chat_followups SET position=? WHERE id=?')
      rest.forEach((value,position)=>update.run(position+1,value))
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  /** Steer closes the active turn at a completed tool boundary. Promote the
   * pending steering messages as actual next turns; a normal begin transaction
   * consumes each entry, so editing and rollback use independent turn IDs. */
  async prioritizeSteering(id:string,signal:AbortSignal):Promise<boolean> {
    const db=await this.db();signal.throwIfAborted()
    db.exec('BEGIN IMMEDIATE')
    try{
      const turn=db.prepare("SELECT thread_id FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
      if(!turn)throw new Error('Chat checkpoint no longer exists.')
      const rows=db.prepare('SELECT id,run_id,behavior FROM chat_followups WHERE thread_id=? ORDER BY position').all(turn.thread_id)
      const steers=rows.filter(row=>row.run_id===id&&row.behavior==='steer')
      if(steers.length){
        const other=rows.filter(row=>row.run_id!==id||row.behavior!=='steer')
        const update=db.prepare('UPDATE chat_followups SET position=? WHERE id=?')
        ;[...steers,...other].forEach((row,index)=>update.run(index+1,row.id))
      }
      signal.throwIfAborted()
      db.exec('COMMIT');return steers.length>0
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async begin(request: ChatStartRequest, signal?: AbortSignal, absoluteText?: string, providerHistory?: ModelMessage[]): Promise<AiTextMessage[]> {
    const draft = validateChatDraft(request.draft, request.text)
    const text = absoluteText ?? request.text
    if (typeof text !== 'string' || !text.trim() || text.length > 2_000_000) throw new Error('Invalid provider message text.')
    const replace = request.replace
    if (replace !== undefined && (!replace || typeof replace !== 'object' || typeof replace.turnId !== 'string' || !replace.turnId || replace.turnId.length > 200 || typeof replace.expectedTailId !== 'string' || !replace.expectedTailId || replace.expectedTailId.length > 200 || (replace.revertId !== undefined && (typeof replace.revertId !== 'string' || !replace.revertId || replace.revertId.length > 200)))) throw new Error('Invalid chat edit.')
    const db = await this.db(); const now = Date.now()
    const newExample = codeModeExample
    signal?.throwIfAborted()
    return this.attachments.commit(request.threadId,this.attachmentAliases(draft),()=>{
    signal?.throwIfAborted()
    db.exec('BEGIN IMMEDIATE')
    try {
      if(db.prepare('SELECT thread_id FROM attachment_deletions WHERE thread_id=?').get(request.threadId))throw new ChatAttachmentError('This chat is being deleted.')
      const existing = db.prepare('SELECT * FROM threads WHERE id=?').get(request.threadId) as ThreadRow | undefined
      const interrupted = db.prepare("SELECT run_id,owner_pid FROM turns WHERE thread_id=? AND status='running'").get(request.threadId) as {run_id:string;owner_pid:number} | undefined
      if (interrupted && !alive(interrupted.owner_pid)) db.prepare("UPDATE turns SET status='cancelled',finished_at=? WHERE run_id=? AND status='running'").run(now,interrupted.run_id)
      const pendingRevert=db.prepare('SELECT id,thread_id,target_id,tail_id,state,inflight,owner_pid FROM code_reverts WHERE project_id=? AND thread_id=?').get(request.projectId,request.threadId)
      const finalizing=!!(pendingRevert&&replace&&pendingRevert.id===replace.revertId&&pendingRevert.thread_id===request.threadId&&pendingRevert.target_id===replace.turnId&&pendingRevert.tail_id===replace.expectedTailId)
      if(replace?.revertId && !finalizing)throw new Error('The revert preview is no longer active.')
      if((pendingRevert&&!finalizing)||db.prepare("SELECT 1 FROM code_reverts WHERE project_id=? AND (state<>'preview' OR inflight IS NOT NULL OR owner_pid<>?)").get(request.projectId,process.pid))
        throw new Error('Resolve the pending workspace revert before sending another message.')
      if (existing && (existing.archived || existing.project_id !== request.projectId)) throw new Error('Thread is archived or belongs to another account or project.')
      if (request.switchFromProfileId !== undefined && (!existing || existing.profile_id !== request.switchFromProfileId || existing.profile_id === request.profileId)) throw new Error('Conversation provider changed. Review the provider switch again.')
      if (existing && existing.profile_id !== request.profileId && request.switchFromProfileId !== existing.profile_id) throw new Error('Confirm switching this conversation to another provider.')
      if (replace) {
        if (!existing || db.prepare("SELECT run_id FROM turns WHERE thread_id=? AND status='running'").get(request.threadId)) throw new Error('Only an inactive saved thread may be edited.')
        if (db.prepare('SELECT run_id FROM turns WHERE run_id=?').get(request.id)) throw new Error('Invalid replacement run identity.')
        const tail = db.prepare('SELECT run_id FROM turns WHERE thread_id=? ORDER BY seq DESC LIMIT 1').get(request.threadId)
        const target = db.prepare('SELECT seq FROM turns WHERE thread_id=? AND run_id=?').get(request.threadId,replace.turnId)
        if (tail?.run_id !== replace.expectedTailId || !target) throw new Error('Conversation changed. Review it again before editing.')
        if (!finalizing && db.prepare("SELECT 1 FROM code_mutations m JOIN turns t ON t.run_id=m.run_id WHERE t.thread_id=? AND t.seq>=? AND m.state IN ('started','applied','uncertain')").get(request.threadId,target.seq))
          throw new Error(pendingRevert?'Finish the workspace revert in the other conversation before replacing this message with tool changes.':'Preview the workspace rollback before replacing a turn with tool changes.')
        db.prepare('DELETE FROM turns WHERE thread_id=? AND seq>=?').run(request.threadId,target.seq)
        if(finalizing&&pendingRevert) db.prepare('DELETE FROM code_reverts WHERE id=?').run(pendingRevert.id)
      }
      if (!existing) db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at,example_json) VALUES(?,?,?,?,?,?)').run(request.threadId, request.title, request.projectId, request.profileId, now, JSON.stringify(newExample))
      else db.prepare('UPDATE threads SET updated_at=?,profile_id=?,example_json=? WHERE id=?').run(now,request.profileId,JSON.stringify(codeModeExample),request.threadId)
      if(request.followUpId){
        const row=db.prepare('SELECT entry_json,id FROM chat_followups WHERE thread_id=? ORDER BY position LIMIT 1').get(request.threadId)
        if(row?.id!==request.followUpId)throw new Error('The pending message order changed. Review the queue before resuming.')
        const entry=row?JSON.parse(String(row.entry_json)) as FollowUpEntry:undefined
        if(!entry||request.replace||entry.text!==request.text||entry.profileId!==request.profileId||entry.model!==request.model||entry.effort!==request.effort||entry.approvalMode!==request.approvalMode||(entry.serviceTier??'standard')!==(request.serviceTier??'standard')||
          (entry.contextCompaction!==undefined&&JSON.stringify(normalizeContextCompaction(entry.contextCompaction))!==JSON.stringify(normalizeContextCompaction(request.contextCompaction))))
          throw new Error('The pending message changed. Review it before resuming.')
        db.prepare('DELETE FROM chat_followups WHERE id=?').run(request.followUpId)
      }
      db.prepare("INSERT INTO turns(run_id,thread_id,user_text,model,status,owner_pid,started_at,draft_json,draft_relative_text,replacement,approval_option) VALUES(?,?,?,?,'running',?,?,?,?,?,?)").run(request.id,request.threadId,text,request.model,process.pid,now,draft ? JSON.stringify(draft) : null,draft && absoluteText !== undefined ? request.text : null,+!!replace,storedApprovalOption(request.approvalMode==='Approve for me'))
      // The latest surviving compaction is part of its owning turn. Replacing
      // that turn automatically removes the checkpoint. Query only the active
      // suffix, never load earlier summarized provider traces or text again.
      let history:AiTextMessage[]=[]
      if(providerHistory){
        history=replayProviderHistory(db,request.threadId,request.profileId,providerHistory).history
        // Actual provider admission and compaction own the active context
        // budget; an arbitrary stored-history size cap cannot prevent rescue.
      }else{
        const rows=db.prepare('SELECT user_text,assistant_text,status FROM turns WHERE thread_id=? ORDER BY seq').iterate(request.threadId) as Iterable<Pick<TurnRow,'user_text'|'assistant_text'|'status'>>
        for(const row of rows){if(row.user_text.trim())history.push({role:'user',content:row.user_text});if(row.status==='completed'&&row.assistant_text.trim())history.push({role:'assistant',content:row.assistant_text})}
        if(history.length>500||history.reduce((total,message)=>total+message.content.length,0)>2_000_000)throw new Error('Conversation is too large for the current request limit.')
      }
      db.exec('COMMIT')
      return history
    } catch (error) { db.exec('ROLLBACK'); throw error }
    })
  }
  private appendReceipt(db:DatabaseSync,id:string,receipt:WorkspaceToolReceipt, runningOnly=true) {
    const row = db.prepare("SELECT tool_receipts_json FROM turns WHERE run_id=? AND (?=0 OR (owner_pid=? AND status='running'))").get(id,+runningOnly,process.pid)
    if (!row) throw new Error('Chat checkpoint no longer exists.')
    const receipts = row.tool_receipts_json ? JSON.parse(String(row.tool_receipts_json)) as WorkspaceToolReceipt[] : []
    if (receipts.length >= 64) throw new Error('Tool activity limit reached.')
    const serialized = JSON.stringify([...receipts, receipt])
    if (serialized.length > 2_000_000) throw new Error('Tool activity is too large.')
    db.prepare('UPDATE turns SET tool_receipts_json=? WHERE run_id=?').run(serialized,id)
  }
  async appendToolReceipt(id: string, receipt: WorkspaceToolReceipt) { this.appendReceipt(await this.db(),id,receipt) }

  async beginMutation(id:string,root:string,preview:MutationPreview,beforeHash:string|null,afterHash:string|null,receipt:WorkspaceToolReceipt,before?:Snapshot) {
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try {
      // Reserve the successful receipt's budget before any file can change.
      const row=db.prepare("SELECT tool_receipts_json FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
      if(!row)throw new Error('Chat checkpoint no longer exists.')
      if(db.prepare("SELECT 1 FROM code_reverts r JOIN threads h ON h.project_id=r.project_id JOIN turns t ON t.thread_id=h.id WHERE t.run_id=? AND (r.state<>'preview' OR r.inflight IS NOT NULL OR r.owner_pid<>? OR r.thread_id=h.id)").get(id,process.pid))throw new Error('Resolve the pending workspace revert before modifying files.')
      const receipts=row.tool_receipts_json?JSON.parse(String(row.tool_receipts_json)) as WorkspaceToolReceipt[]:[]
      if(receipts.length>=64||JSON.stringify([...receipts,receipt]).length>2_000_000)throw new Error('Tool activity budget reached.')
      db.prepare("INSERT INTO code_mutations(run_id,id,state,root,before_hash,after_hash,preview_json,before_snapshot) VALUES(?,?,'started',?,?,?,?,?)").run(id,preview.id,root,beforeHash,afterHash,JSON.stringify(preview),before ? JSON.stringify(before) : null)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async finishMutation(id:string,proposalId:string,state:'applied'|'unchanged'|'uncertain',receipt?:WorkspaceToolReceipt,after?:Snapshot){
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      const changed=db.prepare("UPDATE code_mutations SET state=?,after_snapshot=? WHERE run_id=? AND id=? AND state='started'").run(state,after?JSON.stringify(after):null,id,proposalId)
      if(!changed.changes)throw new Error('Mutation record no longer exists.')
      if(receipt)this.appendReceipt(db,id,receipt)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async readToolDiff(id:string,receiptId:string,relative:string):Promise<WorkspaceDiff>{
    const db=await this.db()
    const row=db.prepare("SELECT preview_json FROM code_mutations WHERE run_id=? AND id=? AND state='applied'").get(id,receiptId)
    if(!row)throw new Error('Saved change is not available.')
    const preview=JSON.parse(String(row.preview_json)) as MutationPreview
    const diff=preview.diffs.find(file=>file.filename===relative)
    if(!diff)throw new Error('This change has no text diff.')
    return diff
  }
  private async reconcileInterrupted(db:DatabaseSync,id:string){
    const rows=db.prepare("SELECT m.*,t.project_id FROM code_mutations m JOIN turns u ON u.run_id=m.run_id JOIN threads t ON t.id=u.thread_id WHERE m.run_id=? AND m.state='started'").all(id)
    for(const row of rows){
      const preview=JSON.parse(String(row.preview_json)) as MutationPreview
      let detail='The operation was interrupted; inspect the current file before retrying.'
      try{
        const projectRoot=String(row.project_id)==='chats'?null:await this.rootForProject?.(String(row.project_id))
        const external=path.isAbsolute(preview.path)
        const root=external?String(row.root):projectRoot
        const relative=external&&root?path.relative(root,preview.path).split(path.sep).join('/'):preview.path
        if(root&&path.relative(root,String(row.root))===''&&(!external||path.relative(path.parse(root).root,root)==='')){
          const target=await inspectProjectTarget(root,parseProjectReference(relative))
          if(target.info.isFile()&&preview.kind!=='delete'){
            const bytes=(await readProjectBytes(root,relative)).bytes
            const current=createHash('sha256').update(bytes).digest('hex')
            detail=current===row.after_hash?'The current file matches the proposed bytes; the interrupted operation was not replayed.':current===row.before_hash?'The current file matches the original bytes; the operation was not replayed.':'The file changed; review it before retrying.'
          }else detail='The target is present. Review it before retrying the interrupted operation.'
        }
      }catch(error){if(isMissing(error))detail='The target is no longer present. The interrupted operation was not replayed.'}
      db.exec('BEGIN IMMEDIATE')
      try{
        db.prepare("UPDATE code_mutations SET state='uncertain' WHERE run_id=? AND id=? AND state='started'").run(id,String(row.id))
        this.appendReceipt(db,id,{id:String(row.id),kind:'error',label:'Interrupted '+preview.path,message:detail},false)
        db.exec('COMMIT')
      }catch{db.exec('ROLLBACK');db.prepare("UPDATE code_mutations SET state='uncertain' WHERE run_id=? AND id=?").run(id,String(row.id))}
    }
  }
  async rollbackSource(threadId:string,turnId:string,tailId:string) {
    return this.rollbackSourceFromDb(await this.db(),threadId,turnId,tailId)
  }
  private rollbackSourceFromDb(db:DatabaseSync,threadId:string,turnId:string,tailId:string) {
    const thread=db.prepare('SELECT * FROM threads WHERE id=? AND archived=0').get(threadId) as ThreadRow|undefined
    const tail=db.prepare('SELECT run_id FROM turns WHERE thread_id=? ORDER BY seq DESC LIMIT 1').get(threadId)
    const target=db.prepare('SELECT seq FROM turns WHERE thread_id=? AND run_id=?').get(threadId,turnId)
    if(!thread||!target||tail?.run_id!==tailId||db.prepare("SELECT 1 FROM turns WHERE thread_id=? AND status='running'").get(threadId))
      throw new Error('Conversation changed or is still running. Reopen the message.')
    if(db.prepare("SELECT 1 FROM code_reverts WHERE project_id=? AND (thread_id=? OR state<>'preview' OR inflight IS NOT NULL OR owner_pid<>?)").get(thread.project_id,threadId,process.pid))throw new Error('Resolve the pending workspace revert first.')
    const rows=db.prepare("SELECT m.rowid AS operation_order,m.* FROM code_mutations m JOIN turns u ON u.run_id=m.run_id WHERE u.thread_id=? AND u.seq>=? AND m.state IN ('started','applied','uncertain') ORDER BY m.rowid").all(threadId,target.seq)
    const operations:RollbackOperation[]=rows.map(row=>{
      const preview=JSON.parse(String(row.preview_json)) as MutationPreview
      if(row.state!=='applied'||!row.before_snapshot||!row.after_snapshot||!row.owned)
        throw new Error('Cannot safely revert '+preview.path+': this historical, inherited, or interrupted operation has no verified complete backup.')
      const external=path.isAbsolute(preview.path),root=String(row.root)
      const relative=external?path.relative(root,preview.path).split(path.sep).join('/'):preview.path
      parseProjectReference(relative)
      if(external&&path.relative(path.parse(root).root,root)!=='')throw new Error('Invalid external change root.')
      return {path:relative,...(external?{root}:{}),before:JSON.parse(String(row.before_snapshot)) as Snapshot,after:JSON.parse(String(row.after_snapshot)) as Snapshot}
    })
    // Explicit Revert restores this thread's owned before-snapshots. Any
    // newer bytes at those roots are captured by planRollback before effects.
    return {projectId:thread.project_id, roots:[...new Set(rows.filter(row=>!path.isAbsolute((JSON.parse(String(row.preview_json)) as MutationPreview).path)).map(row=>String(row.root)))], operations}
  }
  async createRollback(session:RollbackSession) {
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      const source=this.rollbackSourceFromDb(db,session.threadId,session.turnId,session.tailId)
      if(source.projectId!==session.projectId)throw new Error('Project changed.')
      if(db.prepare("SELECT 1 FROM code_mutations m JOIN turns t ON t.run_id=m.run_id JOIN threads h ON h.id=t.thread_id WHERE h.project_id=? AND m.state='started'").get(session.projectId))throw new Error('A project operation is still running. Reopen the revert.')
      db.prepare('INSERT INTO code_reverts(id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid,draft_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(session.id,session.threadId,session.projectId,session.turnId,session.tailId,session.root,JSON.stringify(session.changes),session.state,session.inflight,process.pid,session.draft?JSON.stringify(this.persistentDraft(session.threadId,session.draft)):null)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async projectRevertStatus(projectId: string) {
    const row = (await this.db()).prepare('SELECT ' + rollbackHeaderColumns + ' FROM code_reverts WHERE project_id=?').get(projectId)
    return row ? rollbackHeader(row) : undefined
  }
  async projectRevertStatuses(projectId: string) {
    return (await this.db()).prepare('SELECT ' + rollbackHeaderColumns + ' FROM code_reverts WHERE project_id=?').all(projectId).map(rollbackHeader)
  }

  async revertStatus(id: string) {
    const row = (await this.db()).prepare('SELECT ' + rollbackHeaderColumns + ' FROM code_reverts WHERE id=?').get(id)
    return row ? rollbackHeader(row) : undefined
  }
  async revertStatuses() {
    return (await this.db()).prepare('SELECT ' + rollbackHeaderColumns + ' FROM code_reverts').all().map(rollbackHeader)
  }
  async revertById(id: string): Promise<RollbackSession | undefined> {
    const row = (await this.db()).prepare('SELECT ' + rollbackHeaderColumns + ',changes_json,draft_json FROM code_reverts WHERE id=?').get(id)
    if (!row) return undefined
    return { ...rollbackHeader(row), changes: JSON.parse(String(row.changes_json)), draft: rollbackDraft(row.draft_json) }
  }
  private revertPaths(db: DatabaseSync, id: string): RollbackSessionSummary['paths'] {
    // The SQLite JSON projection returns only the top-level change paths.
    // Base64 before/after snapshots never enter JavaScript for display/guards.
    return db.prepare(`SELECT json_extract(item.value,'$.path') AS path,json_extract(item.value,'$.root') AS root
      FROM code_reverts AS r, json_each(r.changes_json) AS item WHERE r.id=? ORDER BY CAST(item.key AS INTEGER)`).all(id).map(row => {
      if (typeof row.path !== 'string' || !row.path || (row.root !== null && typeof row.root !== 'string'))
        throw new Error('Invalid rollback change path.')
      return { path: row.path, ...(typeof row.root === 'string' ? { root: row.root } : {}) }
    })
  }
  async revertSummary(id: string): Promise<RollbackSessionSummary | undefined> {
    const db = await this.db()
    const row = db.prepare('SELECT ' + rollbackHeaderColumns + ',draft_json FROM code_reverts WHERE id=?').get(id)
    return row ? { ...rollbackHeader(row), draft: rollbackDraft(row.draft_json), paths: this.revertPaths(db, id) } : undefined
  }
  async revertSummaries(): Promise<RollbackSessionSummary[]> {
    const db = await this.db()
    return db.prepare('SELECT ' + rollbackHeaderColumns + ',draft_json FROM code_reverts').all().map(row => ({
      ...rollbackHeader(row), draft: rollbackDraft(row.draft_json), paths: this.revertPaths(db, String(row.id))
    }))
  }
  /** Publish the explicit redo source snapshots before the first disk effect.
   * This transaction also excludes any mutation reserved by another process. */
  async prepareRedo(session:RollbackSession,changes:RollbackSession['changes']){
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      if(db.prepare("SELECT 1 FROM code_mutations m JOIN turns t ON t.run_id=m.run_id JOIN threads h ON h.id=t.thread_id WHERE h.project_id=? AND m.state='started'").get(session.projectId))throw new Error('Another project change is running.')
      if(db.prepare("SELECT 1 FROM code_reverts WHERE project_id=? AND id<>? AND (state<>'preview' OR inflight IS NOT NULL OR owner_pid<>?)").get(session.projectId,session.id,process.pid))throw new Error('Another project revert needs recovery.')
      if(!db.prepare("UPDATE code_reverts SET changes_json=?,state='redoing',inflight=NULL WHERE id=? AND project_id=? AND owner_pid=? AND state='preview' AND inflight IS NULL AND EXISTS(SELECT 1 FROM threads WHERE id=code_reverts.thread_id AND archived=0)")
        .run(JSON.stringify(changes),session.id,session.projectId,process.pid).changes)throw new Error('The revert preview changed.')
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  /** Only the current process or a live owner's verified successor may use a
   * journal. Claim with an exact previous PID check before touching the disk. */
  async claimRollback(id:string){
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      const row=db.prepare('SELECT owner_pid FROM code_reverts WHERE id=?').get(id)
      const pid=Number(row?.owner_pid)
      const claimed=!!row&&(pid===process.pid||(!pid||!alive(pid))&&!!db.prepare('UPDATE code_reverts SET owner_pid=? WHERE id=? AND owner_pid=?').run(process.pid,id,pid).changes)
      db.exec('COMMIT')
      return claimed
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async saveRevertDraft(id:string,draft:ComposerDraft){
    const db=await this.db()
    // A delayed draft cannot resurrect a cancelled/finalized preview or write
    // into a journal now owned by another TideCode process.
    const row=db.prepare('SELECT thread_id FROM code_reverts WHERE id=?').get(id)
    if(!row)return
    db.prepare("UPDATE code_reverts SET draft_json=? WHERE id=? AND owner_pid=? AND state='preview' AND inflight IS NULL")
      .run(JSON.stringify(this.persistentDraft(String(row.thread_id),draft)),id,process.pid)
  }
  async markRollback(id:string,state:RollbackSession['state'],inflight:string|null){
    const db=await this.db()
    if(!db.prepare('UPDATE code_reverts SET state=?,inflight=? WHERE id=?').run(state,inflight,id).changes)throw new Error('Rollback session was lost.')
  }
  /** A redo-created directory has a new filesystem identity. Persist its
   * ownership only for the exact original mutation, before restoring files. */
  async refreshRecreatedParent(id:string, root:string, previous:CreatedParent, current:CreatedParent) {
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try {
      const session=db.prepare('SELECT thread_id,target_id FROM code_reverts WHERE id=? AND owner_pid=?').get(id,process.pid)
      if(!session)throw new Error('Rollback session was lost.')
      const rows=db.prepare(`SELECT m.run_id,m.id,m.root,m.after_snapshot FROM code_mutations m
        JOIN turns t ON t.run_id=m.run_id WHERE t.thread_id=? AND t.seq>=(SELECT seq FROM turns WHERE run_id=?)
        AND m.state='applied' AND m.owned=1 AND m.after_snapshot LIKE '%"createdParents"%'`).all(session.thread_id,session.target_id)
      for(const row of rows){
        if(path.relative(root,String(row.root))!=='')continue
        const snapshot=JSON.parse(String(row.after_snapshot)) as Snapshot
        let changed=false
        for(const entry of snapshot)if(entry.createdParents){
          entry.createdParents=entry.createdParents.map(parent=>{
            if(parent.path!==previous.path||parent.dev!==previous.dev||parent.ino!==previous.ino||parent.birthtimeMs!==previous.birthtimeMs)return parent
            changed=true;return current
          })
        }
        if(changed)db.prepare('UPDATE code_mutations SET after_snapshot=? WHERE run_id=? AND id=?').run(JSON.stringify(snapshot),row.run_id,row.id)
      }
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async clearRollback(id:string){
    const db=await this.db();db.prepare('DELETE FROM code_reverts WHERE id=?').run(id)
  }
  async providerHistoryPreview(threadId:string,projectId:string,beforeTurnId:string|undefined,visit:(messages:readonly ModelMessage[])=>void,signal:AbortSignal) {
    const db=await this.db()
    const owner=db.prepare('SELECT project_id,profile_id FROM threads WHERE id=?').get(threadId)
    if(!owner)return undefined
    if(owner.project_id!==projectId)throw new Error('Conversation belongs to a different project.')
    const boundary=beforeTurnId?db.prepare('SELECT seq FROM turns WHERE thread_id=? AND run_id=?').get(threadId,beforeTurnId):undefined
    if(beforeTurnId&&!boundary)throw new Error('Conversation changed.')
    const {compacted}=replayProviderHistory(db,threadId,String(owner.profile_id),[],boundary?Number(boundary.seq):null,visit,signal)
    return {compacted}
  }
  async initialProviderPreflight(threadId:string,projectId:string,beforeTurnId?:string):Promise<ModelMessage[]|undefined> {
    const db=await this.db()
    const owner=db.prepare('SELECT project_id FROM threads WHERE id=?').get(threadId)
    if(!owner)return undefined // Unsaved composer draft.
    if(owner.project_id!==projectId)throw new Error('Conversation belongs to a different project.')
    const boundary=beforeTurnId?db.prepare('SELECT seq FROM turns WHERE thread_id=? AND run_id=?').get(threadId,beforeTurnId):undefined
    if(beforeTurnId&&!boundary)throw new Error('Conversation changed.')
    const row=db.prepare('SELECT preflight_json FROM turns WHERE thread_id=? AND (? IS NULL OR seq<?) AND preflight_json IS NOT NULL ORDER BY seq LIMIT 1').get(threadId,boundary?.seq??null,boundary?.seq??null)
    if(!row)return undefined
    const record=parsePreflightCheckpoint(String(row.preflight_json))
    if(!record.initial)throw new Error('Initial workspace context is missing.')
    return record.messages
  }
  async prepareProviderPreflight(id:string,descriptions:readonly PreflightCall[],instructions:readonly PreflightCall[],workspaceAvailable=true) {
    const db=await this.db()
    const current=db.prepare("SELECT thread_id,seq,preflight_json FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
    if(!current||current.preflight_json)throw new Error('Workspace context checkpoint is unavailable.')
    // Only fetch the initial snapshot and latest checkpoint, not every
    // historical instruction file again. Sequence is stable on a branched prefix.
    const args=[current.thread_id!,current.seq!] as const
    const count=Number(db.prepare('SELECT count(*) AS count FROM turns WHERE thread_id=? AND seq<? AND preflight_json IS NOT NULL').get(...args)?.count??0)
    const firstRow=count?db.prepare('SELECT preflight_json FROM turns WHERE thread_id=? AND seq<? AND preflight_json IS NOT NULL ORDER BY seq LIMIT 1').get(...args):undefined
    const first=firstRow?parsePreflightCheckpoint(String(firstRow.preflight_json)):undefined
    const lastRow=count>1?db.prepare('SELECT preflight_json FROM turns WHERE thread_id=? AND seq<? AND preflight_json IS NOT NULL ORDER BY seq DESC LIMIT 1').get(...args):undefined
    const previous=lastRow?parsePreflightCheckpoint(String(lastRow.preflight_json)):first
    if(first&&!first.initial)throw new Error('Initial workspace context is missing.')
    const checkpoint=nextPreflightCheckpoint(previous,count,descriptions,instructions,workspaceAvailable)
    if(checkpoint){
      const serialized=JSON.stringify(checkpoint)
      if(serialized.length>2_100_000)throw new Error('Workspace context is too large to save.')
      const result=db.prepare("UPDATE turns SET preflight_json=? WHERE run_id=? AND owner_pid=? AND status='running' AND preflight_json IS NULL").run(serialized,id,process.pid)
      if(!result.changes)throw new Error('Workspace context checkpoint no longer exists.')
    }
    return {initial:first?.messages??checkpoint?.messages??[],update:checkpoint&&!checkpoint.initial?checkpoint.messages:[]}
  }
  /** Persist one logical compaction boundary and its visible activity marker
   * together. Genuine provider history remains append-only and untouched. */
  async saveCompaction(runId:string,profileId:string,stepCount:number,projectedHistory:ModelMessage[],marker:CompactionReceipt,estimate?:AiContextEstimate):Promise<void> {
    if(!Number.isSafeInteger(stepCount)||stepCount<0||!isProviderHistory(projectedHistory)||!projectedHistory.length||
      marker.kind!=='compaction'||!marker.id||typeof marker.summary!=='string'||typeof marker.label!=='string'||
      !Number.isFinite(marker.beforeTokens)||!Number.isFinite(marker.afterTokens)||!Number.isFinite(marker.at)||typeof marker.model!=='string')
      throw new Error('Invalid context compaction checkpoint.')
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try {
      const row=db.prepare("SELECT t.provider_json,t.compaction_json,h.profile_id FROM turns t JOIN threads h ON h.id=t.thread_id WHERE t.run_id=? AND t.owner_pid=? AND t.status='running'").get(runId,process.pid)
      if(!row||row.profile_id!==profileId)throw new Error('Chat checkpoint no longer exists.')
      const trace=providerTrace(row.provider_json===null?null:String(row.provider_json))
      if((trace?.messages.length??0)!==stepCount||(trace&&trace.profileId!==profileId))throw new Error('Context compaction does not match the saved provider step.')
      if(row.compaction_json&&parseCompaction(String(row.compaction_json),trace).stepCount>stepCount)throw new Error('Context compaction step moved backwards.')
      const state:CompactionState={profileId,stepCount,rawPrefixHash:hashJson(trace?.messages??[]),history:projectedHistory}
      const serialized=JSON.stringify({...state,digest:hashJson(state)} satisfies CompactionCheckpoint)
      // Projection data is local, not renderer-supplied; a generous storage
      // envelope still rejects pathological payloads before checkpointing.
      if(Buffer.byteLength(serialized)>64*1024*1024)throw new Error('Context compaction checkpoint is too large to store.')
      if(!db.prepare("UPDATE turns SET compaction_json=?,context_json=COALESCE(?,context_json) WHERE run_id=? AND owner_pid=? AND status='running'").run(serialized,estimate===undefined?null:JSON.stringify(estimate),runId,process.pid).changes)throw new Error('Chat checkpoint no longer exists.')
      this.appendReceipt(db,runId,marker)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async saveProviderHistory(id: string, profileId: string, messages: ModelMessage[]) {
    const serialized=JSON.stringify({profileId,messages})
    const db=await this.db()
    const row=db.prepare("SELECT compaction_json FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
    if(!row)throw new Error('Chat checkpoint no longer exists.')
    // Keep the saved boundary valid as genuine steps accumulate in this turn.
    // Do not truncate the original trace merely because it was compacted.
    if(row.compaction_json)parseCompaction(String(row.compaction_json),{profileId,messages})
    const result=db.prepare("UPDATE turns SET provider_json=? WHERE run_id=? AND owner_pid=? AND status='running'").run(serialized,id,process.pid)
    if(!result.changes)throw new Error('Chat checkpoint no longer exists.')
  }
  async update(id: string, patch: ChatThreadPatch) {
    const db = await this.db()
    // Archiving parks a stable preview; it is not a workspace operation. The
    // conditional update is atomic with any competing redo reservation.
    if ('title' in patch) db.prepare('UPDATE threads SET title=? WHERE id=?').run(patch.title,id)
    else if ('archived' in patch) {
      if (!db.prepare("UPDATE threads SET archived=?,pinned=CASE WHEN ? THEN 0 ELSE pinned END WHERE id=? AND NOT EXISTS(SELECT 1 FROM code_reverts WHERE thread_id=threads.id AND (state<>'preview' OR inflight IS NOT NULL OR owner_pid<>?))").run(+patch.archived,+patch.archived,id,process.pid).changes)
        throw new Error('Resolve the pending workspace revert first.')
    }
    else db.prepare('UPDATE threads SET pinned=? WHERE id=? AND archived=0').run(+patch.pinned,id)
    const row = db.prepare('SELECT * FROM threads WHERE id=?').get(id) as ThreadRow | undefined
    if (!row) throw new Error('Thread not found.')
    return metadata(row)
  }
  async branch(threadId: string, turnId: string): Promise<ChatThreadMetadata> {
    const db = await this.db()
    const targetSnapshot=db.prepare("SELECT seq FROM turns WHERE thread_id=? AND run_id=? AND status='completed' AND length(trim(assistant_text))>0").get(threadId,turnId)
    if(!targetSnapshot)throw new Error('Only a completed response can be branched.')
    const id=randomUUID()
    const available=await this.attachments.list(threadId)
    const scanPrefix=()=>{
      const hash=createHash('sha256'),aliases=new Set<string>(),ids=new Set<string>()
      const rows=db.prepare('SELECT run_id,status,user_text,draft_json,assistant_text,provider_json,preflight_json,compaction_json FROM turns WHERE thread_id=? AND seq<=? ORDER BY seq').iterate(threadId,targetSnapshot.seq)
      for(const row of rows){
        hash.update(JSON.stringify(row))
        if(typeof row.compaction_json==='string')parseCompaction(row.compaction_json,providerTrace(typeof row.provider_json==='string'?row.provider_json:null))
        for(const item of available)if([row.user_text,row.draft_json,row.assistant_text,row.provider_json].some(value=>typeof value==='string'&&value.includes(item.path)))aliases.add(item.path)
        if(typeof row.draft_json==='string'){
          try{
            const draft=validateChatDraft(JSON.parse(row.draft_json))
            for(const item of draft?.mentions??[])if(item.path.startsWith('@attachments/'))aliases.add(item.path)
          }catch{/* Invalid optional presentation metadata is not an attachment grant. */}
        }
        if(typeof row.provider_json==='string'){
          const trace=JSON.parse(row.provider_json) as {messages?:unknown}
          if(Array.isArray(trace.messages))for(const message of trace.messages){
            if(!Array.isArray(message?.content))continue
            for(const part of message.content){
              if(part?.type!=='tool-result')continue
              const images=part.providerOptions?.tidecode?.readImages
              if(Array.isArray(images))for(const image of images)if(typeof image?.id==='string')ids.add(image.id)
            }
          }
        }
      }
      return {digest:hash.digest('hex'),aliases,ids}
    }
    const {digest,aliases,ids}=scanPrefix()
    try{
      await this.attachments.copyReferenced(threadId,id,aliases)
      await this.attachments.copyReadImages(threadId,id,ids)
    }catch(error){await this.attachments.remove(id).catch(()=>undefined);throw error}
    db.exec('BEGIN IMMEDIATE')
    try {
      if(digest!==scanPrefix().digest)throw new Error('The selected conversation changed. Retry the branch.')
      const source = db.prepare('SELECT * FROM threads WHERE id=?').get(threadId) as ThreadRow | undefined
      const target = db.prepare("SELECT seq FROM turns WHERE thread_id=? AND run_id=? AND status='completed' AND length(trim(assistant_text))>0").get(threadId,turnId)
      if (!source || !target) throw new Error('Only a completed response can be branched.')
      const prefix = db.prepare('SELECT run_id,status FROM turns WHERE thread_id=? AND seq<=? ORDER BY seq').all(threadId,target.seq) as Pick<TurnRow,'run_id'|'status'>[]
      if (prefix.some(turn => turn.status === 'running')) throw new Error('Cannot branch an incomplete response.')
      const now = Date.now(), title = 'Branch · ' + source.title.slice(0,491)
      const example = codeModeExample
      db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at,example_json) VALUES(?,?,?,?,?,?)').run(id,title,source.project_id,source.profile_id,now,JSON.stringify(example))
      const copy = db.prepare(`INSERT INTO turns(run_id,thread_id,user_text,assistant_text,reasoning,model,status,owner_pid,started_at,thinking_at,text_at,finished_at,error,input_tokens,output_tokens,draft_json,draft_relative_text,replacement,provider_json,tool_receipts_json,context_json,reasoning_segments_json,text_segments_json,approval_option,preflight_json,compaction_json)
        SELECT ?,?,user_text,assistant_text,reasoning,model,status,owner_pid,started_at,thinking_at,text_at,finished_at,error,input_tokens,output_tokens,draft_json,draft_relative_text,0,provider_json,tool_receipts_json,context_json,reasoning_segments_json,text_segments_json,approval_option,preflight_json,compaction_json FROM turns WHERE run_id=? AND thread_id=?`)
      const copyArtifacts=db.prepare("INSERT INTO code_mutations(run_id,id,state,root,before_hash,after_hash,preview_json,owned) SELECT ?,id,state,root,before_hash,after_hash,preview_json,0 FROM code_mutations WHERE run_id=? AND state='applied'")
      for (const turn of prefix) { const runId=randomUUID();copy.run(runId,id,turn.run_id,threadId);copyArtifacts.run(runId,turn.run_id) }
      db.exec('COMMIT')
      return {id,title,projectId:source.project_id,providerProfileId:source.profile_id,updatedAt:now,pinned:false,archived:false,codeModeExample:example}
    } catch (error) { db.exec('ROLLBACK'); await this.attachments.remove(id).catch(()=>undefined); throw error }
  }
  async deleteArchived(id: string) {
    const db = await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      // The journal deliberately has no cascade: retire only the deleted
      // thread's settled preview, together with its history and cleanup job.
      if(db.prepare("SELECT 1 FROM code_reverts WHERE thread_id=? AND (state<>'preview' OR inflight IS NOT NULL OR owner_pid<>?)").get(id,process.pid))
        throw new Error('Resolve the pending workspace revert first.')
      const result = db.prepare("DELETE FROM threads WHERE id=? AND archived=1 AND NOT EXISTS(SELECT 1 FROM turns WHERE thread_id=? AND status='running')").run(id,id)
      if (!result.changes) throw new Error('Only inactive archived threads may be deleted.')
      db.prepare('DELETE FROM code_reverts WHERE thread_id=?').run(id)
      db.prepare('INSERT INTO attachment_deletions(thread_id) VALUES(?)').run(id)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    await this.attachments.remove(id)
    db.prepare('DELETE FROM attachment_deletions WHERE thread_id=?').run(id)
  }
  async checkpoint(id: string, text: string, reasoning: string, textAt: number | null, thinkingAt: number | null, terminal?: Extract<AiRunEvent,{ type: 'completed' | 'cancelled' | 'error' }>, abandonEmpty: boolean | 'before-output' = false, contextEstimate?: AiContextEstimate, reasoningSegments?: import('../../src/shared/reasoningTimeline').ReasoningSegment[], textSegments?: import('../../src/shared/reasoningTimeline').AssistantTextSegment[]): Promise<{removed: boolean; threadRemoved: boolean}> {
    const db = await this.db(); const now = Date.now()
    if (contextEstimate) db.prepare("UPDATE turns SET context_json=? WHERE run_id=? AND owner_pid=? AND status='running'").run(JSON.stringify(contextEstimate),id,process.pid)
    // Stop withdraws only a turn without output or tool activity; explicit early
    // Revert may also withdraw reasoning-only turns. Never withdraw replacements.
    if (abandonEmpty && terminal?.type === 'cancelled' && !text.length && (abandonEmpty !== 'before-output' || !reasoning.length)) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const withdrawn = db.prepare("DELETE FROM turns WHERE run_id=? AND owner_pid=? AND status='running' AND replacement=0 AND assistant_text='' AND (?=0 OR (reasoning='' AND COALESCE(tool_receipts_json,'[]')='[]')) AND NOT EXISTS(SELECT 1 FROM chat_followups q WHERE q.thread_id=turns.thread_id) AND NOT EXISTS(SELECT 1 FROM code_mutations m WHERE m.run_id=turns.run_id AND m.state IN ('started','applied','uncertain')) AND seq=(SELECT MAX(t.seq) FROM turns t WHERE t.thread_id=turns.thread_id) RETURNING thread_id,draft_json").get(id,process.pid,+(abandonEmpty === 'before-output'))
        if (withdrawn) {
          const previous = db.prepare('SELECT started_at FROM turns WHERE thread_id=? ORDER BY seq DESC LIMIT 1').get(withdrawn.thread_id)
          if (!previous) db.prepare('DELETE FROM threads WHERE id=?').run(withdrawn.thread_id)
          else db.prepare('UPDATE threads SET updated_at=? WHERE id=?').run(previous.started_at,withdrawn.thread_id)
          const threadId=String(withdrawn.thread_id)
          const draft=withdrawn.draft_json?validateChatDraft(JSON.parse(String(withdrawn.draft_json))):undefined
          const retained=this.attachmentReferences(db,threadId,false)
          const recovered=this.attachmentAliases(draft).filter(alias=>!retained.has(alias))
          db.exec('COMMIT')
          this.attachments.recover(threadId,recovered)
          return {removed:true,threadRemoved:!previous}
        }
        // Persist cancelled state within the same transaction after a refused withdrawal.
        // Preserve an already persisted partial answer even if a stale empty checkpoint arrives.
        const saved = db.prepare("SELECT assistant_text,reasoning,text_at,thinking_at FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
        if (saved && ((typeof saved.assistant_text === 'string' && saved.assistant_text.length) || (abandonEmpty === 'before-output' && typeof saved.reasoning === 'string' && saved.reasoning.length))) {
          text = String(saved.assistant_text); reasoning = String(saved.reasoning); reasoningSegments=undefined; textSegments=undefined; textAt = saved.text_at === null ? null : Number(saved.text_at); thinkingAt = saved.thinking_at === null ? null : Number(saved.thinking_at)
        }
        this.saveCheckpoint(db,id,text,reasoning,textAt,thinkingAt,now,terminal,reasoningSegments,textSegments)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    } else this.saveCheckpoint(db,id,text,reasoning,textAt,thinkingAt,now,terminal,reasoningSegments,textSegments)
    return {removed:false,threadRemoved:false}
  }
  private saveCheckpoint(db: DatabaseSync, id: string, text: string, reasoning: string, textAt: number | null, thinkingAt: number | null, now: number, terminal?: Extract<AiRunEvent,{type:'completed'|'cancelled'|'error'}>, reasoningSegments?: import('../../src/shared/reasoningTimeline').ReasoningSegment[], textSegments?: import('../../src/shared/reasoningTimeline').AssistantTextSegment[]) {
    const result = db.prepare("UPDATE turns SET assistant_text=?,reasoning=?,text_at=?,thinking_at=?,status=?,finished_at=?,error=?,input_tokens=?,output_tokens=?,reasoning_segments_json=COALESCE(?,reasoning_segments_json),text_segments_json=COALESCE(?,text_segments_json) WHERE run_id=? AND owner_pid=? AND status='running'").run(text,reasoning,textAt,thinkingAt,terminal?.type ?? 'running',terminal ? now : null,terminal?.type === 'error' ? terminal.message : null,terminal?.type === 'completed' ? terminal.usage?.inputTokens ?? null : null,terminal?.type === 'completed' ? terminal.usage?.outputTokens ?? null : null,reasoningSegments?JSON.stringify(reasoningSegments):null,textSegments?JSON.stringify(textSegments):null,id,process.pid)
    if (!result.changes) throw new Error('Chat checkpoint no longer exists.')
  }
  async close() { this.closing = true; if (this.database) { const db = await this.database; db.close() } }
}
