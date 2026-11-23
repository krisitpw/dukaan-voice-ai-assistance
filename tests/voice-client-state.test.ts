import test from 'node:test'
import assert from 'node:assert/strict'
import { createConversationGate, conversationStatus } from '../src/lib/voice/client-state'
import { customerPhone } from '../src/lib/customer-phone'

test('a late poll cannot restore a saved or cancelled draft; reconnect starts a fresh gate', () => {
  const accept = createConversationGate()
  let draft: string | null = 'bill'
  const apply = (turnVersion: number, value: string | null) => {
    if (accept({ turnVersion })) draft = value
  }
  apply(3, 'edited bill')
  apply(4, null) // confirmation finished before the poll started at version 3 returned
  apply(3, 'edited bill')
  assert.equal(draft, null)
  apply(5, 'restored bill after customer creation')
  apply(4, null)
  assert.equal(draft, 'restored bill after customer creation')
  assert(!accept({}))
  assert(!accept({ turnVersion: NaN }))
  assert(createConversationGate()({ turnVersion: 0 }))
})

test('readiness requires observed microphone, agent and connection and distinguishes pending drafts', () => {
  const base = {
    failed: false,
    starting: false,
    reconnecting: false,
    connected: true,
    microphone: true,
    agent: true,
    muted: false,
    speaking: false,
    processing: false,
    draft: null,
  }
  assert.equal(conversationStatus(base), 'Listening')
  assert.match(conversationStatus({ ...base, starting: true }), /starting/)
  assert.match(conversationStatus({ ...base, connected: false }), /RTC connecting/)
  assert.match(conversationStatus({ ...base, microphone: false }), /permission/)
  assert.match(conversationStatus({ ...base, agent: false }), /waiting for agent/)
  assert.match(conversationStatus({ ...base, draft: { missing: [] } }), /awaiting confirmation/)
  assert.match(conversationStatus({ ...base, draft: { missing: ['price'] } }), /clarification/)
  assert.equal(conversationStatus({ ...base, speaking: true }), 'Speaking')
  assert.equal(conversationStatus({ ...base, toolExecuting: true }), 'Tool executing')
  assert.equal(conversationStatus({ ...base, reconnecting: true }), 'Reconnecting')
  assert.match(conversationStatus({ ...base, failed: true }), /failed/)
})

test('Indian customer phones normalize while explicit international country codes are preserved', () => {
  for (const value of [
    '9876543210',
    '09876543210',
    '919876543210',
    '+91 (98765) 43210',
    '९८७६५४३२१०',
  ])
    assert.equal(customerPhone(value), '+919876543210')
  assert.equal(customerPhone('+1 (415) 555-0123'), '+14155550123')
  assert.equal(customerPhone('Ramesh'), 'Ramesh')
})
