import { useEffect, useRef } from 'react'
import styles from './TerminalPanel.module.css'

export interface TerminalHeightControls {
  height: number
  minimum: number
  maximum: number
  onHeight: (height: number) => void
}

export function TerminalResizeHandle({ controlsId, height, minimum, maximum, onHeight }: TerminalHeightControls & { controlsId: string }) {
  const drag = useRef<{ id: number; y: number; start: number; latest: number; moved: boolean }>(null)
  const frame = useRef(0)
  const fixed = maximum <= minimum

  useEffect(() => () => { if (frame.current) window.cancelAnimationFrame(frame.current) }, [])

  function clamp(value: number) { return Math.max(minimum, Math.min(maximum, Math.round(value))) }

  function finish(id: number) {
    const current = drag.current
    if (current?.id !== id) return
    drag.current = null
    if (frame.current) window.cancelAnimationFrame(frame.current)
    frame.current = 0
    if (current.moved) onHeight(clamp(current.latest))
  }

  return <div className={styles.resizeGrip} role="separator" aria-orientation="horizontal" aria-label="Resize terminal"
    aria-controls={controlsId} aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={height}
    aria-disabled={fixed || undefined} tabIndex={fixed ? -1 : 0}
    onPointerDown={event => {
      if (fixed || event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, y: event.clientY, start: height, latest: height, moved: false }
    }}
    onPointerMove={event => {
      const current = drag.current
      if (!current || current.id !== event.pointerId) return
      const next = clamp(current.start + current.y - event.clientY)
      if (next === current.latest) return
      current.latest = next
      current.moved = true
      if (!frame.current) frame.current = window.requestAnimationFrame(() => {
        frame.current = 0
        onHeight(current.latest)
      })
    }}
    onPointerUp={event => finish(event.pointerId)}
    onPointerCancel={event => finish(event.pointerId)}
    onLostPointerCapture={event => finish(event.pointerId)}
    onKeyDown={event => {
      if (fixed || event.ctrlKey || event.altKey || event.metaKey) return
      let next: number
      if (event.key === 'ArrowUp') next = height + 16
      else if (event.key === 'ArrowDown') next = height - 16
      else if (event.key === 'Home') next = minimum
      else if (event.key === 'End') next = maximum
      else return
      event.preventDefault()
      onHeight(clamp(next))
    }} />
}
