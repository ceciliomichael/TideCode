import '../configureAppRoot'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  approximateTokenCount,
  estimateModelContentTokens,
  estimateModelMessageContextUsage,
  estimateMessageContextUsage,
} from '../../src/lib/contextUsage'
import type { Message } from '../../src/types/chat'
import {
  calculateContextBudget,
  calculateModelMessagesBudget,
  calculateModelMessagesContextState,
  estimateModelMessagesTokens,
  resolveRetainedContextTokens,
  shouldCompactContext,
} from '../../electron/chat/shared/compaction/budget'
import { selectContextUsageMessages } from '../../electron/chat/shared/contextUsageProjection'
import { describeTools, stableStringify } from '../../electron/chat/cache/canonicalization'
import { applyPromptCacheBreakpoints } from '../../electron/chat/cache/providerPolicies'
import { MODEL_IMAGE_TOKEN_ALLOWANCE } from '../../src/lib/contextUsage'
import { DEFAULT_CONTEXT_COMPACTION_SETTINGS } from '../../src/lib/contextCompactionSettings'
import { estimateToolEnabledContextUsage, estimateToolSchemaTokens } from '../../electron/chat/shared/runtimeContextUsage'
import { createAgentToolBundle, createAgentToolSchemaSet } from '../../electron/chat/shared/tools'
import { withCanonicalToolModelOutputs } from '../../electron/chat/shared/toolReplay'
import { sortToolSet } from '../../electron/chat/shared/runtimeToolSet'
import { getStoredSettings } from '../../electron/settings/store'

test('schema-token caching distinguishes JavaScript and Python definitions', () => {
  for (const language of ['python', 'javascript', 'python'] as const) {
    const tools = applyPromptCacheBreakpoints(sortToolSet(createAgentToolSchemaSet('openai', language)), 'openai')
    const expected = approximateTokenCount(stableStringify(describeTools(tools)))
    assert.equal(estimateToolSchemaTokens('openai', language), expected)
  }
})

test('context usage estimation tolerates a workspace deleted before the estimate runs', async () => {
  const tempRootPath = await fs.mkdtemp(path.join(tmpdir(), 'tidecode-context-usage-missing-workspace-'))
  const deletedWorkspacePath = path.join(tempRootPath, 'deleted-project')

  try {
    await fs.mkdir(deletedWorkspacePath)
    await fs.rm(deletedWorkspacePath, { recursive: true })

    const usage = await estimateToolEnabledContextUsage({
      agentContextRootPath: deletedWorkspacePath,
      chatMode: 'agent',
      contextCompaction: DEFAULT_CONTEXT_COMPACTION_SETTINGS,
      messages: [],
      providerId: 'codex',
      terminalExecutionMode: 'sandbox',
    })

    assert.equal(usage.maxTokens, DEFAULT_CONTEXT_COMPACTION_SETTINGS.contextWindowTokens)
    assert.ok(usage.systemPromptTokens > 0)
  } finally {
    await fs.rm(tempRootPath, { force: true, recursive: true })
  }
})

test('context usage separates injected XML from chat history', async () => {
  const injectedContext = [
    '<hidden_user_context kind="chat_mode" state="agent">',
    '<chat_mode_context mode="agent">Agent mode instructions.</chat_mode_context>',
    '</hidden_user_context>',
  ].join('\n')
  const usage = await estimateToolEnabledContextUsage({
    agentContextRootPath: null,
    chatMode: 'agent',
    contextCompaction: DEFAULT_CONTEXT_COMPACTION_SETTINGS,
    messages: [{
      content: 'Please inspect this request.',
      hiddenUserContext: [{
        content: injectedContext,
        kind: 'chat_mode',
        state: 'agent',
      }],
      id: 'user-injection',
      role: 'user',
      timestamp: 1,
    }],
    modelId: 'test-model',
    providerId: 'codex',
    terminalExecutionMode: 'sandbox',
  })

  assert.ok(usage.injectionTokens > 0)
  assert.ok(usage.historyTokens > 0)
  assert.equal(
    usage.totalTokens,
    usage.systemPromptTokens
      + (usage.toolSchemaTokens ?? 0)
      + usage.historyTokens
      + usage.injectionTokens
      + usage.toolResultsTokens,
  )
})

