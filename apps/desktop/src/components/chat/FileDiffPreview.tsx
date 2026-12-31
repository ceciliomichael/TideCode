import { useState } from 'react'
import { Plus, Undo2, Check } from 'lucide-react'
import { DiffViewer, type DiffStatus } from '../ui/components/diff-viewer/DiffViewer'
import { IconButton } from '../ui/components/button/Button'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import styles from './ChatMessages.module.css'

export interface PreviewFileDiff {
  filename: string
  oldContent: string
  newContent: string
  startLineNumber?: number
  status?: DiffStatus
}

function PreviewFile({ file }: { file: PreviewFileDiff }) {
  const [staged, setStaged] = useState(false)
  const [discarded, setDiscarded] = useState(false)
  return (
    <DiffViewer {...file}
      newContent={discarded ? file.oldContent : file.newContent}
      status={discarded ? undefined : file.status}
      layout="stacked" mode="compact" collapsible copy={false}
      headerContent={(discarded || staged) && <span className={styles.diffState}>{discarded ? 'Discarded (demo)' : 'Staged (demo)'}</span>}
      headerActions={
        <>
          <Tooltip content={discarded ? 'Restore preview' : 'Discard preview changes'}>
            <IconButton size="sm" variant="ghost" label={discarded ? 'Restore preview' : 'Discard preview changes'} onClick={() => { setDiscarded(value => !value); setStaged(false) }}>
              <Undo2 />
            </IconButton>
          </Tooltip>
          <Tooltip content={staged ? 'Unstage preview' : 'Stage preview'}>
            <IconButton size="sm" variant="ghost" label={staged ? 'Unstage preview' : 'Stage preview'} disabled={discarded} onClick={() => setStaged(value => !value)}>
              {staged ? <Check /> : <Plus />}
            </IconButton>
          </Tooltip>
        </>
      }
    />
  )
}

export function FileDiffPreview({ files }: { files: PreviewFileDiff[] }) {
  return (
    <div className={styles.diffPanel} aria-label="Mock file changes">
      {files.map(file => <PreviewFile key={file.filename} file={file} />)}
    </div>
  )
}
