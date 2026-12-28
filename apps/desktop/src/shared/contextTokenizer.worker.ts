import { countTokens, createIncrementalCounter } from 'gpt-tokenizer/encoding/o200k_base'
import type { AiTextMessage } from './ai'

// o200k_base is a local approximation for the current OpenAI family; Responses
// framing and private reasoning are not described by the public tokenizer.
const options = { disallowedSpecial: new Set<string>() }
const tail = createIncrementalCounter(options)
let knownSystem = 0, systemSource = ''
let scope = ''
let cached: { message: AiTextMessage; tokens: number }[] = []
let tailIndex = -1

self.onmessage = (event: MessageEvent<{ key: string; messages: AiTextMessage[]; systemText: string }>) => {
  const { key, messages, systemText } = event.data
  if (systemSource !== systemText) { systemSource = systemText; knownSystem = countTokens(systemText, options) }
  if (scope !== key) { scope = key; cached = []; tail.reset(); tailIndex = -1 }
  let used = messages.length ? 3 : 0
  const next: typeof cached = []
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index], previous = cached[index]
    let tokens: number
    if (previous?.message.role === message.role && previous.message.content === message.content) tokens = previous.tokens
    else if (index === messages.length - 1) {
      if (tailIndex !== index) tail.reset()
      tailIndex = index
      tokens = tail.update(message.content)
    } else tokens = countTokens(message.content, options)
    // Small framing allowance, not an assertion about exact server encoding.
    used += tokens + 4
    next.push({ message, tokens })
  }
  cached = next
  self.postMessage({ key, used, system: knownSystem })
}
