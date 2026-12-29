import { Fragment, memo, useState } from 'react'
import { isAttachmentPath, type ComposerDraft, type FileMention } from '../../shared/composerMentions'
import styles from './ChatMessages.module.css'
import highlight from './MentionHighlights.module.css'
import { AttachmentHoverPreview, canPreviewMention } from './AttachmentHoverPreview'

interface Props {
  text: string
  draft?: ComposerDraft
  threadId?: string
  projectId?: string
  onEdit?: () => void
}

function BoundMention({ mention, threadId, projectId }: { mention: FileMention; threadId?: string; projectId?: string }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  if (!canPreviewMention(mention.path, mention.kind, threadId, projectId))
    return <span title={(mention.kind === 'directory' ? 'Folder: ' : 'File: ') + mention.path}>{mention.label}</span>
  return <>
    <span data-image-reference={mention.path} data-attachment-reference={isAttachmentPath(mention.path) ? mention.path : undefined} tabIndex={0}
      onPointerEnter={event => { if (event.pointerType !== 'touch') setTarget(event.currentTarget) }}
      onPointerLeave={() => setTarget(null)}
      onFocus={event => setTarget(event.currentTarget)} onBlur={() => setTarget(null)}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setTarget(null) } }}>{mention.label}</span>
    {target && <AttachmentHoverPreview key={mention.path} threadId={threadId} projectId={projectId} path={mention.path} target={target} />}
  </>
}

/** Match the composer's translucent mark over the actual text. The overlay
 * preserves native text selection and contributes no size or wrap changes. */
const MentionText = memo(function MentionText({ draft, threadId, projectId }: { draft: ComposerDraft; threadId?: string; projectId?: string }) {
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
      {before}<BoundMention mention={mention} threadId={threadId} projectId={projectId} />
    </Fragment>)}{tail}</p>
    <p aria-hidden="true" className={styles.userMentionOverlay}>{segments.map(({ before, mention }) => <Fragment key={mention.start}>
      {before}<mark className={highlight.mark} data-kind={mention.kind}>{mention.label}</mark>
    </Fragment>)}{tail}</p>
  </div>
})

export function ChatUserMessage({ text, draft, threadId, projectId, onEdit }: Props) {
  return <div className={styles.userSurface} data-user-surface onClick={onEdit ? event => {
    if (!event.defaultPrevented && event.button === 0 && !window.getSelection()?.toString()) onEdit()
  } : undefined}>
    {draft?.mentions.length ? <MentionText draft={draft} threadId={threadId} projectId={projectId} /> : <p data-message-body>{draft?.text ?? text}</p>}
  </div>
}
