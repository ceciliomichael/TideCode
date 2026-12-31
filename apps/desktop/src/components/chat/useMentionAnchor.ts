import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Project the trigger glyph, not the textarea box, into viewport coordinates.
 * The portal escapes panel clipping; all measurements are in layout CSS pixels. */
export function useMentionAnchor(input: RefObject<HTMLTextAreaElement | null>, marker: RefObject<HTMLSpanElement | null>,
  menu: RefObject<HTMLDivElement | null>, session: string | null, query: string | undefined, preferBelow: boolean) {
  const reposition = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const field = input.current, popup = menu.current
    if (!session || !field || !popup) return
    // Choose using available space for a normal list, not the provisional
    // height of "Finding items…" or the number of results for the next key.
    let side: 'above' | 'below' | undefined
    const place = () => {
      const trigger = marker.current
      if (!trigger) return
      const node = trigger.firstChild
      if (!node || !node.textContent?.length) return
      const mirror = trigger.parentElement
      if (mirror && mirror.scrollTop !== field.scrollTop) mirror.scrollTop = field.scrollTop
      const bounds = field.getBoundingClientRect(), range = document.createRange()
      range.setStart(node, 0); range.setEnd(node, 1)
      let anchor = range.getBoundingClientRect()
      if (anchor.bottom < bounds.top || anchor.top >= bounds.bottom) {
        const end = node.textContent.length
        range.setStart(node, end - 1); range.setEnd(node, end)
        anchor = range.getBoundingClientRect()
      }
      const edge = 6, gap = 5
      const width = Math.min(380, Math.max(260, bounds.width), document.documentElement.clientWidth - edge * 2)
      popup.style.width = Math.max(1, width) + 'px'
      const x = Math.max(edge, Math.min(anchor.left, document.documentElement.clientWidth - width - edge))
      const anchorTop = Math.max(bounds.top, Math.min(bounds.bottom, anchor.top))
      const anchorBottom = Math.max(bounds.top, Math.min(bounds.bottom, anchor.bottom))
      const vh = document.documentElement.clientHeight
      const below = Math.max(0, vh - anchorBottom - gap - edge), above = Math.max(0, anchorTop - edge - gap)
      const desired = Math.min(216, vh * .33) + 34
      side ??= preferBelow ? (below >= desired || below >= above ? 'below' : 'above') :
        (above >= desired || above >= below ? 'above' : 'below')
      popup.dataset.side = side
      popup.style.maxHeight = (side === 'below' ? below : above) + 'px'
      const y = side === 'below' ? anchorBottom + gap : anchorTop - gap - popup.getBoundingClientRect().height
      popup.style.left = x + 'px'; popup.style.top = Math.max(edge, y) + 'px'
    }
    reposition.current = place
    place()
    const observer = new ResizeObserver(place)
    observer.observe(field); observer.observe(popup)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { reposition.current = null; observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [input, marker, menu, session, preferBelow])
  useLayoutEffect(() => { reposition.current?.() }, [query])
}
