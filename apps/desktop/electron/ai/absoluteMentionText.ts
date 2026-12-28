import { inspectProjectTarget, parseProjectReference } from '../projects/projectFilesystem.ts'
import { isAttachmentAlias } from '../chat/chatAttachments.ts'
import { validateChatDraft } from '../chat/chatDraft.ts'
import type { ChatStartRequest } from '../../src/shared/chatHistory.ts'

/**
 * Resolve only bound references against the authoritative saved project.
 * This performs metadata reads, never opens files or enumerates folders.
 * The renderer supplies relative text for validation, not absolute paths.
 */
export async function absoluteMentionText(request: ChatStartRequest, rootFor: (id: string) => Promise<string>, validateAttachment?: (threadId:string,alias:string)=>Promise<unknown>) {
  const draft = validateChatDraft(request.draft, request.text)
  if (!draft?.mentions.length) return { text: request.text, draft }
  let root: string|undefined
  const resolved = new Map<string, string>()
  const segments: string[] = []
  let cursor = 0
  let length = 0
  for (const mention of draft.mentions) {
    const key = mention.kind + ':' + mention.path
    let target = resolved.get(key)
    if (!target) {
      if(isAttachmentAlias(mention.path)){
        if(!validateAttachment)throw new Error('Chat attachments are unavailable.')
        await validateAttachment(request.threadId,mention.path)
        target=mention.path
      } else {
        root ??= await rootFor(request.projectId)
        const inspected = await inspectProjectTarget(root, parseProjectReference(mention.path))
        if (mention.kind === 'directory' ? !inspected.info.isDirectory() : !inspected.info.isFile()) {
          throw new Error('A mentioned file or folder has changed. Select it again.')
        }
        target = inspected.target
      }
      resolved.set(key, target)
    }
    const before = draft.text.slice(cursor, mention.start)
    const reference = isAttachmentAlias(mention.path) ? target : '@' + target
    length += before.length + reference.length
    if (length > 2_000_000) throw new Error('Conversation is too large for the current request limit.')
    segments.push(before, reference)
    cursor = mention.end
  }
  segments.push(draft.text.slice(cursor))
  const text = segments.join('').trim()
  if (text.length > 2_000_000) throw new Error('Conversation is too large for the current request limit.')
  return { text, draft }
}
