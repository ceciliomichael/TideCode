import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateTokens } from '../electron/ai/tokenEstimate.ts'
import { countTokens } from 'gpt-tokenizer/encoding/o200k_base'
import { quickConversationEstimate } from '../src/shared/chatContext.ts'

test('local tokenizer handles concurrent jobs and resumes after idle without changing counts', async () => {
  const inputs = ['TideCode Workspace', '中文 and emoji 🧪', 'const value = "line";\r\n', 'x '.repeat(20000)]
  const expected = inputs.map(text => countTokens(text, { disallowedSpecial: new Set() }))
  assert.deepEqual(await Promise.all(inputs.map(text => estimateTokens(text, false))), expected)
  assert.deepEqual(await Promise.all(inputs.map(text => estimateTokens(text, true))), inputs.map(text => Buffer.byteLength(text)))
  await new Promise(resolve => setTimeout(resolve, 5300))
  assert.deepEqual(await Promise.all(inputs.map(text => estimateTokens(text, false))), expected)
})


test('instant display estimate uses four characters per token and keeps admission separate', () => {
  const inputs = ['ASCII', 'Français', '中文 🧪', '\ud800', '\udc00']
  const messages = inputs.map(content => ({ role: 'user', content }))
  assert.equal(quickConversationEstimate(messages), 3 + inputs.reduce((sum,text)=>sum + Math.ceil(text.length/4) + 4,0))
  assert.equal(quickConversationEstimate([]),0)
})
