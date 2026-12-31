/** TideCode-owned OpenAI limits. Availability comes only from the connected account. */
export interface OpenAiModelMetadata {
  tidecodeDefaultContextWindowTokens: number
  apiContextWindowTokens: number
  apiMaxOutputTokens: number
  apiMaxInputTokens?: number
  chatgptDefaultContextWindowTokens?: number
  source: string
  verifiedOn: string
}

// Official model pages checked 2026-12-23 (Philippine local date).
// Missing max-input or plan-default limits are deliberately unknown.
export const openAiModelCatalog = {
  'gpt-5.6-luna': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, source: 'https://developers.openai.com/api/docs/models/gpt-5.6-luna', verifiedOn: '2026-12-23' },
  'gpt-6-luna': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, source: 'https://developers.openai.com/api/docs/models/gpt-6-luna', verifiedOn: '2026-12-23' },
  'gpt-6-sol': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, source: 'https://developers.openai.com/api/docs/models/gpt-6-sol', verifiedOn: '2026-12-23' },
  'gpt-6-astra': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, source: 'https://developers.openai.com/api/docs/models/gpt-6-astra', verifiedOn: '2026-12-23' },
  'gpt-6.1-sol': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, chatgptDefaultContextWindowTokens: 500_000, source: 'https://developers.openai.com/api/docs/models/gpt-6.1-sol', verifiedOn: '2026-12-23' },
  'gpt-6.1-terra': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, source: 'https://developers.openai.com/api/docs/models/gpt-6.1-terra', verifiedOn: '2026-12-23' },
  'gpt-6.2-sol': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, apiMaxInputTokens: 922_000, source: 'https://developers.openai.com/api/docs/models/gpt-6.2-sol', verifiedOn: '2026-12-23' },
  'gpt-6.2-astra': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, apiMaxInputTokens: 922_000, source: 'https://developers.openai.com/api/docs/models/gpt-6.2-astra', verifiedOn: '2026-12-23' },
  'gpt-6.3-astra': { tidecodeDefaultContextWindowTokens: 272_000, apiContextWindowTokens: 1_050_000, apiMaxOutputTokens: 128_000, apiMaxInputTokens: 922_000, source: 'https://developers.openai.com/api/docs/models/gpt-6.3-astra', verifiedOn: '2026-12-23' },
} satisfies Record<string, OpenAiModelMetadata>

export function getOpenAiModelMetadata(modelId: string): OpenAiModelMetadata | undefined {
  return Object.hasOwn(openAiModelCatalog, modelId)
    ? openAiModelCatalog[modelId as keyof typeof openAiModelCatalog]
    : undefined
}

export function getTideCodeContextWindow(modelId: string): number | undefined {
  return getOpenAiModelMetadata(modelId)?.tidecodeDefaultContextWindowTokens
}