test('workspace instructions are not counted as injection before a user message', async () => {
  const workspaceRootPath = await fs.mkdtemp(path.join(tmpdir(), 'tidecode-context-usage-empty-chat-'))

  try {
    await fs.writeFile(path.join(workspaceRootPath, 'AGENTS.md'), 'Follow these workspace rules.')
    const estimateInput = {
      agentContextRootPath: workspaceRootPath,
      chatMode: 'agent' as const,
      contextCompaction: DEFAULT_CONTEXT_COMPACTION_SETTINGS,
      modelId: 'test-model',
      providerId: 'codex' as const,
      terminalExecutionMode: 'sandbox' as const,
    }

    const emptyChatUsage = await estimateToolEnabledContextUsage({
      ...estimateInput,
      messages: [],
    })
    assert.equal(emptyChatUsage.injectionTokens, 0)

    const sentMessageUsage = await estimateToolEnabledContextUsage({
      ...estimateInput,
      messages: [{
        content: 'First message.',
        id: 'first-user-message',
        role: 'user',
        timestamp: 1,
      }],
    })
    assert.ok(sentMessageUsage.injectionTokens > 0)
  } finally {
    await fs.rm(workspaceRootPath, { force: true, recursive: true })
  }
})

test('cached lightweight tool-schema counts match runtime provider-visible schemas', async () => {
  const language = (await getStoredSettings()).aiToolLanguage
  for (const providerId of ['openai', 'anthropic'] as const) {
    const workspaceRootPath = process.cwd()
    const toolBundle = await createAgentToolBundle(
      { workspaceRootPath },
      { chatMode: 'agent', providerId, language },
    )

    try {
      const runtimeTools = applyPromptCacheBreakpoints(
        withCanonicalToolModelOutputs(sortToolSet(toolBundle.tools)),
        providerId,
      )
      const runtimeToolSchemaTokens = approximateTokenCount(
        stableStringify(describeTools(runtimeTools)),
      )
      const usage = await estimateToolEnabledContextUsage({
        agentContextRootPath: workspaceRootPath,
        chatMode: 'agent',
        contextCompaction: DEFAULT_CONTEXT_COMPACTION_SETTINGS,
        messages: [],
        modelId: 'test-model',
        providerId,
        terminalExecutionMode: 'sandbox',
      })

      assert.equal(usage.toolSchemaTokens, runtimeToolSchemaTokens, providerId)
    } finally {
      await toolBundle.codeModeExecutor.dispose()
    }
  }
})

test('Code Mode system and tool usage stays aligned across providers', async () => {
  const providerIds = ['codex', 'openai', 'google', 'anthropic', 'deepseek', 'mistral'] as const
  const estimates = await Promise.all(providerIds.map(async (providerId) => ({
    providerId,
    usage: await estimateToolEnabledContextUsage({
      agentContextRootPath: process.cwd(),
      chatMode: 'agent',
      contextCompaction: DEFAULT_CONTEXT_COMPACTION_SETTINGS,
      messages: [],
      modelId: 'test-model',
      providerId,
      terminalExecutionMode: 'sandbox',
    }),
  })))
  const tokenCounts = estimates.map(({ usage }) => usage.systemPromptTokens)
  const toolTokenCounts = estimates.map(({ usage }) => usage.toolSchemaTokens ?? 0)
  const minimum = Math.min(...tokenCounts)
  const maximum = Math.max(...tokenCounts)

  assert.ok(minimum > 0, JSON.stringify(estimates))
  assert.ok(maximum - minimum < 200, JSON.stringify(estimates))
  assert.ok(Math.min(...toolTokenCounts) > 2_000, JSON.stringify(estimates))
  assert.ok(Math.max(...toolTokenCounts) - Math.min(...toolTokenCounts) < 200, JSON.stringify(estimates))
})

test('context usage counts tool arguments and separates tool result tokens', () => {
  const messages: Message[] = [
    {
      content: 'Inspect the file',
      id: 'user',
      role: 'user',
      timestamp: 1,
    },
    {
      content: '',
      id: 'assistant',
      role: 'assistant',
      timestamp: 2,
      toolInvocations: [{
        argumentsText: '{"path":"src/app.ts"}',
        completedAt: 3,
        id: 'call-1',
        resultContent: 'contents',
        startedAt: 2,
        state: 'completed',
        toolName: 'read',
      }],
    },
    {
      content: 'tool result body',
      id: 'tool',
      role: 'tool',
      timestamp: 3,
      toolCallId: 'call-1',
    },
  ]

  const usage = estimateMessageContextUsage(messages)
  assert.ok(usage.historyTokens > 0)
  assert.ok(usage.toolResultsTokens > 0)
  assert.equal(usage.totalTokens, usage.historyTokens + usage.toolResultsTokens)
})

