import { useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react'
import { ArrowUp, Ellipsis, Paperclip, Square } from 'lucide-react'
import { Button, IconButton } from '../ui/components/button/Button'
import { FileMentionInput } from './FileMentionInput'
import { blankComposer, messageWithFilePaths, type ComposerDraft } from '../../shared/composerMentions'
import { Tooltip } from '../ui/components/tooltip/Tooltip'
import { Popover } from '../ui/components/popover/Popover'
import { ChatModelList, ChatModelPicker, type ChatModelOption } from './ChatModelPicker'
import { Select, type SelectProps } from '../ui/components/select/Select'
import { getTideCodeContextWindow } from '../../shared/openAiModelCatalog'
import { ContextIndicator } from './ContextIndicator'
import { ChatFollowUpQueue, type PendingFollowUp } from './ChatFollowUpQueue'
import { useChatAttachmentInput } from './useChatAttachmentInput'
import type { ContextEstimate } from '../../shared/chatContext'
import { approvalModes, formatReasoningEffort, type ApprovalMode, type AiModelSelection } from '../../shared/ai'
import styles from './ChatComposer.module.css'

export interface ChatComposerHandle {
  hasDraft: boolean
  focus: () => void
}

type ComposerMenu = 'Approval mode' | 'Model' | 'Reasoning effort' | 'Chat settings'

interface ChatComposerProps {
  ref?: Ref<ChatComposerHandle>
  onSend: (text: string, draft: ComposerDraft) => boolean
  onCancelEdit?: () => void
  editingDialogOpen?: boolean
  models: ChatModelOption[]
  modelsLoading?: boolean
  running: boolean
  historyLoading?: boolean
  contextUsage: ContextEstimate
  runningContextLimit?: number
  onStop: () => void
  followUpBehavior?: 'queue' | 'steer'
  pendingFollowUps?: readonly PendingFollowUp[]
  followUpsPaused?: boolean
  onRemoveFollowUp?: (id: string) => void
  onMoveFollowUp?: (id: string, beforeId: string | null) => void
  onResumeFollowUps?: () => void
  sendOnEnter: boolean
  approvalMode: ApprovalMode
  onApprovalMode: (mode: ApprovalMode) => void
  modelSelection: AiModelSelection
  onModelSelection: (selection: AiModelSelection) => void
  onMenuOpenChange?: (open: boolean) => void
  projectId?: string
  threadId?: string
  draft: ComposerDraft & { onChange: (draft: ComposerDraft) => void }
}

const approvalOptions = approvalModes.map(mode => ({ label: mode, value: mode }))

// Measure all labels at selected weight so the menu stays the same width.
function ComposerSelect({ options, ...props }: SelectProps) {
  const group = useRef<HTMLDivElement>(null)
  const sizer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = sizer.current
    if (!element || !group.current) return
    const update = () => group.current?.style.setProperty('--composer-menu-width', Math.ceil(element.getBoundingClientRect().width) + 'px')
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={group} className={styles.selectorGroup}>
      <Select {...props} options={options} size="sm" variant="ghost" className={styles.selector} />
      <div ref={sizer} className={styles.menuSizer} aria-hidden="true">
        {options.map(option => <span key={option.value}>{option.label}</span>)}
      </div>
    </div>
  )
}

