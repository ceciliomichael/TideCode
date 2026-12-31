import { useLayoutEffect, useRef, useState } from 'react'

interface ChatScrollAnchor { turnId: string; label: string; offset: number }
export interface ChatScrollState { top: number; following: boolean; anchor?: ChatScrollAnchor }

/** Bottom-anchor each live layout before paint; manual jumps remain separate. */
export function useChatFollowScroll(hasMessages: boolean, saved?: ChatScrollState, onUserScroll?: () => void, visible = true, streaming = false, revision?: unknown, editing = false) {
  const scrollArea = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const engine = useRef<{ jump: () => void; pause: () => void; setStreaming: (running: boolean) => void; contentChanged: () => void } | null>(null)
  const streamingRef = useRef(streaming)
  const editingRef = useRef(editing)
  const [following, setFollowing] = useState(saved?.following ?? true)
  const [atLatest, setAtLatest] = useState(saved?.following ?? true)

  useLayoutEffect(() => {
    streamingRef.current = streaming
    editingRef.current = editing
    engine.current?.setStreaming(streaming)
    engine.current?.contentChanged()
  }, [streaming, revision, editing])

  useLayoutEffect(() => {
    const area = scrollArea.current
    const messages = content.current
    if (!visible || !area || !messages) return
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
    let follow = saved?.following ?? true
    let restoreTop = saved && !follow ? saved.top : undefined
    let restoreAnchor = saved && !follow && area.dataset.longHistory ? saved.anchor : undefined
    let restoreFrame = 0
    let running = streamingRef.current
    let paused = false
    let manual = false
    let frame = 0
    let ownScrollTop = -1
    let lastObservedTop = area.scrollTop
    let gestureActive = false
    const bottom = () => Math.max(0, area.scrollHeight - area.clientHeight)
    let lastBottom = bottom()
    let latest = bottom() - area.scrollTop <= 1
    let clampedToLatest = false
    setFollowing(follow)
    setAtLatest(latest)

    // Visibility is based on the measured viewport, not the follow intent.
    function syncLatest() {
      const next = bottom() - area!.scrollTop <= 1
      if (latest !== next) { latest = next; setAtLatest(next) }
      if (!next) clampedToLatest = false
      return next
    }

    // A wheel gesture usually moves only within the current row or one
    // adjacent row. Keep exact visible identity without scanning distant
    // content-visibility placeholders on every native scroll.
    let anchorRow: HTMLElement | undefined
    function remember() {
      if (!saved) return
      saved.following = follow
      if (restoreTop !== undefined || restoreAnchor) return
      saved.top = area!.scrollTop
      if (follow || !area!.dataset.longHistory) { saved.anchor = undefined; anchorRow = undefined; return }
      const top = area!.getBoundingClientRect().top
      let row: HTMLElement | undefined
      let rect: DOMRect | undefined
      const rows = messages!.children
      if (anchorRow?.parentElement === messages) {
        let candidate: HTMLElement | undefined = anchorRow
        for (let attempts = 0; candidate && attempts < 3; attempts++) {
          const bounds = candidate.getBoundingClientRect()
          if (bounds.bottom <= top) {
            candidate = candidate.nextElementSibling as HTMLElement | undefined
            continue
          }
          if (bounds.top > top && candidate.previousElementSibling) {
            const previous = candidate.previousElementSibling as HTMLElement
            if (previous.getBoundingClientRect().bottom > top) {
              candidate = previous
              continue
            }
          }
          row = candidate
          rect = bounds
          break
        }
      }
      if (!row) {
        let lo = 0, hi = rows.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (rows[mid].getBoundingClientRect().bottom <= top) lo = mid + 1
          else hi = mid
        }
        row = rows[lo] as HTMLElement | undefined
        rect = row?.getBoundingClientRect()
      }
      anchorRow = row
      const turnId = row?.dataset.turnId, label = row?.getAttribute('aria-label')
      saved.anchor = turnId && label && rect ? { turnId, label, offset: rect.top - top } : undefined
    }
    function cancelAnchorRestore() {
      restoreAnchor = undefined
      cancelAnimationFrame(restoreFrame)
      restoreFrame = 0
    }
    function restoreVisibleTurn(attempt = 0) {
      if (!restoreAnchor) return
      const target = messages!.querySelector<HTMLElement>(`[data-turn-id="${CSS.escape(restoreAnchor.turnId)}"][aria-label="${CSS.escape(restoreAnchor.label)}"]`)
      if (!target) { cancelAnchorRestore(); schedule(); return }
      restoreTop = undefined
      const rect = target.getBoundingClientRect()
      // Bring the row into the viewport first if its remembered offset is
      // deeper than the temporary content-visibility placeholder.
      const offset = Math.max(restoreAnchor.offset, 1 - rect.height)
      writeTop(area!.scrollTop + rect.top - area!.getBoundingClientRect().top - offset)
      if (attempt < 2) restoreFrame = requestAnimationFrame(() => restoreVisibleTurn(attempt + 1))
      else { cancelAnchorRestore(); remember(); schedule() }
    }
    function stopFrame() {
      cancelAnimationFrame(frame)
      frame = 0
    }
    function writeTop(top: number) {
      if (Math.abs(area!.scrollTop - top) >= .5) area!.scrollTop = top
      ownScrollTop = area!.scrollTop
      lastObservedTop = area!.scrollTop
      syncLatest()
      remember()
    }
    function writeBottom() {
      // scrollHeight/clientHeight round to whole CSS pixels; the native
      // scrollTop maximum may be fractional. Let Chromium clamp an overshoot
      // to the true edge rather than writing a rounded, earlier coordinate.
      writeTop(area!.scrollHeight)
    }
    function paintManualJump() {
      frame = 0
      if (!manual || !area) return
      const distance = bottom() - area.scrollTop
      if (reduceMotion.matches || distance <= 2) {
        manual = false
        writeBottom()
        return
      }
      writeTop(area.scrollTop + Math.max(1, distance * .26))
      frame = requestAnimationFrame(paintManualJump)
    }
    function schedule() {
      const edge = bottom()
      const shrank = edge < lastBottom - .5
      lastBottom = edge
      const restoredAtEdge = restoreTop !== undefined && restoreTop >= edge - 1
      if (restoreTop !== undefined && !restoreAnchor) {
        if (restoredAtEdge) writeBottom()
        else writeTop(restoreTop)
        if (edge >= restoreTop) restoreTop = undefined
        remember()
      }
      // A disclosure can shrink the scroll range enough to bring a detached
      // viewport naturally back to the actual bottom (including zero overflow).
      // Reattach there, but do not undo a deliberate upward scroll in an
      // unchanged layout or resume a stopped stream.
      if (syncLatest() && (shrank || edge === 0 || restoredAtEdge)) clampedToLatest = true
      if (!follow && !manual && !gestureActive && !editingRef.current && clampedToLatest) {
        follow = true
        restoreTop = undefined
        lastObservedTop = area!.scrollTop
        clampedToLatest = false
        remember()
        setFollowing(true)
      }
      // A following viewport stays anchored through layout changes, including
      // completed Thinking disclosures. Resize is not a manual scroll gesture.
      if (follow && !paused && !manual && !gestureActive && !editingRef.current) writeBottom()
      else if (manual && !frame) frame = requestAnimationFrame(paintManualJump)
      else if (paused && !running && follow && !editingRef.current && bottom() - area!.scrollTop > 24) {
        follow = false
        remember()
        setFollowing(false)
      }
    }
    function setFollow(next: boolean) {
      cancelAnchorRestore()
      const changed = follow !== next
      follow = next
      clampedToLatest = false
      restoreTop = undefined
      remember()
      if (changed) setFollowing(next)
      if (next) schedule()
      else { manual = false; stopFrame() }
    }
    function onScroll() {
      if (!area || !area.clientHeight) return
      syncLatest()
      const own = Math.abs(area.scrollTop - ownScrollTop) < 1 && Math.abs(area.scrollTop - lastObservedTop) < 1
      // A later user scroll back to the same coordinate is not our old write.
      ownScrollTop = -1
      if (own || restoreAnchor) return
      const edge = bottom()
      const resized = Math.abs(edge - lastBottom) >= 1
      // Browsers clamp scrollTop when expanded content collapses. That
      // negative delta must not detach the user from the latest reply.
      if (resized && (Math.abs(edge - area.scrollTop) < 1 || (follow && !gestureActive && !paused))) {
        lastObservedTop = area.scrollTop
        schedule()
        return
      }
      onUserScroll?.()
      const direction = area.scrollTop - lastObservedTop
      lastObservedTop = area.scrollTop
      if (direction < -.5 && (follow || manual || restoreTop !== undefined)) setFollow(false)
      else if (direction > .5 && edge - area.scrollTop <= 24 && (!follow || paused)) { paused = false; setFollow(true) }
      else remember()
    }
    function onWheel(event: WheelEvent) {
      const restoring = restoreTop !== undefined || Boolean(restoreAnchor)
      cancelAnchorRestore()
      if (event.deltaY !== 0 || event.deltaX !== 0) onUserScroll?.()
      if (event.deltaY < 0 && bottom() > 0 && (follow || manual || restoring)) setFollow(false)
      else if (event.deltaY > 0 && area && bottom() - area.scrollTop <= 24 && (!follow || paused)) { paused = false; setFollow(true) }
    }
    function startInteraction(event: PointerEvent) {
      if (!(event.target instanceof Element) || !area) return
      const bounds = area.getBoundingClientRect()
      const thumb = event.target.closest('[data-ss-scrollbar-thumb="vertical"]')
      const ownThumb = !!thumb && event.clientX >= bounds.right - 12 && event.clientX <= bounds.right + 2 && event.clientY >= bounds.top && event.clientY <= bounds.bottom
      if (area.contains(event.target) || ownThumb) {
        if (!running && follow && !ownThumb && bottom() - area.scrollTop <= 1 && event.target.closest('button[aria-expanded]')) paused = false
        cancelAnchorRestore()
        gestureActive = true; manual = false; stopFrame(); if (ownThumb) setFollow(false)
      }
    }
    function endInteraction() {
      if (!gestureActive) return
      gestureActive = false
      if (!editingRef.current && syncLatest()) clampedToLatest = true
      schedule()
    }
    function onKey(event: KeyboardEvent) {
      cancelAnchorRestore()
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) setFollow(false)
      else if (event.key === 'End') engine.current?.jump()
      else if (!running && follow && area && bottom() - area.scrollTop <= 1 &&
        ['Enter', ' '].includes(event.key) && event.target instanceof Element && event.target.closest('button[aria-expanded]')) paused = false
    }
    document.addEventListener('pointerdown', startInteraction, true)
    window.addEventListener('pointerup', endInteraction, true)
    window.addEventListener('pointercancel', endInteraction, true)
    area.addEventListener('keydown', onKey)
    const onDisclosureOpening = () => setFollow(false)
    area.addEventListener('tidecode:chat-disclosure-opening', onDisclosureOpening)
    area.addEventListener('tidecode:chat-content-layout', schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(messages)
    observer.observe(area)
    area.addEventListener('scroll', onScroll, { passive: true })
    area.addEventListener('wheel', onWheel, { passive: true })
    if (follow) writeBottom()
    engine.current = {
      jump() {
        // The latest explicit Jump supersedes any queued scroll event from
        // the preceding wheel or layout clamp. Future movement still detaches.
        lastObservedTop = area.scrollTop
        ownScrollTop = -1
        paused = false
        manual = true
        setFollow(true)
      },
      pause() { paused = true; manual = false; stopFrame(); setFollow(bottom() - area.scrollTop <= 24) },
      contentChanged: schedule,
      setStreaming(next) {
        if (running === next) return
        running = next
        if (next) {
          paused = false
          if (bottom() - area.scrollTop <= 24) setFollow(true)
          else schedule()
        } else {
          // Natural completion preserves the last edge; Stop has paused the anchor.
          manual = false
          stopFrame()
          if (follow && !paused) writeBottom()
        }
      },
    }
    if (restoreAnchor) restoreVisibleTurn()
    else schedule()
    return () => {
      document.removeEventListener('pointerdown', startInteraction, true)
      window.removeEventListener('pointerup', endInteraction, true)
      window.removeEventListener('pointercancel', endInteraction, true)
      area.removeEventListener('keydown', onKey)
      area.removeEventListener('tidecode:chat-disclosure-opening', onDisclosureOpening)
      area.removeEventListener('tidecode:chat-content-layout', schedule)
      observer.disconnect()
      area.removeEventListener('scroll', onScroll)
      area.removeEventListener('wheel', onWheel)
      stopFrame()
      cancelAnchorRestore()
      engine.current = null
    }
  }, [hasMessages, saved, onUserScroll, visible])

  return { scrollArea, content, following, atLatest, jumpToLatest: () => engine.current?.jump(), pauseFollow: () => engine.current?.pause() }
}
