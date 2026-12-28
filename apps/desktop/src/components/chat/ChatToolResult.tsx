import { DiffViewer } from '../ui/components/diff-viewer/DiffViewer'
import type { PreviewFileDiff } from './FileDiffPreview'
import styles from './ChatActivity.module.css'
import type { DiscoveryReceiptEntry } from '../../shared/ai'

export type DeletedFile =
  | { kind: 'text'; path: string; before: string; removedLines: number }
  | { kind: 'binary'; path: string }

export function deletedFileDiff(file: Extract<DeletedFile, { kind: 'text' }>): PreviewFileDiff {
  return { filename: file.path, oldContent: file.before, newContent: '', status: 'deleted' }
}

export type ToolResult =
  | { kind: 'discovery'; entries: DiscoveryReceiptEntry[] }
  | { kind: 'list'; path: string; entries: string[]; limited?: boolean }
  | { kind: 'read'; path: string; startLine: number; endLine: number; text: string }
  | { kind: 'image'; path: string; mediaType: string; width?: number; height?: number; byteLength: number }
  | { kind: 'search'; summary: string; matches: { path: string; line?: number; text?: string }[] }
  | { kind: 'diff'; summary: string; file: PreviewFileDiff; addedLines: number; removedLines: number }
  | ({ kind: 'delete'; summary: string; path: string } &
    ({ folder: true; entries: DeletedFile[] } | { folder?: false; file: DeletedFile }))

export function ChatToolResult({ result, rejected = false, completed = false, onOpenDeletedFile }: {
  result: ToolResult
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
  if (result.kind === 'discovery') return <div className={styles.result}>
    {result.entries.length ? <ul className={styles.discoveryListing} aria-label="Tool discovery results">{result.entries.map(entry=><li key={entry.name}>
      <code>{entry.name}</code>
      {entry.parameters ? <ul aria-label={entry.name + ' parameters'}>{Object.entries(entry.parameters).map(([name,type])=><li key={name}><code>{name}: {type}</code></li>)}</ul> : <p>Parameters not recorded.</p>}
    </li>)}</ul> : <p>No matching tools</p>}
  </div>

  if (result.kind === 'list') return result.entries.length ? <ul className={styles.directoryListing} role="list" aria-label="Directory contents">
    {result.entries.map(entry => <li key={entry}>{entry}</li>)}
  </ul> : <div className={styles.result}><p>{result.limited ? 'No entries returned.' : 'Directory is empty.'}</p></div>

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
