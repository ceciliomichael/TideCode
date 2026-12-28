import { DiffViewer } from '../ui/components/diff-viewer/DiffViewer'
import type { PreviewFileDiff } from './FileDiffPreview'
import styles from './ChatActivity.module.css'

export type DeletedFile =
  | { kind: 'text'; path: string; before: string; removedLines: number }
  | { kind: 'binary'; path: string }

export function deletedFileDiff(file: Extract<DeletedFile, { kind: 'text' }>): PreviewFileDiff {
  return { filename: file.path, oldContent: file.before, newContent: '', status: 'deleted' }
}

export type ToolResult =
  | { kind: 'discovery'; entries: {name:string;description:string}[] }
  | { kind: 'list'; path: string; entries: string[] }
  | { kind: 'read'; path: string; startLine: number; endLine: number; text: string }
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
    {result.entries.length ? <ul aria-label="Tool discovery results">{result.entries.map(entry=><li key={entry.name}><code>{entry.name}</code><span>{entry.description}</span></li>)}</ul> : <p>No matching tools</p>}
  </div>

  if (result.kind === 'list') return <ul className={styles.directoryListing} role="list" aria-label="Directory contents">
    {result.entries.map(entry => <li key={entry}>{entry}</li>)}
  </ul>

  if (result.kind === 'read') return <div className={styles.result}><pre>{result.text}</pre></div>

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
