import test from 'node:test'
import assert from 'node:assert/strict'
import { Children, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  CustomerCard,
  DeleteCustomerConfirmation,
  customerInitials,
  customerPageAfterDelete,
} from '../src/components/shop/CustomerCard'
import {
  CustomersModule,
  RecordEditor,
  CustomerLedger,
} from '../src/components/shop/BusinessModules'
import { ListState } from '../src/components/shop/client'
import { customerPhonePrefixes } from '../src/lib/customer-phone'
import type { Customer } from '../src/payload-types'
const customer = {
  id: 'customer-one',
  shop: 'shop-one',
  name: 'अरिहंत',
  phone: '+919876543210',
  address: 'Jaipur',
  notes: 'Delivery note',
  openingBalance: 25.5,
  whatsappOptIn: true,
} as Customer
function buttons(node: ReactElement): ReactElement<any>[] {
  return [
    ...(node.type === 'button' ? [node] : []),
    ...Children.toArray((node.props as any).children).flatMap((child) =>
      typeof child === 'object' && child && 'props' in child ? buttons(child as ReactElement) : [],
    ),
  ]
}
test('customers keep header, search, add and loading without the separate intro', () => {
  const html = renderToStaticMarkup(
    <CustomersModule header={<h1>Customers page</h1>} onBill={() => {}} />,
  )
  for (const text of [
    'Customers page',
    'Search customers',
    'Search name or phone',
    'Add customer',
    'Loading records',
    'Customer list',
  ])
    assert(html.includes(text), text)
  assert.doesNotMatch(
    html,
    /People, payments and everything in between|<h[1-6][^>]*>Your customers/,
  )
})
test('reference customer cards show grapheme-safe initials, actual phone and no fabricated status', () => {
  assert.equal(customerInitials('अरिहंत'), 'अरि')
  assert.equal(customerInitials('  Asha Devi '), 'AD')
  assert.equal(customerInitials('Asha'), 'AS')
  const html = renderToStaticMarkup(
    <CustomerCard customer={customer} onLedger={() => {}} onEdit={() => {}} onDelete={() => {}} />,
  )
  for (const text of ['अरिहंत', '+919876543210', 'अरि', 'Ledger', 'Edit', 'Delete', 'border-t'])
    assert(html.includes(text))
  assert.doesNotMatch(html, /Active|Archived|aria-pressed/)
  assert.equal((html.match(/<button /g) || []).length, 3)
  let depth = 0
  for (const tag of html.matchAll(/<\/?button\b[^>]*>/g)) {
    depth += tag[0].startsWith('</') ? -1 : 1
    assert(depth <= 1, 'Buttons must not be nested')
  }
  assert.equal(depth, 0)
})
test('customer card callbacks target the selected customer and do not conflate ledger/edit/delete', () => {
  const actions: string[] = []
  const tree = CustomerCard({
    customer,
    onLedger: () => actions.push('ledger:' + customer.id),
    onEdit: () => actions.push('edit:' + customer.id),
    onDelete: () => actions.push('delete:' + customer.id),
  })
  buttons(tree).forEach((button) => button.props.onClick())
  assert.deepEqual(actions, ['ledger:customer-one', 'edit:customer-one', 'delete:customer-one'])
  assert.equal(
    buttons(
      CustomerCard({
        customer,
        onLedger: () => {},
        onEdit: () => {},
        onDelete: () => {},
        deleteDisabled: true,
      }),
    ).at(-1)!.props.disabled,
    true,
  )
})
test('delete dialog requires explicit confirm, cancel does not confirm, and pending actions disable close/delete/cancel', () => {
  let cancelled = 0,
    confirmed = 0
  const props = {
    customer,
    pending: false,
    error: 'History is protected',
    onCancel: () => {
      cancelled++
    },
    onConfirm: () => {
      confirmed++
    },
  }
  const tree = DeleteCustomerConfirmation(props)
  const html = renderToStaticMarkup(tree)
  assert.match(html, /role="dialog"/)
  assert.match(html, /Delete customer\?/)
  assert.match(
    html,
    /Are you sure you want to delete this customer\? Existing bills and payment history must remain protected\./,
  )
  assert.match(html, /History is protected/)
  buttons(tree)[0].props.onClick()
  assert.equal(cancelled, 1)
  assert.equal(confirmed, 0)
  buttons(tree)[1].props.onClick()
  assert.equal(confirmed, 1)
  const pending = renderToStaticMarkup(
    DeleteCustomerConfirmation({ ...props, pending: true, error: '' }),
  )
  assert.equal((pending.match(/disabled=""/g) || []).length, 3)
  assert.match(pending, /Deleting…/)
})
test('existing editor prefills supported customer fields and keeps add/edit controls', () => {
  const html = renderToStaticMarkup(
    <RecordEditor
      resource="customers"
      record={customer as unknown as Record<string, unknown>}
      onSaved={() => {}}
    />,
  )
  for (const text of [
    'value="अरिहंत"',
    'value="+919876543210"',
    'value="Jaipur"',
    'value="Delivery note"',
    'value="25.5"',
    'name="whatsappOptIn"',
    'Save changes',
    'maxLength="20"',
    'maxLength="140"',
  ])
    assert(html.includes(text), text)
  assert.doesNotMatch(html, /name="active"|name="archived"|name="shop"/)
  assert.match(
    renderToStaticMarkup(<RecordEditor resource="customers" onSaved={() => {}} />),
    /Add customer/,
  )
})
test('last-page deletion clamps valid pages and phone prefixes support canonical and local indexed queries', () => {
  assert.equal(customerPageAfterDelete(3, 1), 2)
  assert.equal(customerPageAfterDelete(1, 1), 1)
  assert.equal(customerPageAfterDelete(3, 2), 3)
  assert(customerPhonePrefixes('9876').includes('+919876'))
  assert(customerPhonePrefixes('+91 9876').includes('+919876'))
  assert(customerPhonePrefixes('९८७६').includes('+919876'))
  assert.deepEqual(customerPhonePrefixes('Asha'), ['Asha'])
})
test('existing list and ledger loading/error affordances remain accessible', () => {
  assert.match(
    renderToStaticMarkup(<ListState loading error="" offline={false} retry={() => {}} />),
    /role="status"/,
  )
  const error = renderToStaticMarkup(
    <ListState loading={false} error="Unable to load customers" offline={false} retry={() => {}} />,
  )
  assert.match(error, /role="alert"/)
  assert.match(error, /Retry/)
  assert.match(
    renderToStaticMarkup(<CustomerLedger customer={customer} onBill={() => {}} />),
    /Loading ledger/,
  )
})
