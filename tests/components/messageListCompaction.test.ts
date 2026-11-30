import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MessageList } from '../../src/components/MessageList'
import type { ChatCompactionLifecycleState, ChatCompactionMarker, Message } from '../../src/types/chat'

interface RenderTranscriptOptions {
  compactionMarkers?: readonly ChatCompactionMarker[]
  liveCompaction?: ChatCompactionLifecycleState | null
  onBranchAssistantMessage?: (messageId: string) => void
  streamingAssistantMessageId?: string | null
}

function renderTranscript(messages: Message[], options: RenderTranscriptOptions = {}) {
  const previousConsoleError = console.error
  console.error = () => undefined
  try {
    return renderToStaticMarkup(React.createElement(MessageList, {
      compactionMarkers: options.compactionMarkers,
      composerAttachments: [],
      composerValue: '',
      conversationId: 'conversation-1',
      editingMessageId: null,
      liveCompaction: options.liveCompaction,
      messages,
      onBranchAssistantMessage: options.onBranchAssistantMessage,
      onCancelEditingMessage: () => undefined,
      onComposerAttachmentsChange: () => undefined,
      onComposerValueChange: () => undefined,
      onSendEditedMessage: () => undefined,
      sendMessageOnEnter: true,
      streamingAssistantMessageId: options.streamingAssistantMessageId,
    }))
  } finally {
    console.error = previousConsoleError
  }
}

test('running tools are visible before the assistant turn finishes', () => {
  const html = renderTranscript([
    {
      content: '',
      id: 'assistant-1',
      role: 'assistant',
      timestamp: 1,
      toolInvocations: [{
        argumentsText: '{"path":"."}',
        id: 'tool-1',
        startedAt: 1,
        state: 'running',
        toolName: 'list',
      }],
    },
  ], {
    streamingAssistantMessageId: 'assistant-1',
  })

  assert.match(html, /Listing/u)
})

test('attached images do not invent read tool activity', () => {
  const html = renderTranscript([
    {
      attachments: [{
        dataUrl: 'data:image/png;base64,preview',
        fileName: 'portrait.png',
        id: 'image-1',
        kind: 'image',
        mimeType: 'image/png',
        path: '@attachments/portrait.png',
        sizeBytes: 100,
      }],
      content: 'What is this?',
      id: 'user-image',
      role: 'user',
      timestamp: 1,
    },
    {
      content: 'I can see the image directly.',
      id: 'assistant-1',
      role: 'assistant',
      timestamp: 2,
    },
  ])

  assert.doesNotMatch(html, /Read portrait\.png/u)
  assert.doesNotMatch(html, /Reading portrait\.png/u)
})

test('a genuine running image read tool is visible before the turn finishes', () => {
  const html = renderTranscript([
    {
      content: '',
      id: 'assistant-1',
      role: 'assistant',
      timestamp: 1,
      toolInvocations: [{
        argumentsText: '{"path":"@attachments/portrait.png"}',
        id: 'tool-read-image',
        startedAt: 1,
        state: 'running',
        toolName: 'read',
      }],
    },
  ], {
    streamingAssistantMessageId: 'assistant-1',
  })

  assert.match(html, /Reading portrait\.png/u)
})

test('reasoning work never exposes a branch action while the final answer remains branchable', () => {
  const html = renderTranscript([
    {
      content: 'Final answer.',
      id: 'assistant-1',
      reasoningContent: 'Internal thought.',
      reasoningCompletedAt: 2,
      role: 'assistant',
      timestamp: 1,
    },
  ], {
    onBranchAssistantMessage: () => undefined,
  })

  assert.equal(html.match(/aria-label="Message actions"/gu)?.length ?? 0, 1)
  assert.match(html, /Final answer\./u)
})

test('live compaction after a finished assistant run renders the answer only once', () => {
  const html = renderTranscript([
    {
      content: 'Hi! How can I help?',
      id: 'assistant-1',
      role: 'assistant',
      timestamp: 1,
    },
  ], {
    liveCompaction: {
      afterMessageId: 'assistant-1',
      attemptId: 'attempt-1',
      phase: 'compacting',
      streamId: 'compact-stream',
    },
  })

  assert.equal(html.match(/Hi! How can I help\?/g)?.length ?? 0, 1)
  assert.equal(html.match(/Compacting/g)?.length ?? 0, 1)
})

