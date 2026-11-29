import test from 'node:test'
import assert from 'node:assert/strict'
import { textCommand } from '../src/lib/voice/text-command'
import { ordinaryBillCommand, ordinaryBillComplete } from '../src/lib/voice/ordinary-bill'
import { commandSchema } from '../src/lib/voice/commands'
import type { Draft } from '../src/lib/voice/repository'
const draft: Draft = {
  resource: 'bills',
  revision: 1,
  summary: '',
  missing: [],
  data: {
    customer: 'known',
    paymentStatus: 'due',
    discount: 0,
    items: [{ product: 'catalog', name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
  },
}
test('complete ordinary bill examples parse deterministically in Hindi, Hinglish and English', () => {
  for (const text of [
    'Ramesh ke liye 2 kilo chini add karo, 50 rupaye kilo.',
    'रमेश के लिए 2 किलो चीनी जोड़ो, 50 रुपये किलो',
    'Add 2 kg sugar at 50 rupees per kg for Ramesh',
  ]) {
    const command = textCommand(text)
    assert.equal(command.action, 'draft_bill')
    assert.equal(command.items[0].quantity, 2)
    assert.equal(command.items[0].unitPrice, 50)
    assert(ordinaryBillCommand(command, undefined, draft))
  }
})
test('automatic eligibility excludes missing values, reviewed edits, unknown/custom and paid changes', () => {
  const command = commandSchema.parse({
    action: 'draft_bill',
    customerName: 'Ramesh',
    items: [{ name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
  })
  assert(ordinaryBillComplete(draft))
  for (const changed of [
    { ...draft, missing: ['Quantity required'] },
    { ...draft, operation: 'cancel_bill' as const },
    { ...draft, operation: 'replace_bill' as const },
    { ...draft, data: { ...draft.data, paymentStatus: 'paid' } },
    { ...draft, data: { ...draft.data, customer: null } },
    { ...draft, data: { ...draft.data, items: [{ name: 'Custom', quantity: 2, unitPrice: 50 }] } },
  ])
    assert(!ordinaryBillCommand(command, undefined, changed))
  assert(!ordinaryBillCommand(command, draft, draft))
  assert(!ordinaryBillCommand({ ...command, action: 'update_bill_item' }, undefined, draft))
  assert(
    !ordinaryBillCommand(
      { ...command, items: [{ ...command.items[0], unitPrice: null }] },
      undefined,
      draft,
    ),
  )
  assert(
    !ordinaryBillCommand(
      { ...command, items: [{ ...command.items[0], quantity: null }] },
      undefined,
      draft,
    ),
  )
  assert.notEqual(
    textCommand('Do not add 2 kg sugar at 50 rupees per kg for Ramesh').action,
    'draft_bill',
  )
})
