import { useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react'
import { ChevronDown, Ellipsis, Paperclip, Square } from 'lucide-react'
import { Arrow } from '../ui/utilities/Arrow'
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
import { approvalModes, formatReasoningEffort, type ApprovalMode, type AiModelSelection, type ServiceTier } from '../../shared/ai'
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
  serviceTier: ServiceTier
  onServiceTier: (tier: ServiceTier) => void
  onMenuOpenChange?: (open: boolean) => void
  projectId?: string
  threadId?: string
  attachmentHistoryRevision?: string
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

function ServiceTierOptions({tier, onChange, menu=false}: {tier: ServiceTier; onChange: (tier: ServiceTier) => void; menu?: boolean}) {
  return <section aria-label="Service Tier options">
    <h3>Service Tier</h3>
    <div role={menu ? 'listbox' : undefined} aria-label={menu ? 'Service Tier' : undefined} className={styles.tierOptions}>
      {(['standard','fast'] as const).map(value => <Button key={value} variant="ghost" size="sm" align="start"
        role={menu ? 'option' : undefined} aria-selected={menu ? tier === value : undefined} aria-pressed={menu ? undefined : tier === value}
        className={styles.settingOption} aria-description={value === 'fast' ? 'Faster responses; may use more of your ChatGPT allowance' : undefined}
        onClick={() => onChange(value)}>{value === 'fast' ? 'Fast' : 'Standard'}{menu && tier===value && <span className={styles.tierCheck} aria-hidden="true"/>}</Button>)}
    </div>
  </section>
}

function ReasoningTierMenu({ efforts, effort, tier, onEffort, onTier, open, onOpenChange, inline }: {
  efforts: string[]; effort: string; tier: ServiceTier; onEffort: (effort: string) => void; onTier: (tier: ServiceTier) => void
  open: boolean; onOpenChange: (open: boolean) => void; inline: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const title = efforts.length ? 'Reasoning effort' : 'Service Tier'
  const label = efforts.length ? formatReasoningEffort(effort) + (tier === 'fast' ? ' · Fast' : '') : tier === 'fast' ? 'Fast' : 'Standard'
  const close = () => { onOpenChange(false); root.current?.querySelector('button')?.focus({preventScroll:true}) }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key) || !open || !root.current) return
    const rows = Array.from(root.current.querySelectorAll<HTMLButtonElement>('button[role="option"]'))
    if (!rows.length) return
    event.preventDefault()
    const index = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key==='Home' ? 0 : event.key==='End' ? rows.length-1 : index<0 ? event.key==='ArrowUp'?rows.length-1:0 : (index+(event.key==='ArrowUp'?-1:1)+rows.length)%rows.length
    rows[next]?.focus()
  }
  return <Popover ref={root} label={title} open={open} onOpenChange={onOpenChange} side={inline?'bottom':'top'}
    align="start" panelWidth={136} className={styles.settingsPopover + ' ' + styles.reasoningTierPopover}
    onKeyDown={navigate}
    triggerProps={{role:'combobox','aria-haspopup':'dialog',variant:'ghost',size:'sm',className:styles.selector,
      onKeyDown:event=>{if(!open&&(event.key==='ArrowDown'||event.key==='ArrowUp')){event.preventDefault();onOpenChange(true)}}}}
    triggerContent={<><span className={styles.selectorLabel}>{label}</span><ChevronDown size={12} aria-hidden="true"/></>}>
    <div className={styles.settingsGroups}>
      {efforts.length>0 && <section aria-label="Reasoning options">
        <h3>Reasoning effort</h3>
        <div role="listbox" aria-label="Reasoning effort" className={styles.tierOptions}>
          {efforts.map(value=><Button key={value} variant="ghost" size="sm" align="start" role="option"
            aria-selected={effort===value} className={styles.settingOption} onClick={()=>{onEffort(value);close()}}>
            {formatReasoningEffort(value)}{effort===value&&<span className={styles.tierCheck} aria-hidden="true"/>}
          </Button>)}
        </div>
      </section>}
      <ServiceTierOptions tier={tier} menu onChange={value=>{onTier(value);close()}}/>
    </div>
  </Popover>
}

export function ChatComposer({ ref, onSend, sendOnEnter, approvalMode, onApprovalMode, modelSelection, onModelSelection, serviceTier, onServiceTier, onMenuOpenChange, draft, projectId, threadId, attachmentHistoryRevision, models, modelsLoading = false, running, historyLoading, onStop, contextUsage, runningContextLimit, onCancelEdit, editingDialogOpen, followUpBehavior, pendingFollowUps = [], followUpsPaused, onRemoveFollowUp, onMoveFollowUp, onResumeFollowUps }: ChatComposerProps) {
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
  const hasReasoningMenu = model.efforts.length > 0 || !!model.supportsFastTier
  const reasoningLabel = model.efforts.length ? formatReasoningEffort(modelSelection.effort) + (model.supportsFastTier && serviceTier === 'fast' ? ' · Fast' : '') : serviceTier === 'fast' ? 'Fast' : 'Standard'
  const labels = [approvalMode, ...(!modelsLoading ? [model.label, ...(hasReasoningMenu ? [reasoningLabel] : [])] : [])]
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
          (current === 'Reasoning effort' && (visibleCount < 3 || !hasReasoningMenu)) ||
          (current === 'Chat settings' && visibleCount >= labels.length)) return null
      return current
    })
  }, [visibleCount, labels.length, hasReasoningMenu])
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
      <FileMentionInput field={textarea} draft={draft} projectId={projectId} threadId={threadId} attachmentRevision={attachment.revision+':'+(attachmentHistoryRevision??'')} onPaste={attachment.paste} onChange={attachment.updateDraft} onKeyDown={handleKeyDown} onOpenChange={setFileMenuOpen} label={editing ? 'Edit message' : 'Message'} inline={editing} />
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
          {!modelsLoading && visibleCount >= 3 && model.supportsFastTier && (
            <ReasoningTierMenu efforts={model.efforts} effort={modelSelection.effort} tier={serviceTier} {...menuState('Reasoning effort')} inline={editing}
              onEffort={effort=>onModelSelection({model:model.value,effort})} onTier={onServiceTier} />
          )}
          {!modelsLoading && visibleCount >= 3 && !model.supportsFastTier && model.efforts.length > 0 && (
            <ComposerSelect label={model.reasoningMode === 'toggle' || model.reasoningMode === 'budget' ? 'Thinking' : 'Reasoning effort'} {...menuState('Reasoning effort')} value={modelSelection.effort}
              options={model.efforts.map(effort => ({ value: effort, label: formatReasoningEffort(effort) }))}
              onValueChange={effort => onModelSelection({ model: model.value, effort })} />
          )}
          {visibleCount < labels.length && (
            <Popover label="Chat settings" {...menuState('Chat settings')} iconOnly triggerContent={<Ellipsis size={16} />} triggerProps={{ size: 'sm', variant: 'ghost', className: styles.overflowTrigger }}
              side="top" align="start" panelWidth={!modelsLoading && visibleCount < 2 ? 260 : 180} className={styles.settingsPopover}>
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
                {!modelsLoading && visibleCount < 3 && model.supportsFastTier && <ServiceTierOptions tier={serviceTier} onChange={onServiceTier}/>}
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
              {stopPrimary ? <Square size={14} strokeWidth={2.5} fill="currentColor" /> : <Arrow direction="up" size={16} />}
            </IconButton>
          </Tooltip>
        </div>
      </div>

    </form>
    </>
  )
}