test('live compacting divider follows the final text of a completed assistant response with work', () => {
  const html = renderTranscript([
    {
      content: 'Implemented V8 Powertrain Lab.',
      id: 'assistant-final',
      reasoningContent: 'Building the engine geometry.',
      role: 'assistant',
      timestamp: 2_000,
    },
  ], {
    liveCompaction: {
      afterMessageId: 'assistant-final',
      attemptId: 'attempt-final',
      phase: 'compacting',
      streamId: 'compact-stream',
    },
  })

  const answer = html.indexOf('Implemented V8 Powertrain Lab.')
  const divider = html.indexOf('Compacting')
  assert.ok(answer >= 0)
  assert.ok(divider > answer, 'compacting must appear below the completed answer')
  assert.equal(html.match(/Compacting/g)?.length ?? 0, 1)
})

test('saved compaction divider also follows the final text when the assistant response is complete', () => {
  const html = renderTranscript([
    { content: 'Build this.', id: 'user-1', role: 'user', timestamp: 1_000 },
    {
      content: 'Production build succeeded.',
      id: 'assistant-final',
      reasoningContent: 'Checked the build output.',
      role: 'assistant',
      timestamp: 2_000,
    },
  ], {
    compactionMarkers: [{
      anchorUserMessageId: 'user-1',
      compactionId: 'compaction-final',
      createdAt: 3_000,
      detailSections: [],
    }],
  })

  assert.ok(html.indexOf('Production build succeeded.') < html.indexOf('Compacted'))
})

test('live compaction stays inside one streaming working block', () => {
  const html = renderTranscript([
    {
      content: 'Pre-compaction assistant work.',
      id: 'assistant-pre',
      reasoningContent: 'Inspecting before compaction.',
      role: 'assistant',
      timestamp: 1_000,
    },
    {
      content: 'Post-compaction assistant work.',
      id: 'assistant-post',
      role: 'assistant',
      timestamp: 4_000,
    },
  ], {
    liveCompaction: {
      afterMessageId: 'assistant-pre',
      attemptId: 'attempt-1',
      phase: 'compacting',
      streamId: 'compact-stream',
    },
    streamingAssistantMessageId: 'assistant-post',
  })

  const preIndex = html.indexOf('Pre-compaction assistant work.')
  const compactingIndex = html.indexOf('Compacting')
  const postIndex = html.indexOf('Post-compaction assistant work.')

  assert.equal(html.match(/Working\.\.\./g)?.length ?? 0, 0)
  assert.equal(html.match(/Worked for/g)?.length ?? 0, 0)
  assert.equal(html.match(/Compacting/g)?.length ?? 0, 1)
  assert.ok(preIndex >= 0)
  assert.ok(preIndex < compactingIndex)
  assert.ok(compactingIndex < postIndex)
})

test('compacting finalizes the active exploration label before the turn finishes', () => {
  const html = renderTranscript([
    {
      content: '',
      id: 'assistant-pre',
      role: 'assistant',
      timestamp: 1_000,
      toolInvocations: [{
        argumentsText: '{"path":"."}',
        id: 'tool-1',
        startedAt: 1_500,
        state: 'running',
        toolName: 'list',
      }],
    },
    {
      content: '',
      id: 'assistant-post',
      role: 'assistant',
      timestamp: 4_000,
    },
  ], {
    liveCompaction: {
      afterMessageId: 'assistant-pre',
      attemptId: 'attempt-1',
      phase: 'compacting',
      streamId: 'compact-stream',
    },
    streamingAssistantMessageId: 'assistant-post',
  })

  assert.equal(html.match(/Exploring/g)?.length ?? 0, 0)
  assert.equal(html.match(/Explored 1 list/g)?.length ?? 0, 1)
  assert.equal(html.match(/Working\.\.\./g)?.length ?? 0, 0)
  assert.equal(html.match(/Worked for/g)?.length ?? 0, 0)
  assert.equal(html.match(/Compacting/g)?.length ?? 0, 1)
})

