import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { inspectProjectTarget, parseProjectReference, readProjectBytes } from '../projects/projectFilesystem.ts'
import { profileDirectory, isMissing } from '../projects/profileStorage.ts'
import type { ModelMessage } from 'ai'
import type { AiRunEvent, AiTextMessage, AiContextEstimate, WorkspaceToolReceipt, MutationPreview, WorkspaceDiff } from '../../src/shared/ai'
import type { ChatStartRequest, ChatThreadMetadata, ChatThreadPatch, StoredChatMessage } from '../../src/shared/chatHistory'
import { validateChatDraft } from './chatDraft.ts'
import type { Snapshot, RollbackOperation, RollbackSession } from '../ai/codeMode/rollback.ts'
function overlaps(a:string,b:string){if(process.platform==='win32'){a=a.toLowerCase();b=b.toLowerCase()}return a===b||a.startsWith(b+'/')||b.startsWith(a+'/')}

type ThreadRow = { id: string; title: string; project_id: string; updated_at: number; profile_id: string; pinned: number; archived: number }
type TurnRow = { reasoning_segments_json?: string | null; run_id: string; user_text: string; assistant_text: string; reasoning: string; model: string; status: 'running' | 'completed' | 'cancelled' | 'error'; started_at: number; thinking_at: number | null; text_at: number | null; finished_at: number | null; error: string | null; input_tokens: number | null; output_tokens: number | null; owner_pid: number; draft_json: string | null; draft_relative_text: string | null; replacement: number; tool_receipts_json: string | null; context_json: string | null }
const metadata = (row: ThreadRow): ChatThreadMetadata => ({ id: row.id, title: row.title, projectId: row.project_id, updatedAt: row.updated_at, providerProfileId: row.profile_id, pinned: !!row.pinned, archived: !!row.archived })
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' } }
export class ChatStore {
  private database?: Promise<DatabaseSync>
  private closing = false
  private readonly home: string
  private readonly rootForProject?: (id:string)=>Promise<string>
  constructor(home:string,rootForProject?:(id:string)=>Promise<string>){this.home=home;this.rootForProject=rootForProject}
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
      if (version > 6) throw new Error('Chat database belongs to a newer TideCode version.')
      db.exec(`
        CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY,title TEXT NOT NULL,project_id TEXT NOT NULL,profile_id TEXT NOT NULL,updated_at INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS threads_project_history ON threads(project_id,archived,pinned,updated_at DESC);
        CREATE TABLE IF NOT EXISTS turns(seq INTEGER PRIMARY KEY,run_id TEXT UNIQUE NOT NULL,thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,user_text TEXT NOT NULL,assistant_text TEXT NOT NULL DEFAULT '',reasoning TEXT NOT NULL DEFAULT '',model TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('running','completed','cancelled','error')),owner_pid INTEGER NOT NULL,started_at INTEGER NOT NULL,thinking_at INTEGER,text_at INTEGER,finished_at INTEGER,error TEXT,input_tokens INTEGER,output_tokens INTEGER);
        CREATE INDEX IF NOT EXISTS turns_thread_order ON turns(thread_id,seq);
        CREATE UNIQUE INDEX IF NOT EXISTS turns_one_running ON turns(thread_id) WHERE status='running';
      `)
      if (version < 2) db.exec(`ALTER TABLE turns ADD COLUMN draft_json TEXT;
        ALTER TABLE turns ADD COLUMN replacement INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version=2;`)
      // Keep exact relative presentation validation independent of the absolute
      // provider text; saved references never depend on today's project root.
      if (!db.prepare('PRAGMA table_info(turns)').all().some(column => column.name === 'draft_relative_text')) db.exec('ALTER TABLE turns ADD COLUMN draft_relative_text TEXT')
      if (!db.prepare('PRAGMA table_info(turns)').all().some(column => column.name === 'provider_json')) db.exec('ALTER TABLE turns ADD COLUMN provider_json TEXT')
      for (const column of ['tool_receipts_json', 'context_json', 'reasoning_segments_json']) {
        if (!db.prepare('PRAGMA table_info(turns)').all().some(info => info.name === column)) db.exec('ALTER TABLE turns ADD COLUMN ' + column + ' TEXT')
      }
      db.exec("CREATE TABLE IF NOT EXISTS code_mutations(run_id TEXT NOT NULL REFERENCES turns(run_id) ON DELETE CASCADE,id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('started','applied','unchanged','uncertain')),root TEXT NOT NULL,before_hash TEXT,after_hash TEXT,preview_json TEXT NOT NULL,PRIMARY KEY(run_id,id)); PRAGMA user_version=4;")
      for (const column of ['before_snapshot','after_snapshot']) {
        if (!db.prepare('PRAGMA table_info(code_mutations)').all().some(info=>info.name===column)) db.exec('ALTER TABLE code_mutations ADD COLUMN '+column+' TEXT')
      }
      if (!db.prepare('PRAGMA table_info(code_mutations)').all().some(info=>info.name==='owned')) db.exec('ALTER TABLE code_mutations ADD COLUMN owned INTEGER NOT NULL DEFAULT 1')
      db.exec(`CREATE TABLE IF NOT EXISTS code_reverts(
        id TEXT PRIMARY KEY,thread_id TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL UNIQUE,target_id TEXT NOT NULL,tail_id TEXT NOT NULL,
        root TEXT,changes_json TEXT NOT NULL,state TEXT NOT NULL,inflight TEXT,owner_pid INTEGER NOT NULL DEFAULT 0
      ); PRAGMA user_version=6;`)
      if(!db.prepare('PRAGMA table_info(code_reverts)').all().some(info=>info.name==='owner_pid'))db.exec('ALTER TABLE code_reverts ADD COLUMN owner_pid INTEGER NOT NULL DEFAULT 0')

