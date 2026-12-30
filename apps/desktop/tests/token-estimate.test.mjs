import test from 'node:test'
import assert from 'node:assert/strict'
import { quickConversationEstimate } from '../src/shared/chatContext.ts'

test('instant history estimate counts the same four-character units as request admission', () => {
  const inputs = ['ASCII', 'Français', '中文 🧪', '\ud800', '\udc00']
  const messages = inputs.map(content => ({ role: 'user', content }))
  assert.equal(quickConversationEstimate(messages), 3 + inputs.reduce((sum,text)=>sum + Math.ceil(text.length/4) + 4,0))
  assert.equal(quickConversationEstimate([]),0)
})