export function ChatComposer({ ref, onSend, sendOnEnter, approvalMode, onApprovalMode, modelSelection, onModelSelection, onMenuOpenChange, draft, projectId, threadId, models, modelsLoading = false, running, historyLoading, onStop, contextUsage, runningContextLimit, onCancelEdit, editingDialogOpen, followUpBehavior, pendingFollowUps = [], followUpsPaused, onRemoveFollowUp, onMoveFollowUp, onResumeFollowUps }: ChatComposerProps) {
  const { text } = draft
  const textarea = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const attachment = useChatAttachmentInput(threadId, draft, textarea, form)
  const [openMenu, setOpenMenu] = useState<ComposerMenu | null>(null)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  useLayoutEffect(() => { onMenuOpenChange?.(openMenu !== null || fileMenuOpen) }, [openMenu, fileMenuOpen, onMenuOpenChange])
  function menuState(menu: ComposerMenu) {
    return {
      open: openMenu === menu,
      onOpenChange: (open: boolean) => setOpenMenu(current => open ? menu : current === menu ? null : current),
    }
  }
  const model: ChatModelOption = (modelsLoading ? undefined : models.find(option => option.value === modelSelection.model) ?? models[0]) ?? { value: '', label: 'No model', provider: '', efforts: [], defaultEffort: '', reasoningMode: undefined }
  const labels = [approvalMode, ...(!modelsLoading ? [model.label, ...(model.efforts.length ? [formatReasoningEffort(modelSelection.effort)] : [])] : [])]
  const labelKey = labels.join('\0')
  const [visibleCount, setVisibleCount] = useState(labels.length)
  const toolbar = useRef<HTMLDivElement>(null)
  const rightControls = useRef<HTMLDivElement>(null)
  const labelSizer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = toolbar.current, right = rightControls.current, sizer = labelSizer.current
    if (!node || !right || !sizer) return
    const update = () => {
      const widths = [...sizer.children].map(child => Math.ceil(child.getBoundingClientRect().width) + 2)
      const available = node.clientWidth - right.getBoundingClientRect().width - 8 - (attachment.available ? 28 : 0)
      if (widths.reduce((sum, width) => sum + width, 0) <= available) {
        setVisibleCount(widths.length)
        return
      }
      let used = 26, count = 0 // reserve the compact overflow button and gap
      for (const width of widths) {
        if (used + width > available) break
        used += width
        count++
      }
      setVisibleCount(count)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    observer.observe(right)
    observer.observe(sizer)
    return () => observer.disconnect()
  }, [labelKey, attachment.available])
  function chooseModel(value: string) {
    const next = models.find(option => option.value === value)
    if (next) onModelSelection({ model: next.value, effort: next.defaultEffort })
  }
  useLayoutEffect(() => {
    setOpenMenu(current => {
      if ((current === 'Approval mode' && visibleCount < 1) ||
          (current === 'Model' && visibleCount < 2) ||
          (current === 'Reasoning effort' && (visibleCount < 3 || !model.efforts.length)) ||
          (current === 'Chat settings' && visibleCount >= labels.length)) return null
      return current
    })
  }, [visibleCount, labels.length, model.efforts.length])
  const insidePress = useRef<Event | null>(null)
  useLayoutEffect(() => {
    if (!onCancelEdit || editingDialogOpen) return
    function leave(event: PointerEvent) {
      const node = event.target
      if (!(node instanceof Element) || node.closest('dialog[open]') || insidePress.current === event || form.current?.contains(node)) return
      // Dismiss only inside this message viewport, not the enclosing
      // chat panel, tab header, main composer, or other workspace panels.
      const messageList = form.current?.closest('[aria-label="Conversation"]')
      if (!messageList?.contains(node) || node.closest('button[data-revert-turn]')) return
      // Revert owns its click; don't remove the inline editor on pointerdown.
      // React capture also follows portals belonging to this composer, so
      // choosing a file or a model in a popup is an inside press.
      onCancelEdit?.()
    }
    document.addEventListener('pointerdown', leave)
    return () => document.removeEventListener('pointerdown', leave)
  }, [onCancelEdit, editingDialogOpen])
  const hasDraft = text.trim().length > 0
  const editing = !!onCancelEdit
  const canFollowUp = running && !editing && !!followUpBehavior
  const canSend = hasDraft && !historyLoading && !attachment.busy && (canFollowUp || (!running && !!model.value && !modelsLoading))
  const showFollowUpSend = canFollowUp && hasDraft
  const stopPrimary = running && !showFollowUpSend
  const sendLabel = stopPrimary ? 'Stop response' : editing ? 'Send edited message' : showFollowUpSend ? followUpBehavior === 'steer' ? 'Steer response' : 'Queue message' : 'Send message'
  useImperativeHandle(ref, () => ({ hasDraft, focus: () => textarea.current?.focus({ preventScroll: true }) }), [hasDraft])
  useLayoutEffect(() => {
    if (editing) {
      const field = textarea.current
      field?.focus({ preventScroll: true }); field?.setSelectionRange(field.value.length, field.value.length)
    }
  }, [editing])

  useLayoutEffect(() => {
    const field = textarea.current
    if (!field) return
    function resize() {
      if (!field) return
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
    }

    resize()
    let width = field.clientWidth
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return
      width = field.clientWidth
      resize()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [text])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSend || attachment.isPending()) return
    if (!onSend(messageWithFilePaths(draft).trim(), { text: draft.text, mentions: draft.mentions }) || editing) return
    attachment.updateDraft(blankComposer, false)
    textarea.current?.focus({ preventScroll: true })
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing && onCancelEdit) {
      event.preventDefault(); onCancelEdit(); return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing &&
        (sendOnEnter ? !event.ctrlKey && !event.metaKey : event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  return (
    <>
    {!editing && pendingFollowUps.length > 0 && <ChatFollowUpQueue messages={pendingFollowUps} paused={followUpsPaused}
      onRemove={onRemoveFollowUp} onMove={onMoveFollowUp} onResume={onResumeFollowUps} />}
    <form ref={form} className={styles.composer} onSubmit={submit}
      onPointerDownCapture={editing ? event => { insidePress.current = event.nativeEvent } : undefined}>
      <FileMentionInput field={textarea} draft={draft} projectId={projectId} threadId={threadId} attachmentRevision={attachment.revision} onPaste={attachment.paste} onChange={attachment.updateDraft} onKeyDown={handleKeyDown} onOpenChange={setFileMenuOpen} label={editing ? 'Edit message' : 'Message'} inline={editing} />
      {attachment.error && <div role="alert" className={styles.attachmentError}>{attachment.error}</div>}
      <span role="status" className={styles.attachmentStatus}>{attachment.busy ? 'Attaching images...' : ''}</span>
      <div ref={toolbar} className={styles.toolbar}>
        <div className={styles.leftControls}>
          {attachment.available && <>
            <input type="file" accept={attachment.accept} multiple hidden ref={attachment.picker}
              onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void attachment.addFiles(files) }} />
            <Tooltip content="Attach images" side="top">
              <IconButton className={styles.attachButton} variant="ghost" size="sm" label="Attach images" disabled={attachment.busy || historyLoading}
                onClick={() => attachment.picker.current?.click()}><Paperclip size={15} /></IconButton>
            </Tooltip>
          </>}
          {visibleCount >= 1 && <ComposerSelect label="Approval mode" {...menuState('Approval mode')} value={approvalMode}
            options={approvalOptions}
            onValueChange={value => { const mode = approvalModes.find(item => item === value); if (mode) onApprovalMode(mode) }} />}
          {!modelsLoading && visibleCount >= 2 && <ChatModelPicker {...menuState('Model')} value={model.value} models={models} inline={!!onCancelEdit}
            onValueChange={chooseModel} />}
          {!modelsLoading && visibleCount >= 3 && model.efforts.length > 0 && (
            <ComposerSelect label={model.reasoningMode === 'toggle' || model.reasoningMode === 'budget' ? 'Thinking' : 'Reasoning effort'} {...menuState('Reasoning effort')} value={modelSelection.effort}
              options={model.efforts.map(effort => ({ value: effort, label: formatReasoningEffort(effort) }))}
              onValueChange={effort => onModelSelection({ model: model.value, effort })} />
          )}
          {visibleCount < labels.length && (
            <Popover label="Chat settings" {...menuState('Chat settings')} iconOnly triggerContent={<Ellipsis size={16} />} triggerProps={{ size: 'sm', variant: 'ghost' }}
              side="top" align="start" panelWidth={!modelsLoading && visibleCount < 2 ? 240 : 180} className={styles.settingsPopover}>
              <div className={styles.settingsGroups}>
                {!modelsLoading && visibleCount < 2 && <section aria-label="Model options">
                  <h3>Model</h3>
                  <ChatModelList models={models} value={model.value} onValueChange={chooseModel} />
                </section>}
                {!modelsLoading && visibleCount < 3 && model.efforts.length > 0 && <section aria-label="Reasoning options">
                  <h3>Reasoning</h3>
                  {model.efforts.map(effort => <Button key={effort} variant="ghost" size="sm" align="start" aria-pressed={modelSelection.effort === effort}
                    className={styles.settingOption} onClick={() => onModelSelection({ model: model.value, effort })}>{formatReasoningEffort(effort)}</Button>)}
                </section>}
                {visibleCount < 1 && <section aria-label="Approval options">
                  <h3>Approval mode</h3>
                  {approvalModes.map(mode => <Button key={mode} variant="ghost" size="sm" align="start" aria-pressed={approvalMode === mode}
                    className={styles.settingOption} onClick={() => onApprovalMode(mode)}>{mode}</Button>)}
                </section>}
              </div>
            </Popover>
          )}
          <div ref={labelSizer} className={styles.toolbarSizer} aria-hidden="true">{labels.map((label, index) => <span key={index}>{label}</span>)}</div>
        </div>
        <div ref={rightControls} className={styles.rightControls}>
          <ContextIndicator side={editing ? 'bottom' : 'top'} usage={contextUsage} maxTokens={(running ? runningContextLimit : undefined) ?? model.contextWindowTokens ?? getTideCodeContextWindow(model.value)} />

          {showFollowUpSend && <Tooltip content="Stop response">
            <IconButton className={styles.stopButton} shape="circle" size="md" variant="ghost" label="Stop response" onClick={onStop}>
              <Square size={14} strokeWidth={2.5} fill="currentColor" />
            </IconButton>
          </Tooltip>}
          <Tooltip content={sendLabel}>
            <IconButton
              className={styles.sendButton}
              shape="circle"
              size="md"
              variant="primary"
              type={stopPrimary ? 'button' : 'submit'}
              label={sendLabel}
              onClick={stopPrimary ? onStop : undefined}
              disabled={!stopPrimary && !canSend}
            >
              {stopPrimary ? <Square size={14} strokeWidth={2.5} fill="currentColor" /> : <ArrowUp size={16} strokeWidth={2} />}
            </IconButton>
          </Tooltip>
        </div>
      </div>

    </form>
    </>
  )
}
