import { attachmentName, isAttachmentAlias } from './chatAttachments.ts'
import { messageWithFilePaths, type ComposerDraft, type FileMention } from '../../src/shared/composerMentions.ts'

// IPC input is untrusted. Record only actual bound ranges whose label and
// canonical project-relative path agree with the exact sent text.
export function validateChatDraft(input: unknown, sent?: string): ComposerDraft | undefined {
  if (input === undefined) return undefined
  const invalid = () => new Error('Invalid chat draft references.')
  if (!input || typeof input !== 'object') throw invalid()
  const { text, mentions } = input as Partial<ComposerDraft>
  if (typeof text !== 'string' || text.length > 2_000_000 || !Array.isArray(mentions) || mentions.length > text.length / 2) throw invalid()
  const validated: FileMention[] = []
  let end = 0
  let expandedLength = text.length
  for (const inputMention of mentions) {
    if (!inputMention || typeof inputMention !== 'object') throw invalid()
    const mention = inputMention as FileMention
    if (!Number.isSafeInteger(mention.start) || !Number.isSafeInteger(mention.end) || mention.start < end || mention.end <= mention.start || mention.end > text.length ||
        typeof mention.path !== 'string' || !mention.path.length || mention.path.length > 4096 || /[\\:\0\r\n]/.test(mention.path) ||
        mention.path.split('/').some(segment => !segment || segment === '.' || segment === '..') ||
        mention.kind !== 'file' && mention.kind !== 'directory' ||
        typeof mention.label !== 'string' || text.slice(mention.start, mention.end) !== mention.label ||
        (isAttachmentAlias(mention.path) ? mention.label !== mention.path : mention.label !== '@' + mention.path) && mention.label !== '@' + mention.path.slice(mention.path.lastIndexOf('/') + 1)) throw invalid()
    if(isAttachmentAlias(mention.path)){
      if(mention.kind!=='file')throw invalid()
      try{attachmentName(mention.path)}catch{throw invalid()}
    }
    validated.push({start: mention.start,end: mention.end,path: mention.path,kind: mention.kind,label: mention.label})
    expandedLength += 1 + mention.path.length - mention.label.length
    if (expandedLength > 4_000_000) throw invalid()
    end = mention.end
  }
  const result = {text, mentions: validated}
  if (sent !== undefined && messageWithFilePaths(result).trim() !== sent) throw invalid()
  return result
}
