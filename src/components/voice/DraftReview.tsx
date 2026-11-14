'use client'
import { useState } from 'react'
import type { Draft } from '@/lib/voice/repository'
import { Field, input, button, useAll, ErrorBox } from '../shop/client'
import { money } from '@/lib/shop-utils'
export default function DraftReview({
  draft,
  test,
  onConfirm,
}: {
  draft: Draft
  test: boolean
  onConfirm: (edits: Record<string, unknown>) => Promise<void>
}) {
  const [data, setData] = useState<Record<string, any>>({ ...draft.data }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const customers = useAll('customers'),
    products = useAll('products')
  const change = (key: string, value: unknown) =>
    setData((current) => ({ ...current, [key]: value }))
  const field = (key: string, label: string, type = 'text') => (
    <Field label={label}>
      <input
        className={input}
        type={type}
        step={type === 'number' ? 'any' : undefined}
        value={data[key] ?? ''}
        required={key === 'amount' || key === 'description' || key === 'quantity'}
        onChange={(event) =>
          change(
            key,
            type === 'number'
              ? event.target.value === ''
                ? null
                : Number(event.target.value)
              : event.target.value,
          )
        }
      />
    </Field>
  )
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const fields =
            draft.resource === 'bills'
              ? ['items', 'customerName', 'customer', 'discount', 'paymentMethod', 'paymentStatus']
              : draft.resource === 'expenses'
                ? ['amount', 'description']
                : draft.resource === 'payments'
                  ? ['amount', 'customer']
                  : ['quantity', 'product']
          await onConfirm(
            Object.fromEntries(
              fields.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]),
            ),
          )
        } catch (error) {
          setError((error as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-xs leading-6 text-[var(--muted)]">
        Review and correct the details. The server recalculates totals and checks stock when you
        confirm.
      </p>
      {draft.resource === 'bills' && (
        <>
          {field('customerName', 'Customer name')}
          {(data.items || []).map((item: any, index: number) => (
            <fieldset key={index} className="rounded-xl border bg-zinc-50 p-3">
              <legend className="px-1 text-[11px] font-bold">{item.name}</legend>
              <div className="grid grid-cols-2 gap-3">
                {(['quantity', 'unitPrice'] as const).map((key) => (
                  <Field
                    key={key}
                    label={key === 'quantity' ? `Quantity (${item.unit})` : 'Unit price (₹)'}
                  >
                    <input
                      className={input}
                      type="number"
                      min={key === 'quantity' ? '0.001' : '0'}
                      step="any"
                      required
                      value={item[key] ?? ''}
                      onChange={(event) =>
                        change(
                          'items',
                          data.items.map((row: any, i: number) =>
                            i === index
                              ? {
                                  ...row,
                                  [key]:
                                    event.target.value === '' ? null : Number(event.target.value),
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
              </div>
              <button
                type="button"
                className="mt-3 text-[11px] font-bold text-red-500"
                onClick={() =>
                  change(
                    'items',
                    data.items.filter((_row: unknown, i: number) => i !== index),
                  )
                }
              >
                Remove item
              </button>
            </fieldset>
          ))}
          <p className="text-right text-sm font-extrabold">
            Total{' '}
            {money(
              (data.items || []).reduce(
                (sum: number, item: any) =>
                  sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
                0,
              ) - Number(data.discount || 0),
            )}
          </p>
          {!(data.items || []).length && (
            <p className="text-xs text-amber-700">
              Tell the assistant what items to add, then review this draft again.
            </p>
          )}
        </>
      )}
      {draft.resource === 'expenses' && (
        <>
          {field('description', 'Expense description')}
          {field('amount', 'Amount (₹)', 'number')}
        </>
      )}
      {draft.resource === 'payments' && (
        <>
          <Field label="Customer">
            <select
              className={input}
              value={data.customer || ''}
              required
              onChange={(event) => change('customer', event.target.value)}
            >
              <option value="">Choose customer</option>
              {customers.records.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </Field>
          {field('amount', 'Amount received (₹)', 'number')}
          <p className="text-[11px] text-zinc-500">
            This records account credit or an opening-balance payment. Use the regular ledger form
            to allocate a specific bill.
          </p>
        </>
      )}
      {draft.resource === 'inventory-movements' && (
        <>
          <Field label="Product">
            <select
              className={input}
              value={data.product || ''}
              required
              onChange={(event) => {
                change('product', event.target.value)
                change('quantity', null)
              }}
            >
              <option value="">Choose product</option>
              {products.records.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} · stock unit {product.unit}
                </option>
              ))}
            </select>
          </Field>
          {field(
            'quantity',
            `Stock change (${products.records.find((product) => product.id === data.product)?.unit || 'catalog unit'}; negative removes stock)`,
            'number',
          )}
        </>
      )}
      <ErrorBox error={error || customers.error || products.error} />
      {test && (
        <p className="rounded-xl bg-green-50 p-3 text-xs text-green-800">
          Voice test only. No business record can be saved.
        </p>
      )}
      <button
        className={`${button} w-full`}
        disabled={test || busy || (draft.resource === 'bills' && !data.items?.length)}
      >
        {busy ? 'Confirming…' : 'Confirm and save'}
      </button>
    </form>
  )
}
