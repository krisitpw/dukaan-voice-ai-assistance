import test from 'node:test'
import assert from 'node:assert/strict'
import { validateInvoiceRecipient } from '../src/lib/invoice-delivery'
import { advanceWhatsAppStatus } from '../src/lib/whatsapp'
test('invoice delivery recipient is linked, consenting and explicitly international', () => {
  const bill = { customer: 'c1', paymentStatus: 'due' },
    customer = { id: 'c1', phone: '+919000000003', whatsappOptIn: true }
  assert.equal(validateInvoiceRecipient(bill, customer), customer.phone)
  for (const other of [
    { ...customer, id: 'other' },
    { ...customer, phone: '9000000003' },
    { ...customer, whatsappOptIn: false },
  ])
    assert.throws(() => validateInvoiceRecipient(bill, other))
  assert.throws(() => validateInvoiceRecipient({ ...bill, paymentStatus: 'cancelled' }, customer))
})
test('verified statuses are monotonic and acceptance is never treated as delivery', () => {
  assert.equal(advanceWhatsAppStatus('accepted', 'sent'), 'sent')
  assert.equal(advanceWhatsAppStatus('sent', 'failed'), 'failed')
  assert.equal(advanceWhatsAppStatus('delivered', 'sent'), 'delivered')
  assert.equal(advanceWhatsAppStatus('read', 'failed'), 'read')
  assert.equal(advanceWhatsAppStatus('accepted', 'bogus'), 'accepted')
})
