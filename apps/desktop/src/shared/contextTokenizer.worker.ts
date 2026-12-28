import { countTokens, createIncrementalCounter } from 'gpt-tokenizer/encoding/o200k_base'
import { codeModePrompt, execDescription, execInputSchema } from './codeModePrompt'
import type { AiTextMessage } from './ai'

// o200k_base is a local approximation for the current OpenAI family; Responses
// framing and private reasoning are not described by the public tokenizer.
const options = { disallowedSpecial: new Set<string>() }
// Initialize the encoding while the composer is idle, before Send.
countTokens('TideCode', options)
const tail = createIncrementalCounter(options)
const system = JSON.stringify({system:codeModePrompt,tools:[{name:'exec',description:execDescription,parameters:execInputSchema}]})
const encoder = new TextEncoder()
const knownSystem = countTokens(system,options), customSystem = encoder.encode(system).length
let scope = ''
let cached: { message: AiTextMessage; tokens: number }[] = []
let tailIndex = -1

self.onmessage = (event: MessageEvent<{ key: string; messages: AiTextMessage[]; custom: boolean }>) => {
  const { key, messages, custom } = event.data
  if (scope !== key) { scope = key; cached = []; tail.reset(); tailIndex = -1 }
  let used = messages.length ? 3 : 0
  const next: typeof cached = []
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index], previous = cached[index]
    let tokens: number
    if (previous?.message.role === message.role && previous.message.content === message.content) tokens = previous.tokens
    else if (custom) tokens = encoder.encode(message.content).length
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
  self.postMessage({ key, used, system: custom ? customSystem : knownSystem })
}
