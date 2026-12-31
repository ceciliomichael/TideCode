import { StreamingMarkdown as Markdown } from '../../shared/StreamingMarkdown'
import compactMarkdown from '../../shared/CompactMarkdown.module.css'
import { useEffect, useState } from 'react'
import { useNotificationMessage } from '../../hooks/useNotificationMessage'
import { Button } from '../ui/components/button/Button'
import { Arrow } from '../ui/utilities/Arrow'
import type { TerminalLiveStatus, TerminalToolResult } from '../../shared/ai'
import { DiffViewer } from '../ui/components/diff-viewer/DiffViewer'
import type { PreviewFileDiff } from './FileDiffPreview'
import styles from './ChatActivity.module.css'
import type { DiscoveryReceiptEntry } from '../../shared/ai'
import { builtinExecUsage, discoverySummary, mcpExecUsage } from '../../shared/discoveryPresentation'

export type DeletedFile =
  | { kind: 'text'; path: string; before: string; removedLines: number }
  | { kind: 'binary'; path: string }

export function deletedFileDiff(file: Extract<DeletedFile, { kind: 'text' }>): PreviewFileDiff {
  return { filename: file.path, oldContent: file.before, newContent: '', status: 'deleted' }
}

export type ToolResult =
  | import('../../shared/contextCompaction').CompactionReceipt
  | { kind:'terminal'; process:TerminalToolResult; command?:string }
  | { kind:'mcp'; server:string; tool:string; status:string; output:string; format?:'markdown' }
  | { kind: 'discovery'; entries: DiscoveryReceiptEntry[] }
  | { kind:'skill-list'; skills:{name:string;description:string;path?:string;totalLines?:number}[] }
  | { kind:'skill-loaded'; name:string;path:string;instructions:string }
  | { kind: 'list'; path: string; entries: string[]; lineCounts?: Record<string,number>; limited?: boolean }
  | { kind: 'read'; path: string; startLine: number; endLine: number; text: string }
  | { kind: 'image'; path: string; mediaType: string; width?: number; height?: number; byteLength: number }
  | { kind: 'search'; summary: string; matches: { path: string; line?: number; text?: string }[] }
  | { kind: 'diff'; summary: string; file: PreviewFileDiff; addedLines: number; removedLines: number }
  | ({ kind: 'delete'; summary: string; path: string } &
    ({ folder: true; entries: DeletedFile[] } | { folder?: false; file: DeletedFile }))

export function CompactionTokenChange({ beforeTokens, afterTokens }: { beforeTokens: number; afterTokens: number }) {
  return <span className={styles.tokenChange}>
    {beforeTokens.toLocaleString()}<span className={styles.tokenChangeText}>{' → '}</span>
    <Arrow direction="right" size={14} />{afterTokens.toLocaleString()} tokens
  </span>
}

