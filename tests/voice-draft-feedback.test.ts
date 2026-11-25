import test from 'node:test'
import assert from 'node:assert/strict'
import { incompleteDraftMessage } from '../src/lib/voice/draft-feedback'
import { voicePrompt } from '../src/lib/voice/prompt'
import type { Draft } from '../src/lib/voice/repository'

const draft = (data: Record<string, unknown>, missing = ['Incomplete']): Draft => ({
  resource: 'bills',
  data,
  missing,
  revision: 1,
  summary: '',
})
test('a spoken save of an empty bill asks for items instead of a generic retry', () => {
  assert.match(incompleteDraftMessage(draft({ items: [] })), /कम से कम एक सामान/)
})
test('missing quantity, price and customer selection are explained without inventing values', () => {
  const message = incompleteDraftMessage(
    draft({ customerName: 'Ramesh', items: [{ name: 'Sugar', quantity: null, unitPrice: null }] }),
  )
  assert.match(message, /Sugar की मात्रा/)
  assert.match(message, /Sugar की कीमत/)
  assert.match(message, /मौजूदा ग्राहक चुनें, नए ग्राहक का नाम और मोबाइल भरें, या वॉक-इन/)
  assert.doesNotMatch(message, /₹|50|100/)
})
test('zero-priced items are valid and complete drafts do not show missing-data errors', () => {
  assert.doesNotMatch(
    incompleteDraftMessage(
      draft({ customerName: 'Ramesh', items: [{ name: 'Sample', quantity: 1, unitPrice: 0 }] }),
    ),
    /Sample की कीमत/,
  )
  assert.equal(
    incompleteDraftMessage(draft({ items: [{ name: 'Sugar', quantity: 2, unitPrice: 50 }] }, [])),
    '',
  )
})
test('the shop prompt explains authenticated spoken saves and keeps test mode read-only', () => {
  assert.match(voicePrompt('hi', false, true), /explicit spoken confirmation/)
  assert.match(voicePrompt('hi', false, true), /app is checking the bill/)
  assert.match(voicePrompt('hi', true), /TEST ONLY. No shop changes are permitted/)
})
