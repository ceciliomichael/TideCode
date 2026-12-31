/** Idle resources share one deadline queue. Active resources never enter it. */
export const tabIdleMilliseconds = 5 * 60_000
export const tabSurfaceBudget = 32 * 1024 * 1024
export const tabImageBudget = 48 * 1024 * 1024

type IdleEntry = { scope: TabRetentionScope; key: string; expires: number; bytes: number; dispose: () => void }

const pending = new Set<IdleEntry>()
let timeout: ReturnType<typeof setTimeout> | undefined
let running = false
let wakeAt = Infinity
let wakeListeners = false

function resumeClock() {
  // Timers can be throttled while a window is unfocused or asleep. Recheck
  // real deadlines immediately when the renderer wakes, without polling.
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  if (timeout !== undefined) clearTimeout(timeout)
  timeout = undefined
  wakeAt = Infinity
  sweep()
}

function schedule() {
  if (running) return
  if (typeof window !== 'undefined' && Boolean(pending.size) !== wakeListeners) {
    wakeListeners = Boolean(pending.size)
    if (wakeListeners) {
      window.addEventListener('focus', resumeClock)
      document.addEventListener('visibilitychange', resumeClock)
    } else {
      window.removeEventListener('focus', resumeClock)
      document.removeEventListener('visibilitychange', resumeClock)
    }
  }
  let earliest = Infinity
  for (const entry of pending) earliest = Math.min(earliest, entry.expires)
  if (earliest === wakeAt) return
  if (timeout !== undefined) clearTimeout(timeout)
  timeout = undefined
  wakeAt = earliest
  if (earliest !== Infinity) timeout = setTimeout(sweep, Math.max(0, earliest - Date.now()))
}

function sweep() {
  timeout = undefined
  wakeAt = Infinity
  running = true
  const now = Date.now()
  for (const entry of Array.from(pending)) if (entry.expires <= now) entry.scope.expire(entry)
  running = false
  schedule()
}

/** One owner and byte budget; all owners use the same timer. Inactive entry
 * deadlines are never refreshed by rerenders, disk reads, or weight changes. */
export class TabRetentionScope {
  private entries = new Map<string, IdleEntry>()
  private protectedKey?: string
  private readonly budget: number
  constructor(budget: number) { this.budget = budget }

  protect(key?: string) { this.protectedKey = key }

  idle(key: string, bytes: number, dispose: () => void) {
    let entry = this.entries.get(key)
    if (entry) {
      entry.bytes = Math.max(0, bytes)
      entry.dispose = dispose
    } else {
      entry = { scope: this, key, expires: Date.now() + tabIdleMilliseconds, bytes: Math.max(0, bytes), dispose }
      this.entries.set(key, entry)
      pending.add(entry)
    }
    let used = 0
    for (const value of this.entries.values()) used += value.bytes
    for (const value of Array.from(this.entries.values())) {
      if (used <= this.budget) break
      if (value.key === this.protectedKey) continue
      used -= value.bytes
      this.expire(value)
    }
    schedule()
  }

  cancel(key: string) {
    const entry = this.entries.get(key)
    if (!entry) return
    pending.delete(entry)
    this.entries.delete(key)
    schedule()
  }

  valid(key: string) {
    const entry = this.entries.get(key)
    if (entry && entry.expires <= Date.now()) {
      this.expire(entry)
      return false
    }
    return true
  }

  expire(entry: IdleEntry) {
    if (this.entries.get(entry.key) !== entry) return
    this.cancel(entry.key)
    entry.dispose()
  }

  clear() {
    for (const entry of this.entries.values()) pending.delete(entry)
    this.entries.clear()
    schedule()
  }
}