export function ChatToolResult({ result, rejected = false, completed = false, onOpenDeletedFile, threadId }: {
  result: ToolResult
  threadId?:string
  rejected?: boolean
  completed?: boolean
  onOpenDeletedFile?: (file: Extract<DeletedFile, { kind: 'text' }>) => void
}) {
  if (rejected && (result.kind === 'diff' || result.kind === 'delete')) {
    const path = result.kind === 'diff' ? result.file.filename : result.path
    const displayPath = result.kind === 'delete' && result.folder && !path.endsWith('/') ? path + '/' : path
    return <div className={styles.result} data-rejected-tool>
      <p>{result.summary}</p>
      <code>{displayPath}</code>
      <p>Not run.</p>
    </div>
  }
  if (result.kind === 'compaction') return <div className={styles.result} aria-label="Compaction summary">
    <p>Summary model: {result.model}</p>
    <p><CompactionTokenChange beforeTokens={result.beforeTokens} afterTokens={result.afterTokens} /></p>
    <Markdown content={result.summary} variant="compact" size="md" className={compactMarkdown.prose} lineNumbers={false} />
  </div>
  if (result.kind === 'mcp') return <div className={styles.result}>
    {result.format==='markdown'?<Markdown content={result.output.replace(/^## MCP result\r?\n(?:- status: "ok"\r?\n)?/,'')} variant="compact" size="md" className={compactMarkdown.prose} lineNumbers={false}/>:<pre>{result.output}</pre>}
  </div>
  if (result.kind === 'terminal') return <TerminalResult result={result} threadId={threadId} />
  if (result.kind === 'discovery') return <div className={styles.result}>
    {result.entries.length ? <ul className={styles.discoveryListing} aria-label="Tool discovery results">{result.entries.map(entry=>{
      let usage=entry.usage
      if(!usage&&entry.inputSchema&&entry.example) {
        try{usage=mcpExecUsage(entry.description??'',entry.inputSchema,entry.example.code)}
        catch{usage='Parameter details exceed the display limit. Describe the function again.'}
      }
      if(!usage&&entry.example&&entry.parameters&&entry.result)usage=builtinExecUsage(entry.description??'',entry.parameters,entry.result,entry.example.code)
      return <li key={entry.name}>
        {entry.signature&&entry.example?<><pre aria-label={entry.name + ' signature'}>{entry.signature}</pre><pre aria-label={entry.name + ' example'}>{entry.example.code}</pre></>:usage?<pre aria-label={entry.name + ' usage'}>{usage}</pre>:<>
          <code>{entry.name}</code>
          {entry.description && <p>{entry.example?entry.description:discoverySummary(entry.name,entry.description,entry.category)}</p>}
          {entry.parameters && <ul aria-label={entry.name + ' parameters'}>{Object.entries(entry.parameters).map(([name,type])=><li key={name}><code>{name}: {type}</code></li>)}</ul>}
          {entry.result && <p>Result: {entry.result}</p>}
          {entry.example && <pre aria-label={entry.name + ' example'}>{entry.example.code}</pre>}
        </>}
      </li>
    })}</ul> : <p>No matching tools</p>}
  </div>

  if (result.kind === 'list') return result.entries.length ? <ul className={styles.directoryListing} role="list" aria-label="Directory contents">
    {result.entries.map(entry => <li key={entry}>{entry}{result.lineCounts&&Object.hasOwn(result.lineCounts,entry)?' ('+result.lineCounts[entry]+' lines)':''}</li>)}
  </ul> : <div className={styles.result}><p>{result.limited ? 'No entries returned.' : 'Directory is empty.'}</p></div>

  if(result.kind==='skill-list')return <div className={styles.result}>{result.skills.length?<ul>{result.skills.map(skill=><li key={skill.name}><code>{skill.name}</code><span>{skill.description}</span>{skill.path&&<code>{skill.path}{skill.totalLines!==undefined?' ('+skill.totalLines+' lines)':''}</code>}</li>)}</ul>:<p>No matching enabled skills.</p>}</div>
  if(result.kind==='skill-loaded')return <div className={styles.result}><code>{result.path}</code><pre>{result.instructions}</pre></div>
  if (result.kind === 'read') return <div className={styles.result}><pre>{result.text}</pre></div>
  if (result.kind === 'image') return <div className={styles.result} aria-label="Image read result">
    <code>{result.path}</code>
    <p>Image read · {result.mediaType.replace('image/', '').toUpperCase()}{result.width && result.height ? ' · '+result.width+' × '+result.height : ''} · {Math.max(1,Math.round(result.byteLength/1024))} KB</p>
  </div>

  if (result.kind === 'delete') {
    const files = result.folder ? result.entries : [result.file]
    return <ul className={styles.directoryListing} aria-label="Deleted files">{files.map(file => <li key={file.path}>
      {file.kind === 'text' && onOpenDeletedFile
        ? <button className={styles.trigger} type="button" data-deleted-file-diff onClick={() => onOpenDeletedFile(file)}>
            <span className={styles.toolName}>{file.path}</span>
            <span className={styles.removedCount}>−{file.removedLines}</span>
          </button>
        : <span>{file.path}{file.kind === 'binary' ? '' : ' −' + file.removedLines}</span>}
    </li>)}</ul>
  }

  const summary = completed && result.kind === 'diff'
    ? (result.file.status === 'added' ? 'Created ' : 'Modified ') + result.file.filename + ' (mock).'
    : result.summary
  return <div className={styles.result}>
    <p>{summary}</p>
    {result.kind === 'search' && <ul>{result.matches.map(({ path, line, text }) => <li key={path + ':' + line}>
      <code>{path}{line ? ':' + line : ''}</code>{text && <span>{text}</span>}
    </li>)}</ul>}
    {result.kind === 'diff' && <div className={styles.diff}>
      <DiffViewer {...result.file} layout="stacked" mode="compact" copy={false} />
    </div>}
  </div>
}

function TerminalResult({result,threadId}:{result:Extract<ToolResult,{kind:'terminal'}>;threadId?:string}){
  const historical=result.process.status
  const needsLive=historical==='running'||historical==='starting'
  type DisplayStatus=TerminalLiveStatus | {status:'checking';exitCode:null}
  const [state,setState]=useState<DisplayStatus>(()=>needsLive ? {status:'checking',exitCode:null} : {status:historical,exitCode:result.process.exitCode})
  const {status,exitCode}=state
  useEffect(()=>{
    if(!needsLive){setState({status:historical,exitCode:result.process.exitCode});return}
    const bridge=window.tidecodeAi
    if(!threadId||!bridge?.terminalStatus||!bridge.onTerminalStatus){setState({status:'unavailable',exitCode:null});return}
    let disposed=false,updated=false
    setState({status:'checking',exitCode:null})
    const unsubscribe=bridge.onTerminalStatus(event=>{
      if(disposed||event.threadId!==threadId||event.id!==result.process.id)return
      updated=true;setState({status:event.status,exitCode:event.exitCode})
    })
    void bridge.terminalStatus(threadId,result.process.id).then(response=>{
      if(!disposed&&!updated)setState(response.ok?response.value:{status:'unavailable',exitCode:null})
    }).catch(()=>{if(!disposed&&!updated)setState({status:'unavailable',exitCode:null})})
    return ()=>{disposed=true;unsubscribe()}
  },[threadId,result.process.id,historical,result.process.exitCode,needsLive])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState<string>()
  useNotificationMessage('Terminal', error, 'error', threadId)
  async function stop(){
    if(!threadId||busy)return
    setBusy(true);setError(undefined)
    try{
      const response=await window.tidecodeAi?.terminateTerminal(threadId,result.process.id)
      if(!response?.ok){
        setError(response&&!response.ok?response.message:'Terminal is unavailable.')
        const current=await window.tidecodeAi?.terminalStatus(threadId,result.process.id)
        if(current?.ok)setState(current.value)
        return
      }
      setState(response.value)
    }catch{setError('Could not stop terminal.')}finally{setBusy(false)}
  }
  const output=result.process.output.map(item=>item.text).join('')
  // Every receipt preserves the status returned with that operation.
  // Live state is separate so a later exit cannot rewrite the launch timeline.
  const statusLabel=(value:DisplayStatus['status'],code:number|null)=>
    (value==='unavailable'?'Process unavailable':value==='checking'?'Checking process':value.charAt(0).toUpperCase()+value.slice(1))+
    (code!==null?' · Exit '+code:'')
  const changed=status!==historical||exitCode!==result.process.exitCode
  return <div className={`${styles.result} ${styles.terminalResult}`} aria-label="Terminal result">
    <div className={styles.terminalStatusRow}>
      <p role="status" data-terminal-status={status}>
        <span data-terminal-snapshot-status={historical}>{statusLabel(historical,result.process.exitCode)} at capture</span>
        {changed&&<> · Now: {statusLabel(status,exitCode)}</>}
      </p>
      {(status==='running'||status==='starting')&&threadId&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>void stop()}>Stop process</Button>}
    </div>
    <p>{result.process.shell} · <code>{result.process.cwd}</code></p>
    {result.process.shellNotice&&<p>{result.process.shellNotice}</p>}
    {output&&<pre aria-label="Terminal output">{output}</pre>}
    {result.process.screen&&<><p>Current terminal screen</p><pre aria-label="Current terminal screen">{result.process.screen}</pre></>}
    {(result.process.truncated||result.process.hasMore)&&<p>Output limited. Monitor the process for additional output.</p>}
    {error&&<p role="alert">{error}</p>}
  </div>
}
