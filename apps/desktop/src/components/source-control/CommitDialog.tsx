import { useId, useState } from 'react'
import { GitBranch, GitCommitHorizontal, GitPullRequest, Upload } from 'lucide-react'
import { Button } from '../ui/components/button/Button'
import { Dialog } from '../ui/components/dialog/Dialog'
import { Input, Textarea } from '../ui/components/input/Input'
import type { GitActionResult, GitCommitStep } from '../../shared/projectGit'
import styles from './CommitDialog.module.css'
import compactField from '../../shared/CompactField.module.css'

const nextSteps = [
  { id: 'commit', label: 'Commit', Icon: GitCommitHorizontal },
  { id: 'push', label: 'Commit and push', Icon: Upload },
  { id: 'pull-request', label: 'Commit, push, and open pull request', Icon: GitPullRequest },
] as const

interface Props {
  fileCount: number
  canPush: boolean
  canOpenPullRequest: boolean
  busy: boolean
  canGenerate: boolean
  generating: boolean
  committing: boolean
  onStop: () => void
  notice: string
  message: string
  onClose: () => void
  onCommit: (step: GitCommitStep, message: string, branch: string) => void
}

export function CommitDialog({ fileCount, message, canPush, canOpenPullRequest, busy, canGenerate, generating, committing, onStop, notice, onClose, onCommit }: Props) {
  const id = useId()
  const [branch, setBranch] = useState('')
  const [draft, setDraft] = useState(message)
  const [step, setStep] = useState<GitCommitStep>('commit')
  const canSubmit = fileCount > 0 && (!!draft.trim() || canGenerate) && !busy &&
    (step === 'commit' || (canPush && (step !== 'pull-request' || canOpenPullRequest)))
  const submit = nextSteps.find(option => option.id === step)!.label
  return <Dialog open busy={busy} onOpenChange={open => { if (!open) onClose() }} size="md" className={styles.advancedDialog} title="Commit your changes">
    <form className={styles.form} onSubmit={event => {
      event.preventDefault()
      if (canSubmit) onCommit(step, draft, branch.trim())
    }}>
      <div className={styles.branchRow}>
        <label htmlFor={id + '-branch'}>Branch override</label>
        <div>
          <Input id={id + '-branch'} variant="outline" className={styles.commitField + ' ' + compactField.field} leadingIcon={<GitBranch size={14} />}
            value={branch} disabled={busy} onValueChange={setBranch} placeholder="Optional branch name" aria-describedby={id + '-branch-help'} />
          <p id={id + '-branch-help'}>Leave blank for the current branch, or enter a new branch name.</p>
        </div>
      </div>
      <div className={styles.summary}>
        <strong>Changes</strong>
        <span>{fileCount} {fileCount === 1 ? 'staged file' : 'staged files'}</span>
      </div>
      <div className={styles.messageRow}>
        <label htmlFor={id + '-message'}>Commit message</label>
        <Textarea id={id + '-message'} variant="outline" className={styles.commitField + ' ' + compactField.multiline} rows={3} value={draft} disabled={busy} onValueChange={setDraft}
          placeholder={canGenerate ? "Leave blank to generate a commit message" : "Enter a commit message"} />
      </div>
      <fieldset className={styles.steps}>
        <legend>Next steps</legend>
        <div className={styles.options}>
          {nextSteps.map(({ id: option, label, Icon }) => <label key={option} className={styles.option}>
            <input type="radio" name={id + '-step'} checked={step === option} disabled={busy ||
              (option !== 'commit' && (!canPush || (option === 'pull-request' && !canOpenPullRequest)))} onChange={() => setStep(option)} />
            <Icon size={14} aria-hidden="true" /> {label}
          </label>)}
        </div>
      </fieldset>
      <p role="status" className={styles.notice}>{notice}</p>
      {generating ? <Button type="button" variant="destructive" className={styles.submit} data-git-stop disabled={committing} onClick={onStop}>Stop</Button>
        : <Button type="submit" variant="primary" className={styles.submit} disabled={!canSubmit}>{submit}</Button>}
    </form>
  </Dialog>
}

export function CommitResultDialog({ result, onClose }: { result: GitActionResult; onClose: () => void }) {
  const details = result.commitDetails
  const title = details?.pushStatus === 'failed' ? 'Commit saved locally'
    : details?.pushStatus === 'pushed' ? 'Commit and push successful' : 'Commit successful'
  return <Dialog open title={title} description={result.message} className={styles.resultDialog}
    data-commit-result hideClose onOpenChange={open => { if (!open) onClose() }}
    actions={<Button size="sm" variant="primary" autoFocus onClick={onClose}>Done</Button>}>
    {details && <>
      <dl className={styles.receipt}>
        <dt>Branch</dt><dd>{details.branch}</dd>
        {details.id && <><dt>Commit</dt><dd className={styles.receiptId} title={details.id}>{details.id.slice(0, 12)}</dd></>}
        <dt>Staged files</dt><dd>{details.stagedFiles}</dd>
        {details.destination && <><dt>Pushed to</dt><dd>{details.destination}</dd></>}
        {details.pushStatus === 'failed' && <><dt>Push</dt><dd className={styles.receiptWarning}>Failed</dd></>}
      </dl>
      <div className={styles.receiptMessage}><strong>Commit message</strong><pre>{details.message}</pre></div>
    </>}
  </Dialog>
}