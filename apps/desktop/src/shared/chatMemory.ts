import type { ChatMessage } from '../components/chat/ChatMessages'

export const inactiveHistoryBudget = 8 * 1024 * 1024

// Chat records are immutable React state. Count retained strings and object
// overhead without allocating a second JSON copy on every streamed delta.
// Weak keys never keep closed messages or tool payloads alive.
const sizes = new WeakMap<object, number>()
function retainedBytes(value: unknown): number {
  if (typeof value === 'string') return 24 + value.length * 2
  if (!value || typeof value !== 'object') return 8
  const cached = sizes.get(value)
  if (cached !== undefined) return cached
  let bytes = 64
  if (Array.isArray(value)) {
    bytes += value.length * 8
    for (const item of value) bytes += retainedBytes(item)
  } else {
    for (const [key,item] of Object.entries(value)) bytes += 24 + key.length * 2 + retainedBytes(item)
  }
  sizes.set(value, bytes)
  return bytes
}
export function chatHistoryBytes(messages: readonly ChatMessage[]): number {
  return 16 * 1024 + retainedBytes(messages)
}
