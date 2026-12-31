import { useLayoutEffect, useRef, useState, type ClipboardEvent, type RefObject } from 'react'
import { attachmentByteLimit } from '../../shared/chatHistory'
import { useNotificationMessage } from '../../hooks/useNotificationMessage'
import { insertAttachmentMentions, isAttachmentPath, type ComposerDraft } from '../../shared/composerMentions'

type ControlledDraft = ComposerDraft & { onChange: (draft: ComposerDraft) => void }
type UploadScope = { threadId?: string; active: boolean; pending: number }
const imageAccept = 'image/png,image/jpeg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp'

/** Images are staged in memory until a message is accepted. The draft
 * contains only bound references; deleting one releases its unsent bytes. */
export function useChatAttachmentInput(threadId: string | undefined, draft: ControlledDraft,
  field: RefObject<HTMLTextAreaElement | null>, form: RefObject<HTMLFormElement | null>) {
  const picker = useRef<HTMLInputElement>(null)
  const current = useRef(draft)
  const scope = useRef<UploadScope | null>(null)
  const pendingCaret = useRef<{ position: number; focus: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string>()
  useNotificationMessage('Chat', error, 'error', threadId, 'Attachments')
  const available = !!(threadId && window.tidecodeChatHistory?.attachImage)

  useLayoutEffect(() => { current.current = draft }, [draft])
  useLayoutEffect(() => {
    const lifetime = { threadId, active: true, pending: 0 }
    scope.current = lifetime
    pendingCaret.current = null
    setBusy(false)
    setError(undefined)
    return () => { lifetime.active = false }
  }, [threadId])
  useLayoutEffect(() => {
    const target = pendingCaret.current, input = field.current
    if (!target || !input) return
    pendingCaret.current = null
    if (target.focus) input.focus({ preventScroll: true })
    input.setSelectionRange(Math.min(target.position, input.value.length), Math.min(target.position, input.value.length))
  }, [draft.text, field])

  function updateDraft(next: ComposerDraft, discardRemoved = true) {
    const previous = current.current
    if (discardRemoved && threadId) {
      const kept = new Set(next.mentions.map(item => item.path))
      const removed = [...new Set(previous.mentions.filter(item => isAttachmentPath(item.path) && !kept.has(item.path)).map(item => item.path))]
      if (removed.length) {
        // Only pending data is discarded; older sent images stay available.
        void window.tidecodeChatHistory?.discardAttachments(threadId, removed).catch(() => undefined)
        setRevision(value => value + 1)
      }
    }
    const onChange = previous.onChange
    current.current = { ...next, onChange }
    onChange(next)
  }

  async function addFiles(files: readonly File[]) {
    const lifetime = scope.current, bridge = window.tidecodeChatHistory
    if (!files.length || !lifetime?.active || !lifetime.threadId || !bridge?.attachImage) return
    const original = current.current
    const originalCaret = field.current?.selectionEnd ?? original.text.length
    lifetime.pending++
    setBusy(true)
    setError(undefined)
    const aliases: string[] = [], errors: string[] = []
    try {
      for (const file of files) {
        if (!lifetime.active) break
        if (!file.size || file.size > attachmentByteLimit) {
          errors.push((file.name || 'Image') + ' must be between 1 byte and 8 MiB.')
          continue
        }
        try {
          const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1] || 'png'
          const name = file.name || 'pasted-image.' + extension
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (!lifetime.active) break
          const result = await bridge.attachImage(lifetime.threadId, { name, bytes })
          if (result.ok) aliases.push(result.value.path)
          if (!lifetime.active) break
          if (!result.ok) errors.push(result.message)
        } catch {
          if (lifetime.active) errors.push('Could not attach ' + (file.name || 'the image') + '.')
        }
      }
      if (!lifetime.active) {
        if (aliases.length) await bridge.discardAttachments(lifetime.threadId, aliases).catch(() => undefined)
        return
      }
      if (aliases.length) {
        const latest = current.current
        // A user may type, edit or move the caret while storage is pending.
        // Append instead of rewriting the draft whenever its content changed.
        const unchanged = latest.text === original.text && latest.mentions === original.mentions
        const input = field.current
        const caret = input?.selectionEnd ?? latest.text.length
        const insertion = unchanged ? Math.min(originalCaret, latest.text.length) : latest.text.length
        const result = insertAttachmentMentions(latest, insertion, aliases)
        const focus = !!input && (!!form.current?.contains(document.activeElement) || document.activeElement === input)
        pendingCaret.current = { position: unchanged ? result.caret : Math.min(caret, latest.text.length), focus }
        updateDraft(result.draft)
        setRevision(value => value + 1)
      }
      if (errors.length) setError(errors.join(' '))
    } finally {
      if (lifetime.active) { lifetime.pending--; setBusy(lifetime.pending > 0) }
    }
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!available) return
    let images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'))
    if (!images.length) images = Array.from(event.clipboardData.items)
      .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      .map(item => item.getAsFile()).filter((file): file is File => !!file)
    if (!images.length) return
    event.preventDefault()
    void addFiles(images)
  }

  return { available, busy, revision, error, picker, accept: imageAccept, updateDraft, addFiles, paste,
    isPending: () => !!scope.current?.pending }
}
