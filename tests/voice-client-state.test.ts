import { voiceControlState } from '../src/components/voice/voice-controls'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createConversationGate,
  conversationStatus,
  billingWorkflowState,
} from '../src/lib/voice/client-state'
import { customerPhone } from '../src/lib/customer-phone'
test('billing states follow actual operation signals and keep consequential drafts ready for review', () => {
  const base = {
    failed: false,
    saving: false,
    validating: false,
    processing: false,
    draft: null,
    saved: false,
    listening: false,
  }
  assert.equal(billingWorkflowState(base), 'IDLE')
  for (const [change, state] of [
    [{ listening: true }, 'LISTENING'],
    [{ processing: true }, 'PROCESSING'],
    [{ validating: true }, 'VALIDATING'],
    [{ saving: true }, 'SAVING'],
    [{ draft: { missing: [] } }, 'READY_TO_SAVE'],
    [{ draft: { missing: ['Price required'] } }, 'NEEDS_CLARIFICATION'],
    [{ saved: true }, 'COMPLETED'],
    [{ failed: true }, 'ERROR'],
  ] as const)
    assert.equal(billingWorkflowState({ ...base, ...change }), state)
})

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

test('bottom microphone projects observed connection and activity states without inventing a session', () => {
  const base = {
    active: true,
    busy: false,
    stopping: false,
    failed: false,
    connected: true,
    microphone: true,
    agent: true,
    muted: false,
    speaking: false,
    processing: false,
    toolExecuting: false,
    reconnecting: false,
  }
  const cases = [
    [{ active: false }, 'idle', false],
    [{ active: false, busy: true }, 'starting', true],
    [{ connected: false }, 'connecting', true],
    [{ microphone: false }, 'connecting', true],
    [{ agent: false }, 'waiting', true],
    [{}, 'listening', false],
    [{ muted: true }, 'muted', false],
    [{ processing: true }, 'processing', true],
    [{ toolExecuting: true, processing: true }, 'working', true],
    [{ speaking: true, processing: true }, 'speaking', false],
    [{ reconnecting: true }, 'reconnecting', true],
    [{ failed: true }, 'failed', false],
    [{ stopping: true }, 'stopping', true],
    [{ active: false, reconnecting: true, muted: true }, 'idle', false],
  ] as const
  for (const [override, phase, loading] of cases) {
    const result = voiceControlState({ ...base, ...override })
    assert.equal(result.phase, phase)
    assert.equal(result.loading, loading)
    assert(result.status)
  }
  const failed = voiceControlState({ ...base, active: false, failed: true })
  assert.equal(failed.loading, false)
  assert.equal(voiceControlState({ ...base, active: false, failed: false }).phase, 'idle')
})