test('unpersisted compacted live state finalizes prior work without rendering a Compacted divider', () => {
  const html = renderTranscript([
    {
      content: '',
      id: 'assistant-pre',
      role: 'assistant',
      timestamp: 1_000,
      toolInvocations: [{
        argumentsText: '{"path":"."}',
        id: 'tool-1',
        startedAt: 1_500,
        state: 'running',
        toolName: 'list',
      }],
    },
    {
      content: '',
      id: 'assistant-post',
      role: 'assistant',
      timestamp: 4_000,
    },
  ], {
    liveCompaction: {
      afterMessageId: 'assistant-pre',
      attemptId: 'attempt-1',
      compactionId: 'compaction-1',
      phase: 'compacted',
      streamId: 'compact-stream',
    },
    streamingAssistantMessageId: 'assistant-post',
  })

  assert.equal(html.match(/Exploring/g)?.length ?? 0, 0)
  assert.equal(html.match(/Explored 1 list/g)?.length ?? 0, 1)
  assert.equal(html.match(/Working\.\.\./g)?.length ?? 0, 0)
  assert.equal(html.match(/Worked for/g)?.length ?? 0, 0)
  assert.equal(html.match(/Compacted/g)?.length ?? 0, 0)
})

test('persisted compaction stays inside one collapsed worked block', () => {
  const html = renderTranscript([
    {
      content: 'Release request',
      id: 'user-1',
      role: 'user',
      timestamp: 1_000,
    },
    {
      content: 'Pre-compaction assistant work.',
      id: 'assistant-pre',
      reasoningContent: 'Inspecting before compaction.',
      reasoningCompletedAt: 2_500,
      role: 'assistant',
      timestamp: 2_000,
    },
    {
      content: 'Released successfully.',
      id: 'assistant-post',
      reasoningContent: 'Finishing after compaction.',
      reasoningCompletedAt: 5_000,
      role: 'assistant',
      timestamp: 4_000,
    },
  ], {
    compactionMarkers: [{
      anchorUserMessageId: 'user-1',
      compactionId: 'compaction-1',
      createdAt: 3_000,
      detailSections: [],
    }],
  })

  assert.equal(html.match(/Worked for/g)?.length ?? 0, 1)
  assert.equal(html.match(/Compacted/g)?.length ?? 0, 0)
  assert.equal(html.match(/Released successfully\./g)?.length ?? 0, 1)
})

test('saved marker arrival keeps old tools finalized before and after resumed output', () => {
  const messages: Message[] = [
    {
      id: 'user-1',
      role: 'user',
      content: 'Inspect the project.',
      timestamp: 1_000,
    },
    {
      id: 'assistant-pre',
      role: 'assistant',
      content: '',
      timestamp: 2_000,
      toolInvocations: [
        {
          id: 'read-1',
          toolName: 'read',
          argumentsText: '{"path":"AGENTS.md"}',
          state: 'completed',
          startedAt: 2_000,
          completedAt: 2_500,
        },
        {
          id: 'read-2',
          toolName: 'read',
          argumentsText: '{"path":"DESIGN.md"}',
          state: 'completed',
          startedAt: 2_000,
          completedAt: 2_500,
        },
      ],
    },
  ]
  const compacted: ChatCompactionLifecycleState = {
    afterMessageId: 'assistant-pre',
    attemptId: 'attempt-1',
    compactionId: 'compaction-1',
    phase: 'compacted',
    streamId: 'stream-1',
  }
  const marker: ChatCompactionMarker = {
    anchorUserMessageId: 'user-1',
    compactionId: 'compaction-1',
    createdAt: 3_000,
    detailSections: [],
  }
  const stages: RenderTranscriptOptions[] = [
    {
      liveCompaction: {
        afterMessageId: 'assistant-pre',
        attemptId: 'attempt-1',
        phase: 'compacting',
        streamId: 'stream-1',
      },
    },
    { liveCompaction: compacted },
    { liveCompaction: compacted, compactionMarkers: [marker] },
    { compactionMarkers: [marker] },
  ]
  for (const stage of stages) {
    const html = renderTranscript(messages, { ...stage, streamingAssistantMessageId: 'assistant-pre' })
    assert.doesNotMatch(html, /Exploring/u)
    assert.match(html, /Explored/u)
    assert.doesNotMatch(html, /Reading AGENTS\.md|Reading DESIGN\.md/u)
  }

  const resumed = renderTranscript([
    ...messages,
    {
      id: 'assistant-post',
      role: 'assistant',
      content: '',
      timestamp: 4_000,
      toolInvocations: [{
        id: 'read-3',
        toolName: 'read',
        argumentsText: '{"path":"src"}',
        state: 'running',
        startedAt: 4_000,
      }],
    },
  ], { liveCompaction: compacted, compactionMarkers: [marker], streamingAssistantMessageId: 'assistant-post' })
  assert.match(resumed, /Explored/u)
  assert.match(resumed, /Reading src/u)
  assert.doesNotMatch(resumed, /Reading AGENTS\.md|Reading DESIGN\.md/u)
})
