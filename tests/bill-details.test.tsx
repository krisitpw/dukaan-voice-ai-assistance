import test from 'node:test'
import assert from 'node:assert/strict'
import { Children, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BillDetailsView } from '../src/components/shop/BillDetailsView'
import { BottomNav } from '../src/components/DukaanApp'
import {
  downloadInvoice,
  shareInvoice,
  cancelInvoice,
} from '../src/components/shop/invoice-file-actions'
import { invoiceBill, invoiceShop } from './invoice-pdf-fixtures'
import type { Customer } from '../src/payload-types'
const callbacks = {
  onWhatsApp: () => {},
  onDownload: () => {},
  onShare: () => {},
  onCancel: () => {},
}
function buttons(node: ReactElement): ReactElement<any>[] {
  return [
    ...(node.type === 'button' ? [node] : []),
    ...Children.toArray((node.props as any).children).flatMap((child) =>
      typeof child === 'object' && child && 'props' in child ? buttons(child as ReactElement) : [],
    ),
  ]
}
test('reference bill view renders actual store, customer, items, IST date and persisted partial balance', () => {
  const html = renderToStaticMarkup(
    <BillDetailsView
      bill={{
        ...invoiceBill,
        paymentStatus: 'partial',
        balanceDue: 123.45,
        customer: {
          id: 'c',
          name: 'अरिहंत',
          phone: '+919876543210',
          address: 'Customer address',
        } as Customer,
      }}
      shop={invoiceShop}
      pending={null}
      {...callbacks}
    />,
  )
  for (const text of [
    'Sample Kirana Store',
    'Maruti Kunj',
    'GSTIN: 27AAAAA0000A1Z5',
    'DKN-000008',
    '25/11/2026',
    '10:34:25 pm',
    'IST',
    'अरिहंत',
    '+919876543210',
    'Customer address',
    'Items (1)',
    'बासमती चीनी',
    '5 kg',
    '₹90.00',
    '₹450.00',
    'Subtotal',
    'Discount',
    'Balance Due',
    '₹123.45',
    'Auto WhatsApp Invoice',
    'Download PDF',
    'Share Invoice',
    'Cancel Bill',
  ])
    assert(html.includes(text), text)
  assert.match(html, /Payment status: Partially paid/)
  assert.doesNotMatch(html, /<nav|Review WhatsApp invoice|Share invoice file/)
})
test('view preserves four action callbacks, loading disablement and cancelled bill restrictions', () => {
  const calls: number[] = []
  const handlers = {
    onWhatsApp: () => calls.push(0),
    onDownload: () => calls.push(1),
    onShare: () => calls.push(2),
    onCancel: () => calls.push(3),
  }
  const tree = BillDetailsView({ bill: invoiceBill, shop: invoiceShop, pending: null, ...handlers })
  for (const button of buttons(tree)) button.props.onClick()
  assert.deepEqual(calls, [0, 1, 2, 3])
  for (const pending of ['download', 'share', 'cancel'] as const) {
    const pendingTree = BillDetailsView({
      bill: invoiceBill,
      shop: invoiceShop,
      pending,
      ...handlers,
    })
    assert(buttons(pendingTree).every((button) => button.props.disabled === true))
  }
  const cancelled = BillDetailsView({
    bill: { ...invoiceBill, paymentStatus: 'cancelled' },
    shop: invoiceShop,
    pending: null,
    ...handlers,
  })
  assert.equal(buttons(cancelled).at(-1)!.props.disabled, true)
  assert.match(renderToStaticMarkup(cancelled), /Bill Cancelled/)
})
test('missing optional fields and long mixed-script items retain readable responsive structure', () => {
  const html = renderToStaticMarkup(
    <BillDetailsView
      bill={{
        ...invoiceBill,
        customer: null,
        items: Array.from({ length: 3 }, (_, i) => ({
          ...invoiceBill.items[0],
          name: `${i} Long product name हिन्दी `.repeat(8),
        })),
      }}
      shop={{ ...invoiceShop, address: null, gstin: null }}
      pending={null}
      {...callbacks}
    />,
  )
  assert.match(html, /Walk-in customer/)
  assert.match(html, /Items \(3\)/)
  assert.doesNotMatch(html, /GSTIN:|undefined|null|Customer address/)
  assert.match(html, /overflow-wrap:anywhere/)
  assert.match(html, /min-\[360px\]:grid-cols-2/)
})
test('one global five-item navigation selects Bills on both invoice aliases and invokes all navigation callbacks', () => {
  for (const screen of [
    'home',
    'bills',
    'invoice',
    'bill-detail',
    'voice',
    'stock',
    'reports',
  ] as const) {
    const visits: string[] = []
    const tree = BottomNav({ screen, go: (screen) => visits.push(screen) })
    const navButtons = buttons(tree)
    assert.equal(navButtons.length, 5)
    assert.deepEqual(
      navButtons.map((button) => button.props['aria-label']),
      ['Home', 'Bills', 'Voice', 'Stock', 'Reports'],
    )
    const selected =
      screen === 'invoice' || screen === 'bill-detail'
        ? 'Bills'
        : screen[0].toUpperCase() + screen.slice(1)
    assert.equal(
      navButtons.find((button) => button.props['aria-current'] === 'page')!.props['aria-label'],
      selected,
    )
    for (const button of navButtons) button.props.onClick()
    assert.deepEqual(visits, ['home', 'bills', 'voice', 'stock', 'reports'])
    const html = renderToStaticMarkup(
      <>
        <BillDetailsView bill={invoiceBill} shop={invoiceShop} pending={null} {...callbacks} />
        {tree}
      </>,
    )
    assert.equal((html.match(/<nav /g) || []).length, 1)
  }
})
test('existing download/share/cancel browser workflows keep PDF endpoint, fallback and confirmation safeguards', async () => {
  const saved = {
    fetch: globalThis.fetch,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    confirm: Object.getOwnPropertyDescriptor(globalThis, 'confirm'),
  }
  const requests: { url: string; init?: RequestInit }[] = [],
    anchors: { href: string; download: string; click: () => void }[] = []
  let clicked = 0,
    shared: ShareData | undefined,
    allow = true,
    canShare = true
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click: () => {
            clicked++
          },
        }
        anchors.push(anchor)
        return anchor
      },
    },
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      canShare: () => canShare,
      share: async (data: ShareData) => {
        shared = data
      },
    },
  })
  Object.defineProperty(globalThis, 'confirm', {
    configurable: true,
    value: (message: string) => {
      assert.match(message, /return its catalog items to stock/)
      assert.match(message, /payments remain in the audit history/)
      return allow
    },
  })
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init })
    return init?.method === 'PATCH'
      ? Response.json({ ok: true })
      : new Response('%PDF-synthetic', { headers: { 'Content-Type': 'application/pdf' } })
  }
  try {
    await downloadInvoice(invoiceBill)
    assert.equal(clicked, 1)
    assert.equal(anchors[0].download, 'DKN-000008.pdf')
    assert.match(anchors[0].href, /^blob:/)
    assert.equal(requests[0].url, '/app-api/invoices/fixture-bill/pdf')
    await shareInvoice(invoiceBill)
    assert.equal(shared?.title, 'DKN-000008')
    assert.equal(shared?.files?.[0].name, 'DKN-000008.pdf')
    assert.equal(shared?.files?.[0].type, 'application/pdf')
    canShare = false
    await shareInvoice(invoiceBill)
    assert.equal(clicked, 2)
    allow = false
    const before = requests.length
    assert.equal(await cancelInvoice(invoiceBill), false)
    assert.equal(requests.length, before)
    allow = true
    assert.equal(await cancelInvoice(invoiceBill), true)
    assert.equal(requests.at(-1)!.url, '/app-api/data/bills/fixture-bill')
    assert.equal(requests.at(-1)!.init?.method, 'PATCH')
    assert.deepEqual(JSON.parse(String(requests.at(-1)!.init?.body)), {
      paymentStatus: 'cancelled',
    })
    globalThis.fetch = async () => new Response('no', { status: 403 })
    await assert.rejects(shareInvoice(invoiceBill), /Unable to load the invoice/)
  } finally {
    globalThis.fetch = saved.fetch
    for (const key of ['navigator', 'document', 'confirm'] as const) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]!)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
