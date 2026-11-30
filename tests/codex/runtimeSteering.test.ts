import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSameTurnSteerModelMessages,
  createSameTurnSteerMessages,
  hasCompletedToolBoundary,
} from '../../electron/chat/shared/runtimeSteering'
import type { StartChatStreamInput } from '../../src/types/chat'

const startInput: StartChatStreamInput = {
  agentContextRootPath: 'C:\\workspace',
  chatMode: 'agent',
  contextCompaction: {
    contextWindowTokens: 128_000,
    retainedContextTokens: 10_000,
    triggerPercent: 80,
  },
  conversationId: 'conversation-1',
  messages: [],
  modelId: 'test-model',
  providerId: 'custom:test',
  reasoningEffort: 'none',
  terminalExecutionMode: 'sandbox',
}

test('steering opens only after a completed tool-result boundary', () => {
  assert.equal(hasCompletedToolBoundary([]), false)
  assert.equal(hasCompletedToolBoundary([{ toolResults: [] }]), false)
  assert.equal(hasCompletedToolBoundary([{ toolResults: [{}] }]), true)
})

test('steer messages carry hidden continuation guidance without changing visible user text', () => {
  const messages = createSameTurnSteerMessages([
    {
      content: 'first [[read_file:src/login.ts]]',
      id: 'steer-1',
      mentionPathMap: { 'login.ts': 'read_file:src/login.ts' },
      timestamp: 10,
    },
    { content: 'second steer', id: 'steer-2', timestamp: 11 },
  ], startInput)

  assert.deepEqual(messages.map((message) => message.id), ['steer-1', 'steer-2'])
  assert.deepEqual(messages.map((message) => message.content), [
    'first [[read_file:src/login.ts]]',
    'second steer',
  ])
  assert.equal(messages.every((message) => message.role === 'user'), true)
  assert.equal(messages.every((message) => message.userMessageKind === 'steer'), true)
  assert.equal(messages.every((message) => message.runCheckpoint === undefined), true)
  assert.equal(messages.every((message) => message.hiddenUserContext?.length === 1), true)
  assert.deepEqual(messages[0]?.mentionPathMap, { 'login.ts': 'read_file:src/login.ts' })

  const modelMessages = buildSameTurnSteerModelMessages(messages, {})
  assert.deepEqual(modelMessages.map((message) => message.role), ['user', 'user'])
  const firstModelMessage = modelMessages[0]
  let firstModelContent = ''
  if (
    firstModelMessage?.role === 'user'
    && typeof firstModelMessage.content === 'string'
  ) {
    firstModelContent = firstModelMessage.content
  }

  assert.ok(firstModelContent.includes('Treat this as additional guidance for the active task, not a replacement'))
  assert.ok(firstModelContent.includes('continue unfinished original work'))
  assert.ok(firstModelContent.includes('Do not end the turn just because the steer is complete'))
  assert.ok(firstModelContent.includes('Stop or redirect only if the user explicitly asks'))
})