      db.exec('COMMIT')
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
  async list() { const db = await this.db(); return (db.prepare('SELECT * FROM threads ORDER BY updated_at DESC').all() as ThreadRow[]).map(metadata) }
  async read(id: string): Promise<StoredChatMessage[]> {
    const db = await this.db()
    if (!db.prepare('SELECT id FROM threads WHERE id=?').get(id)) throw new Error('Thread not found.')
    const rows = db.prepare('SELECT * FROM turns WHERE thread_id=? ORDER BY seq').all(id) as TurnRow[]
    return rows.flatMap(row => {
      let draft: StoredChatMessage['draft']
      try { if (row.draft_json !== null) draft = validateChatDraft(JSON.parse(row.draft_json), row.draft_relative_text ?? row.user_text) }
      catch { /* A damaged optional presentation record never hides the saved canonical message. */ }
      return [{ role: 'user', text: row.user_text, turnId: row.run_id, ...(draft ? {draft} : {}) }, { role: 'assistant', text: row.assistant_text, live: { id: row.run_id, model: row.model, status: row.status === 'running' && !alive(row.owner_pid) ? 'cancelled' : row.status, startedAt: row.started_at, reasoning: row.reasoning, ...(row.reasoning_segments_json ? {reasoningSegments:JSON.parse(row.reasoning_segments_json)} : {}), reasoningStartedAt: row.thinking_at ?? undefined, firstTextAt: row.text_at ?? undefined, finishedAt: row.finished_at ?? undefined, error: row.error ?? undefined, ...(row.tool_receipts_json ? {toolReceipts: JSON.parse(row.tool_receipts_json) as WorkspaceToolReceipt[]} : {}), ...(row.context_json ? {contextEstimate: JSON.parse(row.context_json) as AiContextEstimate} : {}), usage: row.input_tokens !== null && row.output_tokens !== null ? { inputTokens: row.input_tokens, outputTokens: row.output_tokens } : undefined } }]
    })
  }
  async begin(request: ChatStartRequest, signal?: AbortSignal, absoluteText?: string, providerHistory?: ModelMessage[]): Promise<AiTextMessage[]> {
    const draft = validateChatDraft(request.draft, request.text)
    const text = absoluteText ?? request.text
    if (typeof text !== 'string' || !text.trim() || text.length > 2_000_000) throw new Error('Invalid provider message text.')
    const replace = request.replace
    if (replace !== undefined && (!replace || typeof replace !== 'object' || typeof replace.turnId !== 'string' || !replace.turnId || replace.turnId.length > 200 || typeof replace.expectedTailId !== 'string' || !replace.expectedTailId || replace.expectedTailId.length > 200 || (replace.revertId !== undefined && (typeof replace.revertId !== 'string' || !replace.revertId || replace.revertId.length > 200)))) throw new Error('Invalid chat edit.')
    const db = await this.db(); const now = Date.now()
    signal?.throwIfAborted()
    db.exec('BEGIN IMMEDIATE')
    try {
      const existing = db.prepare('SELECT * FROM threads WHERE id=?').get(request.threadId) as ThreadRow | undefined
      const interrupted = db.prepare("SELECT run_id,owner_pid FROM turns WHERE thread_id=? AND status='running'").get(request.threadId) as {run_id:string;owner_pid:number} | undefined
      if (interrupted && !alive(interrupted.owner_pid)) db.prepare("UPDATE turns SET status='cancelled',finished_at=? WHERE run_id=? AND status='running'").run(now,interrupted.run_id)
      const pendingRevert=db.prepare('SELECT id,thread_id,target_id,tail_id,state,owner_pid FROM code_reverts WHERE project_id=?').get(request.projectId)
      if(replace?.revertId && pendingRevert?.id!==replace.revertId)throw new Error('The revert preview is no longer active.')
      if(pendingRevert && (!replace || pendingRevert.thread_id!==request.threadId || pendingRevert.target_id!==replace.turnId ||
          pendingRevert.tail_id!==replace.expectedTailId || pendingRevert.state!=='preview' || pendingRevert.owner_pid!==process.pid)) throw new Error('Resolve the pending workspace revert before sending another message.')
      if (existing && (existing.archived || existing.project_id !== request.projectId)) throw new Error('Thread is archived or belongs to another account or project.')
      if (request.switchFromProfileId !== undefined && (!existing || existing.profile_id !== request.switchFromProfileId || existing.profile_id === request.profileId)) throw new Error('Conversation provider changed. Review the provider switch again.')
      if (existing && existing.profile_id !== request.profileId && request.switchFromProfileId !== existing.profile_id) throw new Error('Confirm switching this conversation to another provider.')
      if (replace) {
        if (!existing || db.prepare("SELECT run_id FROM turns WHERE thread_id=? AND status='running'").get(request.threadId)) throw new Error('Only an inactive saved thread may be edited.')
        if (db.prepare('SELECT run_id FROM turns WHERE run_id=?').get(request.id)) throw new Error('Invalid replacement run identity.')
        const tail = db.prepare('SELECT run_id FROM turns WHERE thread_id=? ORDER BY seq DESC LIMIT 1').get(request.threadId)
        const target = db.prepare('SELECT seq FROM turns WHERE thread_id=? AND run_id=?').get(request.threadId,replace.turnId)
        if (tail?.run_id !== replace.expectedTailId || !target) throw new Error('Conversation changed. Review it again before editing.')
        if (!pendingRevert && db.prepare("SELECT 1 FROM code_mutations m JOIN turns t ON t.run_id=m.run_id WHERE t.thread_id=? AND t.seq>=? AND m.state IN ('started','applied','uncertain')").get(request.threadId,target.seq))
          throw new Error('Preview the workspace rollback before replacing a turn with tool changes.')
        db.prepare('DELETE FROM turns WHERE thread_id=? AND seq>=?').run(request.threadId,target.seq)
        if(pendingRevert) db.prepare('DELETE FROM code_reverts WHERE id=?').run(pendingRevert.id)
      }
      if (!existing) db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at) VALUES(?,?,?,?,?)').run(request.threadId, request.title, request.projectId, request.profileId, now)
      else db.prepare('UPDATE threads SET updated_at=?,profile_id=? WHERE id=?').run(now,request.profileId,request.threadId)
      db.prepare("INSERT INTO turns(run_id,thread_id,user_text,model,status,owner_pid,started_at,draft_json,draft_relative_text,replacement) VALUES(?,?,?,?,'running',?,?,?,?,?)").run(request.id,request.threadId,text,request.model,process.pid,now,draft ? JSON.stringify(draft) : null,draft && absoluteText !== undefined ? request.text : null,+!!replace)
      const rows = db.prepare('SELECT user_text,assistant_text,status,provider_json,tool_receipts_json FROM turns WHERE thread_id=? ORDER BY seq').all(request.threadId) as (Pick<TurnRow,'user_text' | 'assistant_text' | 'status'> & { provider_json: string | null;tool_receipts_json:string|null })[]
      const history: AiTextMessage[] = []
      for (const row of rows) { if (row.user_text.trim()) history.push({role:'user',content:row.user_text}); if (row.status === 'completed' && row.assistant_text.trim()) history.push({role:'assistant',content:row.assistant_text}) }
      if (providerHistory) {
        for (const row of rows) {
          if (row.user_text.trim()) providerHistory.push({role:'user',content:row.user_text})
          if (row.provider_json) {
            // Provider history is host-generated, never renderer-supplied.
            const trace = JSON.parse(row.provider_json) as { profileId: string; messages: ModelMessage[] }
            const saved = trace.messages
            if (!Array.isArray(saved) || saved.some(message => message.role !== 'assistant' && message.role !== 'tool')) throw new Error('Invalid saved Code Mode history.')
            // On provider switches preserve generic tool history but omit provider-specific reasoning payloads.
            if (trace.profileId !== request.profileId) {
              for (const message of saved) {
                if (message.role === 'assistant' && Array.isArray(message.content)) {
                  const content = message.content.flatMap<import('ai').TextPart | import('ai').ToolCallPart>(part => {
                    if (part.type === 'text') return [{ type: 'text', text: part.text }]
                    if (part.type === 'tool-call') return [{ type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input }]
                    return []
                  })
                  if (content.length) providerHistory.push({ role: 'assistant', content })
                } else if (message.role === 'tool') {
                  const content = message.content.flatMap<import('ai').ToolResultPart>(part =>
                    part.type === 'tool-result' ? [{ type: 'tool-result', toolCallId: part.toolCallId, toolName: part.toolName, output: part.output }] : [])
                  if (content.length) providerHistory.push({ role: 'tool', content })
                } else providerHistory.push(message)
              }
            } else providerHistory.push(...saved)
          } else if (row.status === 'completed' && row.assistant_text.trim()) providerHistory.push({role:'assistant',content:row.assistant_text})
          if(row.status!=='completed'&&row.tool_receipts_json){
            const operations=(JSON.parse(row.tool_receipts_json) as WorkspaceToolReceipt[]).filter(receipt=>receipt.kind==='mutation')
            if(operations.length)providerHistory.push({role:'assistant',content:'Recorded workspace operations before the interrupted response (do not replay): '+operations.map(operation=>operation.label).join('; ')})
          }
        }
        if (providerHistory.length > 500 || JSON.stringify(providerHistory).length > 2_000_000) throw new Error('Conversation is too large for the current request limit.')
      }
      if (history.length > 500 || history.reduce((total,message) => total + message.content.length,0) > 2_000_000) throw new Error('Conversation is too large for the current request limit.')
      db.exec('COMMIT')
      return history
    } catch (error) { db.exec('ROLLBACK'); throw error }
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
      if(db.prepare("SELECT 1 FROM code_reverts r JOIN threads h ON h.project_id=r.project_id JOIN turns t ON t.thread_id=h.id WHERE t.run_id=?").get(id))throw new Error('Resolve the pending workspace revert before modifying files.')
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
        const root=await this.rootForProject?.(String(row.project_id))
        if(root&&path.relative(root,String(row.root))===''){
          const target=await inspectProjectTarget(root,parseProjectReference(preview.path))
          if(target.info.isFile()&&preview.kind!=='delete'){
            const bytes=(await readProjectBytes(root,preview.path)).bytes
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
    if(db.prepare('SELECT 1 FROM code_reverts WHERE project_id=?').get(thread.project_id))throw new Error('Resolve the pending workspace revert first.')
    const rows=db.prepare("SELECT m.rowid AS operation_order,m.* FROM code_mutations m JOIN turns u ON u.run_id=m.run_id WHERE u.thread_id=? AND u.seq>=? AND m.state IN ('started','applied','uncertain') ORDER BY m.rowid").all(threadId,target.seq)
    const operations:RollbackOperation[]=rows.map(row=>{
      const preview=JSON.parse(String(row.preview_json)) as MutationPreview
      if(row.state!=='applied'||!row.before_snapshot||!row.after_snapshot||!row.owned)
        throw new Error('Cannot safely revert '+preview.path+': this historical, inherited, or interrupted operation has no verified complete backup.')
      return {path:preview.path,before:JSON.parse(String(row.before_snapshot)) as Snapshot,after:JSON.parse(String(row.after_snapshot)) as Snapshot}
    })
    if(rows.length){
      // A later operation owned by a different chat must never be undone by
      // this thread, even when it happened to publish the same bytes.
      const later=db.prepare("SELECT m.preview_json FROM code_mutations m JOIN turns t ON t.run_id=m.run_id JOIN threads h ON h.id=t.thread_id WHERE h.project_id=? AND h.id<>? AND m.owned=1 AND m.rowid>? AND m.state IN ('started','applied','uncertain')").all(thread.project_id,threadId,rows[0].operation_order)
      for(const row of later){
        const preview=JSON.parse(String(row.preview_json)) as MutationPreview
        if(operations.some(op=>overlaps(op.path,preview.path)))throw new Error('Another chat changed '+preview.path+' after this turn. Revert would overwrite those changes.')
      }
    }
    return {projectId:thread.project_id, roots:[...new Set(rows.map(row=>String(row.root)))], operations}
  }
  async createRollback(session:RollbackSession) {
    const db=await this.db()
    db.exec('BEGIN IMMEDIATE')
    try{
      const source=this.rollbackSourceFromDb(db,session.threadId,session.turnId,session.tailId)
      if(source.projectId!==session.projectId)throw new Error('Project changed.')
      if(db.prepare("SELECT 1 FROM code_mutations m JOIN turns t ON t.run_id=m.run_id JOIN threads h ON h.id=t.thread_id WHERE h.project_id=? AND m.state='started'").get(session.projectId))throw new Error('A project operation is still running. Reopen the revert.')
      db.prepare('INSERT INTO code_reverts(id,thread_id,project_id,target_id,tail_id,root,changes_json,state,inflight,owner_pid) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(session.id,session.threadId,session.projectId,session.turnId,session.tailId,session.root,JSON.stringify(session.changes),session.state,session.inflight,process.pid)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async hasProjectRevert(projectId:string){return !!(await this.db()).prepare('SELECT 1 FROM code_reverts WHERE project_id=?').get(projectId)}
  async reverts():Promise<RollbackSession[]>{
    const db=await this.db()
    return db.prepare('SELECT * FROM code_reverts').all().map(row=>({
      id:String(row.id),threadId:String(row.thread_id),turnId:String(row.target_id),tailId:String(row.tail_id),projectId:String(row.project_id),
      root:row.root===null?null:String(row.root),changes:JSON.parse(String(row.changes_json)),state:row.state as RollbackSession['state'],
      inflight:row.inflight===null?null:String(row.inflight),ownerPid:Number(row.owner_pid)
    }))
  }
  async markRollback(id:string,state:RollbackSession['state'],inflight:string|null){
    const db=await this.db()
    if(!db.prepare('UPDATE code_reverts SET state=?,inflight=? WHERE id=?').run(state,inflight,id).changes)throw new Error('Rollback session was lost.')
  }
  async clearRollback(id:string){
    const db=await this.db();db.prepare('DELETE FROM code_reverts WHERE id=?').run(id)
  }
  async saveProviderHistory(id: string, profileId: string, messages: ModelMessage[]) {
    const serialized = JSON.stringify({profileId,messages})
    if (serialized.length > 2_000_000) throw new Error('Code Mode history is too large to save.')
    const db = await this.db()
    const result = db.prepare("UPDATE turns SET provider_json=? WHERE run_id=? AND owner_pid=? AND status='running'").run(serialized,id,process.pid)
    if (!result.changes) throw new Error('Chat checkpoint no longer exists.')
  }
  async update(id: string, patch: ChatThreadPatch) {
    const db = await this.db()
    if ('archived' in patch && db.prepare('SELECT 1 FROM code_reverts WHERE thread_id=?').get(id)) throw new Error('Resolve the pending workspace revert first.')
    if ('title' in patch) db.prepare('UPDATE threads SET title=? WHERE id=?').run(patch.title,id)
    else if ('archived' in patch) db.prepare('UPDATE threads SET archived=?,pinned=CASE WHEN ? THEN 0 ELSE pinned END WHERE id=?').run(+patch.archived,+patch.archived,id)
    else db.prepare('UPDATE threads SET pinned=? WHERE id=? AND archived=0').run(+patch.pinned,id)
    const row = db.prepare('SELECT * FROM threads WHERE id=?').get(id) as ThreadRow | undefined
    if (!row) throw new Error('Thread not found.')
    return metadata(row)
  }
  async branch(threadId: string, turnId: string): Promise<ChatThreadMetadata> {
    const db = await this.db()
    db.exec('BEGIN IMMEDIATE')
    try {
      const source = db.prepare('SELECT * FROM threads WHERE id=?').get(threadId) as ThreadRow | undefined
      const target = db.prepare("SELECT seq FROM turns WHERE thread_id=? AND run_id=? AND status='completed' AND length(trim(assistant_text))>0").get(threadId,turnId)
      if (!source || !target) throw new Error('Only a completed response can be branched.')
      const prefix = db.prepare('SELECT run_id,status FROM turns WHERE thread_id=? AND seq<=? ORDER BY seq').all(threadId,target.seq) as Pick<TurnRow,'run_id'|'status'>[]
      if (prefix.some(turn => turn.status === 'running')) throw new Error('Cannot branch an incomplete response.')
      const id = randomUUID(), now = Date.now(), title = 'Branch · ' + source.title.slice(0,491)
      db.prepare('INSERT INTO threads(id,title,project_id,profile_id,updated_at) VALUES(?,?,?,?,?)').run(id,title,source.project_id,source.profile_id,now)
      const copy = db.prepare(`INSERT INTO turns(run_id,thread_id,user_text,assistant_text,reasoning,model,status,owner_pid,started_at,thinking_at,text_at,finished_at,error,input_tokens,output_tokens,draft_json,draft_relative_text,replacement,provider_json,tool_receipts_json,context_json,reasoning_segments_json)
        SELECT ?,?,user_text,assistant_text,reasoning,model,status,owner_pid,started_at,thinking_at,text_at,finished_at,error,input_tokens,output_tokens,draft_json,draft_relative_text,0,provider_json,tool_receipts_json,context_json,reasoning_segments_json FROM turns WHERE run_id=? AND thread_id=?`)
      const copyArtifacts=db.prepare("INSERT INTO code_mutations(run_id,id,state,root,before_hash,after_hash,preview_json,owned) SELECT ?,id,state,root,before_hash,after_hash,preview_json,0 FROM code_mutations WHERE run_id=? AND state='applied'")
      for (const turn of prefix) { const runId=randomUUID();copy.run(runId,id,turn.run_id,threadId);copyArtifacts.run(runId,turn.run_id) }
      db.exec('COMMIT')
      return {id,title,projectId:source.project_id,providerProfileId:source.profile_id,updatedAt:now,pinned:false,archived:false}
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  async deleteArchived(id: string) {
    const db = await this.db()
    const result = db.prepare("DELETE FROM threads WHERE id=? AND archived=1 AND NOT EXISTS(SELECT 1 FROM turns WHERE thread_id=? AND status='running')").run(id,id)
    if (!result.changes) throw new Error('Only inactive archived threads may be deleted.')
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }
  async checkpoint(id: string, text: string, reasoning: string, textAt: number | null, thinkingAt: number | null, terminal?: Extract<AiRunEvent,{ type: 'completed' | 'cancelled' | 'error' }>, abandonEmpty = false, contextEstimate?: AiContextEstimate, reasoningSegments?: import('../../src/shared/reasoningTimeline').ReasoningSegment[]): Promise<{removed: boolean; threadRemoved: boolean}> {
    const db = await this.db(); const now = Date.now()
    if (contextEstimate) db.prepare("UPDATE turns SET context_json=? WHERE run_id=? AND owner_pid=? AND status='running'").run(JSON.stringify(contextEstimate),id,process.pid)
    // Only explicit Stop/Revert may withdraw an unanswered new turn, never an
    // edited replacement or a turn belonging to a different process.
    if (abandonEmpty && terminal?.type === 'cancelled' && !text.length) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const withdrawn = db.prepare("DELETE FROM turns WHERE run_id=? AND owner_pid=? AND status='running' AND replacement=0 AND assistant_text='' AND NOT EXISTS(SELECT 1 FROM code_mutations m WHERE m.run_id=turns.run_id AND m.state IN ('started','applied','uncertain')) AND seq=(SELECT MAX(t.seq) FROM turns t WHERE t.thread_id=turns.thread_id) RETURNING thread_id").get(id,process.pid)
        if (withdrawn) {
          const previous = db.prepare('SELECT started_at FROM turns WHERE thread_id=? ORDER BY seq DESC LIMIT 1').get(withdrawn.thread_id)
          if (!previous) db.prepare('DELETE FROM threads WHERE id=?').run(withdrawn.thread_id)
          else db.prepare('UPDATE threads SET updated_at=? WHERE id=?').run(previous.started_at,withdrawn.thread_id)
          db.exec('COMMIT')
          return {removed:true,threadRemoved:!previous}
        }
        // Persist cancelled state within the same transaction after a refused withdrawal.
        // Preserve an already persisted partial answer even if a stale empty checkpoint arrives.
        const saved = db.prepare("SELECT assistant_text,reasoning,text_at,thinking_at FROM turns WHERE run_id=? AND owner_pid=? AND status='running'").get(id,process.pid)
        if (typeof saved?.assistant_text === 'string' && saved.assistant_text.length) {
          text = saved.assistant_text; reasoning = String(saved.reasoning); reasoningSegments=undefined; textAt = saved.text_at === null ? null : Number(saved.text_at); thinkingAt = saved.thinking_at === null ? null : Number(saved.thinking_at)
        }
        this.saveCheckpoint(db,id,text,reasoning,textAt,thinkingAt,now,terminal,reasoningSegments)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    } else this.saveCheckpoint(db,id,text,reasoning,textAt,thinkingAt,now,terminal,reasoningSegments)
    return {removed:false,threadRemoved:false}
  }
  private saveCheckpoint(db: DatabaseSync, id: string, text: string, reasoning: string, textAt: number | null, thinkingAt: number | null, now: number, terminal?: Extract<AiRunEvent,{type:'completed'|'cancelled'|'error'}>, reasoningSegments?: import('../../src/shared/reasoningTimeline').ReasoningSegment[]) {
    const result = db.prepare("UPDATE turns SET assistant_text=?,reasoning=?,text_at=?,thinking_at=?,status=?,finished_at=?,error=?,input_tokens=?,output_tokens=?,reasoning_segments_json=COALESCE(?,reasoning_segments_json) WHERE run_id=? AND owner_pid=? AND status='running'").run(text,reasoning,textAt,thinkingAt,terminal?.type ?? 'running',terminal ? now : null,terminal?.type === 'error' ? terminal.message : null,terminal?.type === 'completed' ? terminal.usage?.inputTokens ?? null : null,terminal?.type === 'completed' ? terminal.usage?.outputTokens ?? null : null,reasoningSegments?JSON.stringify(reasoningSegments):null,id,process.pid)
    if (!result.changes) throw new Error('Chat checkpoint no longer exists.')
  }
  async close() { this.closing = true; if (this.database) { const db = await this.database; db.close() } }
}
