'use client'
import { useEffect, useState } from 'react'
import type { Bill, Shop } from '@/payload-types'
import { money, quantityInUnit } from '@/lib/shop-utils'
import {
  shopAPI,
  useChoices,
  useRecordUpdates,
  input,
  button,
  Field,
  ErrorBox,
  download,
} from './client'
import { Icon } from './ShopIcon'
import InvoiceDeliveryReview from '../voice/InvoiceDeliveryReview'
import { calculateBillAmounts } from '@/lib/bill-calculations'
export type BillDraftItem = {
  product?: string | null
  name: string
  quantity: number | string
  unit: string
  unitPrice: number | string | null
}
export type BillEditorValues = {
  customer?: string
  customerName: string
  items: BillDraftItem[]
  discount: number
  paymentMethod: string
  paymentStatus: string
}
export function calculateBillTotals(items: BillDraftItem[], discount: number) {
  return calculateBillAmounts(items, discount)
}
export function BillEditor({
  initialItems,
  initialCustomer,
  initialCustomerId,
  initialDiscount = 0,
  initialPaymentMethod = 'cash',
  initialPaymentStatus = 'paid',
  onSaved,
  onVoiceSubmit,
  aiGenerated = false,
  voicePanel = false,
  submitLabel,
}: {
  initialItems?: BillDraftItem[]
  initialCustomer?: string
  initialCustomerId?: string
  initialDiscount?: number
  initialPaymentMethod?: string
  initialPaymentStatus?: string
  onSaved?: (id: string) => void
  onVoiceSubmit?: (values: BillEditorValues) => Promise<void>
  aiGenerated?: boolean
  voicePanel?: boolean
  submitLabel?: string
}) {
  const [items, setItems] = useState<BillDraftItem[]>(
      initialItems?.length
        ? initialItems
        : [{ name: '', quantity: 1, unit: 'piece', unitPrice: '' }],
    ),
    [discount, setDiscount] = useState(String(initialDiscount)),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [customerId, setCustomerId] = useState(initialCustomerId || '')
  const products = useChoices(
    'products',
    productSearch,
    items.map((item) => item.product || ''),
  )
  const customers = useChoices('customers', customerSearch, [customerId])
  const totals = calculateBillTotals(items, Number(discount || 0))
  function update(index: number, data: Partial<BillDraftItem>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...data } : item)))
  }
  return (
    <form
      className={`space-y-4 ${voicePanel ? 'voice-bill-editor' : ''}`}
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const data = new FormData(event.currentTarget),
            customer = customerId,
            values: BillEditorValues = {
              ...(customer ? { customer } : {}),
              customerName: String(data.get('customerName') || ''),
              items: items.map((item) => ({
                ...item,
                ...(item.product ? { product: item.product } : { product: null }),
                quantity: Number(item.quantity),
                unitPrice: Number(item.unitPrice),
              })),
              discount: Number(data.get('discount') || 0),
              paymentMethod: String(data.get('paymentMethod')),
              paymentStatus: String(data.get('paymentStatus')),
            }
          if (onVoiceSubmit) await onVoiceSubmit(values)
          else {
            const result = await shopAPI('/app-api/data/bills', values)
            onSaved?.(result.doc.id)
          }
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Unable to save bill.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <Field label="Search customers">
        <input
          className={input}
          value={customerSearch}
          placeholder="Name or mobile prefix"
          onChange={(e) => setCustomerSearch(e.target.value)}
        />
      </Field>
      <Field label="Customer">
        <select
          name="customer"
          className={input}
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
        >
          <option value="">Walk-in customer</option>
          {customers.records.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {customer.name} · {customer.phone}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Customer name (optional)">
        <input
          name="customerName"
          className={input}
          defaultValue={initialCustomer}
          maxLength={140}
        />
      </Field>
      <Field label="Search catalog">
        <input
          className={input}
          value={productSearch}
          placeholder="Name, SKU or barcode prefix"
          onChange={(e) => setProductSearch(e.target.value)}
        />
      </Field>
      {items.map((item, index) => (
        <fieldset
          key={index}
          className={`space-y-3 rounded-xl border bg-zinc-50 p-3 ${voicePanel ? 'voice-bill-item' : ''}`}
        >
          <legend className="px-1 text-xs font-bold">
            {voicePanel && <Icon name="box" size={16} />}
            Item {index + 1}{' '}
            {aiGenerated && <span className="ai-added-badge">AI द्वारा जोड़ा गया</span>}
          </legend>
          <Field label="Catalog product">
            <select
              className={input}
              value={item.product || ''}
              disabled={busy}
              onChange={(event) => {
                const product = products.records.find(
                  (product) => product.id === event.target.value,
                )
                update(
                  index,
                  product
                    ? {
                        product: product.id,
                        name: product.name,
                        unit: product.unit,
                        quantity: quantityInUnit(item.quantity, item.unit, product.unit) ?? '',
                        unitPrice: product.salePrice,
                      }
                    : { product: null },
                )
              }}
            >
              <option value="">Custom item</option>
              {products.records
                .filter((product) => product.active)
                .map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} · {product.stock} {product.unit}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Name">
            <input
              className={input}
              value={item.name}
              required
              maxLength={180}
              onChange={(event) => update(index, { name: event.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity">
              <input
                className={input}
                type="number"
                min="0.001"
                step="any"
                required
                value={item.quantity}
                onChange={(event) => update(index, { quantity: event.target.value })}
              />
            </Field>
            <Field label="Unit">
              <input
                className={input}
                maxLength={20}
                required
                value={item.unit}
                onChange={(event) => update(index, { unit: event.target.value })}
              />
            </Field>
            <Field label="Unit price">
              <input
                className={input}
                type="number"
                min="0"
                step="any"
                required
                value={item.unitPrice ?? ''}
                onChange={(event) => update(index, { unitPrice: event.target.value })}
              />
            </Field>
            <div className="pt-5 text-right font-bold">
              {money(calculateBillTotals([item], 0).lineTotals[0] || 0)}
            </div>
          </div>
          {items.length > 1 && (
            <button
              type="button"
              className="text-xs text-red-600"
              onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
            >
              Remove item
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={busy}
        className="text-sm font-bold text-emerald-700"
        onClick={() =>
          setItems((current) => [
            ...current,
            { name: '', quantity: 1, unit: 'piece', unitPrice: '' },
          ])
        }
      >
        + Add another item
      </button>
      <div
        className={`rounded-xl bg-emerald-50 p-4 text-sm ${voicePanel ? 'voice-bill-total' : ''}`}
        aria-live="polite"
      >
        <div className="flex justify-between">
          <span>Subtotal</span>
          <b>{money(totals.subtotal)}</b>
        </div>
        <div className="mt-1 flex justify-between text-zinc-600">
          <span>Discount</span>
          <b>−{money(totals.discount)}</b>
        </div>
        <div className="mt-2 flex justify-between border-t border-emerald-200 pt-2 text-base font-extrabold">
          <span>Grand total</span>
          <span>{money(totals.total)}</span>
        </div>
      </div>
      <Field label="Bill discount">
        <input
          className={input}
          type="number"
          min="0"
          step="any"
          name="discount"
          value={discount}
          onChange={(event) => setDiscount(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Payment method">
          <select className={input} name="paymentMethod" defaultValue={initialPaymentMethod}>
            {['cash', 'upi', 'card', 'credit'].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Payment status">
          <select className={input} name="paymentStatus" defaultValue={initialPaymentStatus}>
            <option value="paid">Paid in full</option>
            <option value="due">Due · record payments later</option>
          </select>
        </Field>
      </div>
      <p className="text-xs leading-5 text-zinc-500">
        Review every item and price. Catalog items reduce stock; custom items do not. Invoice
        numbering is assigned by the server.
      </p>
      <ErrorBox error={error || products.error || customers.error} />
      <button
        className={`${button} w-full ${voicePanel ? 'voice-bill-submit' : ''}`}
        disabled={busy}
      >
        {busy ? 'Saving…' : submitLabel || 'Confirm and save bill'}
      </button>
    </form>
  )
}
export function InvoiceModule({ header, id }: { header: React.ReactNode; id: string | null }) {
  const [deliveryOpen, setDeliveryOpen] = useState(false)
  const [bill, setBill] = useState<Bill | null>(null),
    [shop, setShop] = useState<Shop | null>(null),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0)
  useRecordUpdates(() => setVersion((value) => value + 1))
  useEffect(() => {
    if (!id) return
    let active = true
    Promise.all([shopAPI(`/app-api/data/bills/${id}`), shopAPI('/app-api/shop-settings')])
      .then(([bill, settings]) => {
        if (active) {
          setBill(bill.doc)
          setShop(settings.shop)
        }
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
    return () => {
      active = false
    }
  }, [id, version])
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <ErrorBox error={error} retry={() => setVersion((value) => value + 1)} />
        {!id && <p className="empty-state">Select a bill from the bills list first.</p>}
        {id && !bill && !error && <p role="status">Loading invoice…</p>}
        {bill && (
          <>
            <article className="rounded-2xl border bg-white p-5">
              <h2 className="text-xl font-bold">{shop?.name}</h2>
              <p className="mt-1 whitespace-pre-line text-xs text-zinc-500">{shop?.address}</p>
              {shop?.gstin && <p className="text-xs text-zinc-500">GSTIN: {shop.gstin}</p>}
              <div className="my-5 flex justify-between gap-3 text-xs">
                <span>
                  {bill.invoiceNumber}
                  <br />
                  {new Date(bill.createdAt).toLocaleString('en-IN')}
                </span>
                <b>{bill.paymentStatus}</b>
              </div>
              <p className="mb-3 text-sm">
                {typeof bill.customer === 'object' && bill.customer
                  ? bill.customer.name
                  : bill.customerName || 'Walk-in customer'}
              </p>
              <div className="divide-y">
                {bill.items.map((item, index) => (
                  <div key={item.id || index} className="flex justify-between gap-4 py-3 text-sm">
                    <span>
                      {item.name}
                      <small className="block text-zinc-500">
                        {item.quantity} {item.unit} × {money(item.unitPrice)}
                      </small>
                    </span>
                    <b>{money(Number(item.total || 0))}</b>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2 border-t pt-4 text-sm">
                <p className="flex justify-between">
                  <span>Discount</span>
                  <span>{money(Number(bill.discount || 0))}</span>
                </p>
                <p className="flex justify-between text-lg font-bold">
                  <span>Total</span>
                  <span>{money(Number(bill.total || 0))}</span>
                </p>
                <p className="flex justify-between">
                  <span>Balance due</span>
                  <span>{money(Number(bill.balanceDue || 0))}</span>
                </p>
              </div>
            </article>
            {deliveryOpen && (
              <InvoiceDeliveryReview billId={bill.id} onClose={() => setDeliveryOpen(false)} />
            )}
            <div className="flex flex-wrap gap-3">
              <button className={button} onClick={() => setDeliveryOpen(true)}>
                Review WhatsApp invoice
              </button>
              <button
                className={button}
                onClick={async () => {
                  try {
                    await download(`/app-api/invoices/${bill.id}/pdf`, `${bill.invoiceNumber}.pdf`)
                  } catch (error) {
                    setError(String(error))
                  }
                }}
              >
                Download PDF
              </button>
              <button
                className="rounded-xl border bg-white px-4 py-2 text-sm font-bold"
                onClick={async () => {
                  try {
                    const response = await fetch(`/app-api/invoices/${bill.id}/pdf`)
                    if (!response.ok) throw new Error('Unable to load the invoice.')
                    const file = new File([await response.blob()], `${bill.invoiceNumber}.pdf`, {
                      type: 'application/pdf',
                    })
                    if (navigator.canShare?.({ files: [file] }))
                      await navigator.share({
                        files: [file],
                        title: bill.invoiceNumber,
                      })
                    else
                      await download(
                        `/app-api/invoices/${bill.id}/pdf`,
                        `${bill.invoiceNumber}.pdf`,
                      )
                  } catch (error) {
                    if ((error as Error).name !== 'AbortError') setError(String(error))
                  }
                }}
              >
                Share invoice file
              </button>
              {bill.paymentStatus !== 'cancelled' && (
                <button
                  className="px-3 text-xs font-bold text-red-600"
                  onClick={async () => {
                    if (
                      !confirm(
                        'Cancel this bill and return its catalog items to stock? Existing payments remain in the audit history.',
                      )
                    )
                      return
                    try {
                      await shopAPI(
                        `/app-api/data/bills/${bill.id}`,
                        { paymentStatus: 'cancelled' },
                        'PATCH',
                      )
                      setVersion((value) => value + 1)
                    } catch (error) {
                      setError(String(error))
                    }
                  }}
                >
                  Cancel bill
                </button>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  )
}