test('automatic compaction uses the same model-content token estimate as the context indicator', () => {
  const messages = [
    { role: 'user', content: 'A'.repeat(8_000) },
    {
      role: 'tool',
      content: [{
        output: { type: 'text', value: 'B'.repeat(12_000) },
        toolCallId: 'call-1',
        toolName: 'read_file',
        type: 'tool-result',
      }],
    },
  ] as const

  assert.equal(
    estimateModelMessagesTokens(messages),
    estimateModelMessageContextUsage(messages).totalTokens,
  )
})

test('live context usage and automatic compaction share one calculated state', () => {
  const messages = [
    {
      role: 'user',
      content: 'H'.repeat(120_000)
        + '\n\n<hidden_user_context kind="execution_mode" state="sandbox">Execution mode instructions.</hidden_user_context>',
    },
    {
      role: 'tool',
      content: [{
        output: { type: 'text', value: 'T'.repeat(500_000) },
        toolCallId: 'call-live',
        toolName: 'read_file',
        type: 'tool-result',
      }],
    },
  ] as const
  const state = calculateModelMessagesContextState({
    contextWindowTokens: 200_000,
    messages,
    systemPromptTokens: 4_300,
    toolSchemaTokens: 700,
    triggerRatio: 0.8,
  })

  assert.equal(state.usage.maxTokens, state.budget.contextWindowTokens)
  assert.equal(state.usage.systemPromptTokens, 4_300)
  assert.equal(state.usage.toolSchemaTokens, 700)
  assert.equal(state.usage.totalTokens, state.budget.totalTokens)
  assert.equal(
    state.usage.totalTokens,
    state.usage.systemPromptTokens
      + (state.usage.toolSchemaTokens ?? 0)
      + state.usage.historyTokens
      + state.usage.injectionTokens
      + state.usage.toolResultsTokens,
  )
  assert.ok(state.usage.toolResultsTokens > 0)
  assert.ok(state.usage.injectionTokens > 0)
  assert.equal(shouldCompactContext(state.budget), state.usage.totalTokens >= 160_000)
})

test('model context usage treats base64 image bytes as image input instead of text tokens', () => {
  const smallPayloadMessages = [{
    role: 'user',
    content: [{
      image: `data:image/png;base64,${'A'.repeat(128)}`,
      mediaType: 'image/png',
      type: 'image',
    }],
  }] as const
  const largePayloadMessages = [{
    role: 'user',
    content: [{
      image: `data:image/png;base64,${'A'.repeat(1_000_000)}`,
      mediaType: 'image/png',
      type: 'image',
    }],
  }] as const

  const smallUsage = estimateModelMessageContextUsage(smallPayloadMessages)
  const largeUsage = estimateModelMessageContextUsage(largePayloadMessages)

  assert.equal(largeUsage.totalTokens, smallUsage.totalTokens)
  assert.ok(largeUsage.totalTokens >= MODEL_IMAGE_TOKEN_ALLOWANCE)
  assert.ok(largeUsage.totalTokens < MODEL_IMAGE_TOKEN_ALLOWANCE + 100)
})

test('model context usage also bounds images returned by tools as file parts', () => {
  const createMessages = (size: number) => [{
    role: 'tool',
    content: [{
      output: {
        type: 'content',
        value: [{
          type: 'file',
          data: { type: 'data', data: new Uint8Array(size) },
          mediaType: 'image/png',
        }],
      },
      toolCallId: 'read-image',
      toolName: 'read',
      type: 'tool-result',
    }],
  }] as const

  assert.equal(
    estimateModelMessageContextUsage(createMessages(1_000_000)).totalTokens,
    estimateModelMessageContextUsage(createMessages(10)).totalTokens,
  )
})

test('context usage separates tool results embedded by cross-provider migration', () => {
  const messages = [{
    role: 'user',
    content: [
      'Continue the task.',
      '',
      'Previous tool exchange from another provider:',
      'Tool: read',
      'Arguments:',
      '{"path":"src/app.ts"}',
      'Result:',
      'export const answer = 42'.repeat(200),
    ].join('\n'),
  }] as const

  const usage = estimateModelMessageContextUsage(messages)
  assert.ok(usage.historyTokens > 0)
  assert.ok(usage.toolResultsTokens > 0)
  assert.ok(usage.toolResultsTokens > usage.historyTokens)
  assert.equal(usage.totalTokens, estimateModelContentTokens(messages[0].content))
})

