import assert from 'node:assert/strict'
import test from 'node:test'
import { parseInitialSettings } from '../electron/settings/bootstrap'
import { DEFAULT_APP_SETTINGS } from '../src/lib/defaultAppSettings'

test('parseInitialSettings validates the AI tool language and defaults to JavaScript', () => {
  assert.equal(parseInitialSettings({ ...DEFAULT_APP_SETTINGS, aiToolLanguage: 'python' }).aiToolLanguage, 'python')
  assert.equal(parseInitialSettings({ ...DEFAULT_APP_SETTINGS, aiToolLanguage: 'invalid' }).aiToolLanguage, 'javascript')
  assert.equal(parseInitialSettings({}).aiToolLanguage, 'javascript')
})

test('parseInitialSettings preserves a startup snapshot larger than the Windows command-line limit', () => {
  const conversationModelPreferences = Object.fromEntries(
    Array.from({ length: 500 }, (_, index) => [
      `conversation-${index}`,
      { chatMode: 'agent', providerId: 'codex', modelId: 'startup-model', label: 'Startup model', reasoningEffort: 'high' },
    ]),
  )
  const snapshot = { ...DEFAULT_APP_SETTINGS, conversationModelPreferences }

  assert.ok(JSON.stringify(snapshot).length > 32_767)
  const parsedSettings = parseInitialSettings(structuredClone(snapshot))

  assert.equal(Object.keys(parsedSettings.conversationModelPreferences).length, 500)
  assert.equal(parsedSettings.conversationModelPreferences['conversation-499']?.modelId, 'startup-model')
})

test('parseInitialSettings uses defaults when the startup snapshot is unavailable', () => {
  assert.deepEqual(parseInitialSettings(null), DEFAULT_APP_SETTINGS)
})

test('parseInitialSettings sanitizes persisted edit sessions by conversation', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    editSessionsByConversation: {
      ' conversation-a ': { messageId: ' message-a ' },
      '': { messageId: 'message-empty-conversation' },
      'conversation-b': { messageId: '' },
    },
    revertEditSessionsByConversation: {
      ' conversation-c ': {
        chatModeBeforeRevert: 'agent',
        messageId: ' message-c ',
        redoCheckpointId: ' redo-c ',
        revertedChatMode: 'plan',
        revertedPlanPaths: [
          '.tidecode\\plans\\plan-001.md',
          '.tidecode/plans/plan-001.md',
          '.tidecode/plans/not-a-plan.txt',
        ],
      },
    },
  })

  assert.deepEqual(parsedSettings.editSessionsByConversation, {
    'conversation-a': { messageId: 'message-a' },
  })
  assert.deepEqual(parsedSettings.revertEditSessionsByConversation, {
    'conversation-c': {
      chatModeBeforeRevert: 'agent',
      messageId: 'message-c',
      redoCheckpointId: 'redo-c',
      revertedChatMode: 'plan',
      revertedPlanPaths: ['.tidecode/plans/plan-001.md'],
    },
  })
})

test('parseInitialSettings resets launch-only terminal open state', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    terminalOpenByWorkspace: {
      '__global__': true,
      workspaceA: true,
    },
  })

  assert.deepEqual(parsedSettings.terminalOpenByWorkspace, {})
})

test('parseInitialSettings preserves the selected project label for first-frame sidebar restore', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    selectedProjectId: 'project-one',
    selectedProjectName: ' Project One ',
  })

  assert.equal(parsedSettings.selectedProjectId, 'project-one')
  assert.equal(parsedSettings.selectedProjectName, 'Project One')
})

test('parseInitialSettings preserves empty chat launch preference', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    lastActiveConversationId: null,
    openEmptyConversationOnLaunch: true,
  })

  assert.equal(parsedSettings.lastActiveConversationId, null)
  assert.equal(parsedSettings.openEmptyConversationOnLaunch, true)
})

test('parseInitialSettings preserves optional workspace memory configuration', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    workspaceMemoryEnabled: false,
  })

  assert.equal(parsedSettings.workspaceMemoryEnabled, false)
})

test('parseInitialSettings preserves per-mode conversation model preferences', () => {
  const parsedSettings = parseInitialSettings({
    ...DEFAULT_APP_SETTINGS,
    conversationModelPreferences: {
      'thread-modes': {
        chatMode: 'plan',
        label: 'Plan Three',
        modelId: 'plan-3',
        providerId: 'codex',
        reasoningEffort: 'low',
        modeSelections: {
          agent: {
            label: 'Agent Two',
            modelId: 'agent-2',
            providerId: 'openai',
            reasoningEffort: 'high',
          },
          plan: {
            label: 'Plan Three',
            modelId: 'plan-3',
            providerId: 'codex',
            reasoningEffort: 'low',
          },
        },
      },
    },
  })

  const preference = parsedSettings.conversationModelPreferences['thread-modes']
  assert.equal(preference?.modeSelections?.agent?.modelId, 'agent-2')
  assert.equal(preference?.modeSelections?.agent?.reasoningEffort, 'high')
  assert.equal(preference?.modeSelections?.plan?.modelId, 'plan-3')
  assert.equal(preference?.modeSelections?.plan?.reasoningEffort, 'low')
})
