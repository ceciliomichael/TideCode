import { useId, useRef } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Input } from '../../ui/components/input/Input'
import compactField from '../../../shared/CompactField.module.css'
import styles from './SettingsForm.module.css'

interface CompactNumberFieldProps {
  label: string
  accessibleLabel?: string
  value: string
  min: number
  max?: number
  placeholder?: string
  onValueChange: (value: string) => void
}

export function CompactNumberField({ label, accessibleLabel = label, value, min, max, placeholder, onValueChange }: CompactNumberFieldProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  function step(direction: 1 | -1) {
    const field = input.current
    if (!field || field.matches(':disabled')) return
    const current = field.value === '' ? min - 1 : Number(field.value)
    if (!Number.isSafeInteger(current)) return
    const next = Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, current + direction))
    if (Number.isSafeInteger(next)) onValueChange(String(next))
  }
  return <div className={styles.numberField}>
    <label htmlFor={id}>{label}</label>
    <span className={styles.numberControl}>
      <Input ref={input} id={id} aria-label={accessibleLabel} type="text" inputMode="numeric" pattern="[0-9]*"
        role="spinbutton" aria-valuemin={min} aria-valuemax={max} aria-valuenow={value !== '' && Number.isSafeInteger(Number(value)) ? Number(value) : undefined}
        variant="outline" className={compactField.field} placeholder={placeholder} value={value}
        onKeyDown={event => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            step(event.key === 'ArrowUp' ? 1 : -1)
          } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !/^[0-9]$/.test(event.key)) {
            event.preventDefault()
          }
        }}
        onValueChange={next => { if (/^[0-9]*$/.test(next)) onValueChange(next) }} />
      <span className={styles.numberStepper} data-number-stepper>
        <button type="button" aria-label={'Increase ' + accessibleLabel.toLowerCase()} onPointerDown={event => event.preventDefault()} onClick={() => step(1)}><ChevronUp size={11} /></button>
        <button type="button" aria-label={'Decrease ' + accessibleLabel.toLowerCase()} onPointerDown={event => event.preventDefault()} onClick={() => step(-1)}><ChevronDown size={11} /></button>
      </span>
    </span>
  </div>
}
