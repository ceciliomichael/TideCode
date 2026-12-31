import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Input } from '../ui/components/input/Input'
import { Popover } from '../ui/components/popover/Popover'
import compactField from '../../shared/CompactField.module.css'
import styles from './ChatModelPicker.module.css'
import composer from './ChatComposer.module.css'

export interface ChatModelOption {
  value: string
  label: string
  provider: string
  id?: string
  efforts: string[]
  defaultEffort: string
  supportsFastTier?: boolean
  reasoningMode?: string
  contextWindowTokens?: number
}

interface ModelListProps {
  models: ChatModelOption[]
  value: string
  onValueChange: (value: string) => void
}

export function ChatModelList({ models, value, onValueChange }: ModelListProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [keyboardNavigation, setKeyboardNavigation] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const normalized = query.trim().toLocaleLowerCase()
  const filtered = models.filter(model => [model.label, model.provider, model.id ?? ''].some(label => label.toLocaleLowerCase().includes(normalized)))
  const activeIndex = Math.min(active, filtered.length - 1)
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (filtered[activeIndex]) onValueChange(filtered[activeIndex].value)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!filtered.length) return
      const index = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length
      setKeyboardNavigation(true)
      setActive(index)
      document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' })
    }
  }
  return <div className={styles.list}>
    <div className={styles.search}>
      <Input ref={input} className={compactField.field} variant="outline" leadingIcon={<Search size={15} />}
        aria-label="Search models" placeholder="Search models" autoComplete="off" spellCheck={false}
        value={query} onValueChange={next => { setQuery(next); setActive(0); setKeyboardNavigation(true) }} onKeyDown={navigate}
        role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls={id} aria-activedescendant={activeIndex >= 0 ? id + '-' + activeIndex : undefined} />
    </div>
    <div className={styles.results} id={id} role="listbox" aria-label="Model" data-navigation={keyboardNavigation ? "keyboard" : "pointer"}
      onPointerMove={event => { if (event.pointerType === "mouse") setKeyboardNavigation(false) }}>
      {filtered.map((model, index) => <div key={model.value} id={id + '-' + index} role="option"
        aria-label={model.label + ', ' + model.provider} aria-selected={model.value === value}
        data-active={activeIndex === index} className={styles.row}
        onPointerMove={event => { if (event.pointerType === 'mouse') setActive(index) }} onMouseDown={event => event.preventDefault()}
        onClick={event => { event.preventDefault(); onValueChange(model.value) }}>
        <div className={styles.identity}>
          <span data-model-name>{model.label}</span>
          <small>{model.provider}</small>
        </div>
        {model.value === value && <Check size={14} aria-hidden="true" />}
      </div>)}
      {!filtered.length && <div className={styles.empty}>No models found</div>}
    </div>
  </div>
}

export function ChatModelPicker({ models, value, onValueChange, open, onOpenChange, inline }: ModelListProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
  inline: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const label = models.find(model => model.value === value)?.label ?? 'No model'
  return <Popover ref={root} label="Model" open={open} onOpenChange={onOpenChange}
    side={inline ? 'bottom' : 'top'} panelWidth={260} disabled={!models.length} className={styles.picker}
    triggerProps={{ role: 'combobox', 'aria-haspopup': 'listbox', variant: 'ghost', size: 'sm', className: composer.selector,
      onKeyDown: event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); onOpenChange(true) } } }}
    triggerContent={<><span className={composer.selectorLabel}>{label}</span><ChevronDown size={12} aria-hidden="true" /></>}>
    <ChatModelList models={models} value={value} onValueChange={next => {
      onValueChange(next)
      onOpenChange(false)
      root.current?.querySelector('button')?.focus({ preventScroll: true })
    }} />
  </Popover>
}
