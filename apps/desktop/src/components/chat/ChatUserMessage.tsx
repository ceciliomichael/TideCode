import { Fragment, memo } from 'react'
import type { ComposerDraft } from '../../shared/composerMentions'
import styles from './ChatMessages.module.css'
import highlight from './MentionHighlights.module.css'

interface Props {
  text: string
  draft?: ComposerDraft
  onEdit?: () => void
}

/** Match the composer's translucent mark over the actual text. The overlay
 * preserves native text selection and contributes no size or wrap changes. */
const MentionText = memo(function MentionText({ draft }: { draft: ComposerDraft }) {
  const segments = []
  let cursor = 0
  for (const mention of draft.mentions) {
    if (mention.start < cursor || mention.end > draft.text.length ||
      draft.text.slice(mention.start, mention.end) !== mention.label) continue
    segments.push({ before: draft.text.slice(cursor, mention.start), mention })
    cursor = mention.end
  }
  const tail = draft.text.slice(cursor)
  return <div className={styles.userText}>
    <p data-message-body>{segments.map(({ before, mention }) => <Fragment key={mention.start}>
      {before}<span title={(mention.kind === 'directory' ? 'Folder: ' : 'File: ') + mention.path}>{mention.label}</span>
    </Fragment>)}{tail}</p>
    <p aria-hidden="true" className={styles.userMentionOverlay}>{segments.map(({ before, mention }) => <Fragment key={mention.start}>
      {before}<mark className={highlight.mark} data-kind={mention.kind}>{mention.label}</mark>
    </Fragment>)}{tail}</p>
  </div>
})

export function ChatUserMessage({ text, draft, onEdit }: Props) {
  return <div className={styles.userSurface} data-user-surface onClick={onEdit ? event => {
    if (!event.defaultPrevented && event.button === 0 && !window.getSelection()?.toString()) onEdit()
  } : undefined}>
    {draft?.mentions.length ? <MentionText draft={draft} /> : <p data-message-body>{draft?.text ?? text}</p>}
  </div>
}