test('ordinary user text mentioning tool results remains chat history', () => {
  const messages = [{
    role: 'user',
    content: 'Why does the context indicator show Tool results as zero?',
  }] as const

  const usage = estimateModelMessageContextUsage(messages)
  assert.equal(usage.toolResultsTokens, 0)
  assert.equal(usage.historyTokens, usage.totalTokens)
})

test('the compaction budget triggers at the configured context percentage', () => {
  const messages = [
    { role: 'user', content: 'U'.repeat(96_000) },
    {
      role: 'assistant',
      content: [{
        input: { path: 'package.json' },
        toolCallId: 'call-1',
        toolName: 'read_file',
        type: 'tool-call',
      }],
    },
    {
      role: 'tool',
      content: [{
        output: { type: 'text', value: 'T'.repeat(528_000) },
        toolCallId: 'call-1',
        toolName: 'read_file',
        type: 'tool-result',
      }],
    },
  ] as const

  const budget = calculateModelMessagesBudget({
    contextWindowTokens: 200_000,
    messages,
    systemPromptTokens: 5_700,
    toolSchemaTokens: 0,
    triggerRatio: 0.8,
  })

  assert.equal(budget.triggerTokens, 160_000)
  assert.ok(budget.totalTokens >= budget.triggerTokens)
  assert.equal(shouldCompactContext(budget), true)
})

test('automatic compaction trigger matches the full-window percentage shown by the indicator', () => {
  const below = calculateContextBudget({
    contextWindowTokens: 200_000,
    messageTokens: 155_699,
    systemPromptTokens: 4_300,
    toolSchemaTokens: 0,
    triggerRatio: 0.8,
  })
  const atTrigger = calculateContextBudget({
    contextWindowTokens: 200_000,
    messageTokens: 155_700,
    systemPromptTokens: 4_300,
    toolSchemaTokens: 0,
    triggerRatio: 0.8,
  })

  assert.equal(below.totalTokens, 159_999)
  assert.equal(atTrigger.totalTokens, 160_000)
  assert.equal(below.triggerTokens, 160_000)
  assert.equal(atTrigger.triggerTokens, 160_000)
  assert.equal(shouldCompactContext(below), false)
  assert.equal(shouldCompactContext(atTrigger), true)
})

test('retained context is capped by the safe history budget for small context windows', () => {
  const budget = calculateContextBudget({
    contextWindowTokens: 16_000,
    messageTokens: 8_000,
    systemPromptTokens: 1_000,
    toolSchemaTokens: 500,
    triggerRatio: 0.8,
  })

  assert.equal(resolveRetainedContextTokens(100_000, budget), budget.targetHistoryTokens)
})

test('context usage follows the provider replay instead of stale raw tool entries', () => {
  const canonicalMessages = [
    { content: 'Earlier conversation'.repeat(4_000), role: 'user' },
  ] as const
  const liveMessages = [
    ...canonicalMessages,
    { content: 'Run the terminal command.', role: 'user' },
    {
      content: [{ type: 'tool-call', input: { command: 'npm test' }, toolCallId: 'call-1', toolName: 'execute_terminal' }],
      role: 'assistant',
    },
    {
      content: [{
        output: { type: 'text', value: 'terminal output '.repeat(4_000) },
        toolCallId: 'call-1',
        toolName: 'execute_terminal',
        type: 'tool-result',
      }],
      role: 'tool',
    },
    { content: 'The command completed.', role: 'assistant' },
  ] as const

  const selected = selectContextUsageMessages({
    canonicalMessages,
    fallbackMessages: liveMessages,
    isCompacted: false,
  })

  assert.deepEqual(selected, [...canonicalMessages])
  assert.equal(
    estimateModelMessageContextUsage(selected).totalTokens,
    estimateModelMessageContextUsage(canonicalMessages).totalTokens,
  )
})

test('context usage honors a compacted canonical projection even when raw history is larger', () => {
  const compactedMessages = [
    { content: 'The verified continuation context is retained here.', role: 'assistant' },
  ] as const
  const rawMessages = [
    ...compactedMessages,
    { content: 'Raw historical tool output '.repeat(10_000), role: 'tool' },
  ] as const

  const selected = selectContextUsageMessages({
    canonicalMessages: compactedMessages,
    fallbackMessages: rawMessages,
    isCompacted: true,
  })

  assert.equal(selected.length, compactedMessages.length)
})
