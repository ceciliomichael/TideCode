import { jsonSchema, tool, type ModelMessage } from 'ai'
import type { AiRunEvent, AiRunRequest } from '../../../src/shared/ai.ts'
import { codeModePrompt, execDescription, execInputSchema } from '../../../src/shared/codeModePrompt.ts'
import { executeCodeMode } from './executor.ts'
import { DeferredOperation } from './approval.ts'
import type { CodeModeDispatch, RuntimeDiscovery } from './registry.ts'

export const codeModeTools = { exec: tool({ description: execDescription, inputSchema: jsonSchema<{code: string}>({ ...execInputSchema, required: [...execInputSchema.required] }) }) }
export type Usage = { inputTokens: number; outputTokens: number }
type ToolCall = { toolCallId: string; toolName: string; input: unknown; invalid?: boolean; providerExecuted?: boolean }
type StepOutcome = { messages: ModelMessage[]; calls: ToolCall[]; finishReason: string }
export interface CodeModeStep {
  messages: ModelMessage[]
  maxOutputTokens: number
  admit: (serialized: string) => Promise<void>
  complete: (outcome: StepOutcome) => void
}
type Stream = (request: AiRunRequest, signal: AbortSignal, emit: (event: AiRunEvent) => void, step: CodeModeStep) => Promise<Usage | undefined>

export class ContextLimitError extends Error {
  constructor(limit: number) { super('The ' + limit.toLocaleString('en-US') + '-token context limit was reached. Start a shorter conversation. No history was truncated.') }
}

export async function estimateContext(serialized: string, custom: boolean) {
  return custom ? Buffer.byteLength(serialized) : (await import('gpt-tokenizer/encoding/o200k_base')).countTokens(serialized, { disallowedSpecial: new Set<string>() })
}

export async function runCodeMode(request: AiRunRequest, contextWindow: number, custom: boolean, signal: AbortSignal,
  emit: (event: AiRunEvent) => void, dispatch: CodeModeDispatch, stream: Stream,
  saveStep?: (messages: ModelMessage[]) => Promise<void>, runtime?:RuntimeDiscovery,
) {
  // The provider adapters check the actual serialized payload immediately
  // before transmission. This estimate is deliberately conservative.
  const maxOutputTokens = Math.min(4096, Math.max(256, Math.floor(contextWindow / 5)))
  const margin = custom ? 128 : 256
  const maxInput = contextWindow - maxOutputTokens - margin
  const messages: ModelMessage[] = [...(request.codeModeHistory ?? request.messages)]
  const seen = new Set<string>()
  const steps: ModelMessage[] = []
  let usage: Usage | undefined
  let totalCalls = 0
  const admit = async (body: string) => {
    signal.throwIfAborted()
    const usedTokens = await estimateContext(body, custom)
    const serialized = JSON.parse(body) as Record<string, unknown>
    const system = { instructions: serialized.instructions,
      messages: Array.isArray(serialized.messages) ? serialized.messages.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined,
      input: Array.isArray(serialized.input) ? serialized.input.filter(message => message?.role === 'system' || message?.role === 'developer') : undefined, tools: serialized.tools }
    const systemTokens = Math.min(usedTokens, await estimateContext(JSON.stringify(system), custom))
    emit({ id: request.id, type: 'context', estimate: { usedTokens, systemTokens, conversationTokens: usedTokens - systemTokens, contextWindowTokens: contextWindow } })
    if (usedTokens > maxInput) throw new ContextLimitError(contextWindow)
  }
  for (let stepNumber = 0; stepNumber < 12; stepNumber++) {
    signal.throwIfAborted()
    let outcome: StepOutcome | undefined
    usage = await stream({ ...request, system: codeModePrompt }, signal, emit, {
      messages, maxOutputTokens, admit, complete: result => { outcome = result },
    })
    signal.throwIfAborted()
    if (!outcome) throw new Error('The provider did not complete its response.')
    const { calls, messages: response, finishReason } = outcome
    if (!calls.length) {
      if (finishReason !== 'stop') throw new Error('The provider stopped before completing the response.')
      steps.push(...response)
      if (seen.size) await saveStep?.(steps)
      return usage
    }
    // Never execute a partial stream, unknown provider-owned function, or
    // duplicate call. Only completed structured exec calls reach the runtime.
    if (finishReason !== 'tool-calls' || totalCalls + calls.length > 16 ||
        calls.some(call => call.invalid || call.providerExecuted || call.toolName !== 'exec' || !call.toolCallId ||
          !call.input || typeof call.input !== 'object' || Array.isArray(call.input) || Object.keys(call.input).length !== 1 ||
          !('code' in call.input) || typeof call.input.code !== 'string' || seen.has(call.toolCallId)) ||
        new Set(calls.map(call => call.toolCallId)).size !== calls.length) {
      throw new Error('The provider returned an incomplete or invalid Code Mode call. No operation ran.')
    }
    totalCalls += calls.length
    // The provider finished the tool-call step, but the overall run is still working.
    emit({ id: request.id, type: 'working' })
    const results = []
    for (const call of calls) {
      signal.throwIfAborted()
      seen.add(call.toolCallId)
      const outcome = await executeCodeMode((call.input as { code: string }).code, dispatch, signal)
      const actual=outcome instanceof DeferredOperation?await outcome.complete(signal):outcome
      const value=runtime&&stepNumber===0?{result:actual,runtime:runtime.info}:actual
      results.push({ type: 'tool-result' as const, toolCallId: call.toolCallId, toolName: 'exec', output: { type: 'text' as const, value: JSON.stringify(value) } })
    }
    const toolMessage: ModelMessage = { role: 'tool', content: results }
    messages.push(...response, toolMessage)
    steps.push(...response, toolMessage)
    await saveStep?.(steps)
    runtime?.delivered()
  }
  throw new Error('Code Mode reached its continuation limit.')
}
