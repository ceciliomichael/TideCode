import { useLayoutEffect, useRef, type RefObject } from 'react'
import styles from './WorkspaceShell.module.css'

interface SidebarResizeHandleProps {
  panel: RefObject<HTMLElement | null>
  reverse?: boolean
  label?: string
  controlsId: string
  minWidth: number
  maxBaseWidth?: number
  disabled: boolean
  onResize: (width: number) => void
  previewTarget: RefObject<HTMLElement | null>
  previewProperty: string
}

function maximumWidth(minWidth: number, maxBaseWidth = minWidth) {
  return Math.max(minWidth, Math.min(maxBaseWidth + window.innerWidth * 0.12, window.innerWidth - 360))
}

export function SidebarResizeHandle({
  panel, controlsId, minWidth, maxBaseWidth = minWidth, disabled, onResize, previewTarget, previewProperty, reverse = false, label = 'Resize sidebar',
}: SidebarResizeHandleProps) {
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    pointerId: number; startX: number; startWidth: number; width?: number
    target: HTMLElement; frame?: number
  } | null>(null)

  // Preview geometry is transient DOM state, not application/workspace state.
  // Dispose pending frames even if a panel is closed or the view changes mid-drag.
  useLayoutEffect(() => () => {
    const current = drag.current
    if (!current) return
    drag.current = null
    if (current.frame !== undefined) cancelAnimationFrame(current.frame)
    current.target.style.removeProperty(previewProperty)
    handle.current?.removeAttribute('data-dragging')
  }, [disabled, previewProperty])

  useLayoutEffect(() => {
    const element = handle.current
    const sidebar = panel.current
    if (!element || !sidebar || disabled) return

    // Keep accessibility values current without rendering React on window resize.
    function updateWidth(width: number) {
      const value = String(Math.round(width))
      if (element!.getAttribute('aria-valuenow') !== value) element!.setAttribute('aria-valuenow', value)
    }
    function sync() {
      element!.setAttribute('aria-valuemax', String(Math.round((reverse ? Math.max(minWidth, window.innerWidth * 0.5) : maximumWidth(minWidth, maxBaseWidth)))))
      updateWidth(sidebar!.getBoundingClientRect().width)
    }
    sync()
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.borderBoxSize[0]?.inlineSize
      if (width !== undefined) updateWidth(width)
    })
    observer.observe(sidebar)
    window.addEventListener('resize', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [panel, minWidth, maxBaseWidth, disabled, reverse])

  function clampWidth(width: number) {
    return Math.max(minWidth, Math.min(width, (reverse ? Math.max(minWidth, window.innerWidth * 0.5) : maximumWidth(minWidth, maxBaseWidth))))
  }

  function finish(pointerId: number, finalX?: number) {
    const current = drag.current
    if (current?.pointerId !== pointerId) return
    if (finalX !== undefined && (current.width !== undefined || finalX !== current.startX)) {
      current.width = clampWidth(current.startWidth + (finalX - current.startX) * (reverse ? -1 : 1))
    }
    drag.current = null
    if (current.frame !== undefined) cancelAnimationFrame(current.frame)
    handle.current?.removeAttribute('data-dragging')
    if (current.width !== undefined) onResize(current.width)
    current.target.style.removeProperty(previewProperty)
  }

  return (
    <div
      ref={handle}
      className={styles.resizeHandle}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-controls={controlsId}
      aria-valuemin={minWidth}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0 || !panel.current || !previewTarget.current || drag.current) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: panel.current.getBoundingClientRect().width,
          target: previewTarget.current,
        }
        event.currentTarget.setAttribute('data-dragging', 'true')
      }}
      onPointerMove={(event) => {
        const current = drag.current
        if (disabled || !current || current.pointerId !== event.pointerId) return
        current.width = clampWidth(current.startWidth + (event.clientX - current.startX) * (reverse ? -1 : 1))
        if (current.frame !== undefined) return
        current.frame = requestAnimationFrame(() => {
          current.frame = undefined
          if (drag.current !== current || current.width === undefined) return
          current.target.style.setProperty(previewProperty, current.width + 'px')
        })
      }}
      onPointerUp={(event) => finish(event.pointerId, event.clientX)}
      onPointerCancel={(event) => finish(event.pointerId)}
      onLostPointerCapture={(event) => finish(event.pointerId)}
      onKeyDown={(event) => {
        if (disabled || !panel.current) return
        const width = panel.current.getBoundingClientRect().width
        const step = window.innerWidth / 100
        let next: number
        if (event.key === 'Home') next = minWidth
        else if (event.key === 'End') next = (reverse ? Math.max(minWidth, window.innerWidth * 0.5) : maximumWidth(minWidth, maxBaseWidth))
        else if (event.key === 'ArrowLeft') next = width + (reverse ? step : -step)
        else if (event.key === 'ArrowRight') next = width + (reverse ? -step : step)
        else return
        event.preventDefault()
        onResize(clampWidth(next))
      }}
    />
  )
}
