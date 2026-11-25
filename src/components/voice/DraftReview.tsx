'use client'
import { useEffect, useRef, useState } from 'react'
import { useDraftAutosave } from './useDraftAutosave'
import type { Draft } from '@/lib/voice/repository'
import { Field, input, button, useChoices, ErrorBox } from '../shop/client'
import { money, indiaDay } from '@/lib/shop-utils'
function reviewFields(draft: Draft) {
  return draft.resource === 'products'
    ? [
        'name',
        'sku',
        'unit',
        'salePrice',
        'purchasePrice',
        'category',
        'barcode',
        'lowStockAt',
        ...(draft.operation === 'update' ? [] : ['stock']),
      ]
    : draft.resource === 'customers'
      ? ['name', 'phone', 'address', 'notes', 'openingBalance']
      : draft.resource === 'bills' && ['update', 'cancel_bill'].includes(draft.operation || '')
        ? draft.operation === 'cancel_bill'
          ? ['notes']
          : ['customerName', 'notes']
        : draft.resource === 'bills'
          ? ['items', 'customerName', 'customer', 'discount', 'paymentMethod', 'paymentStatus']
          : draft.resource === 'expenses'
            ? ['amount', 'description', 'category', 'expenseDate', 'paymentMethod', 'notes']
            : draft.resource === 'payments'
              ? ['amount', 'customer']
              : ['quantity', 'product']
}
export default function DraftReview({
  draft,
  test,
  onConfirm,
  disabled = false,
  onDraftSave,
  onDraftPending,
  onDraftFlushReady,
}: {
  draft: Draft
  test: boolean
  onConfirm: (edits: Record<string, unknown>, revision?: number) => Promise<void>
  onDraftSave?: (edits: Record<string, unknown>, revision: number) => Promise<Draft>
  onDraftPending?: (pending: boolean) => void
  onDraftFlushReady?: (flush: (() => Promise<unknown>) | null) => void
  disabled?: boolean
}) {
  const [data, setData] = useState<Record<string, any>>({ ...draft.data }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [formRevision, setFormRevision] = useState(draft.revision),
    [dirty, setDirty] = useState(false)
  const revisionRef = useRef(formRevision)
  const dataRef = useRef(data)
  const autosave = useDraftAutosave(
    !test && !disabled ? onDraftSave : undefined,
    (saved, pending) => {
      revisionRef.current = saved.revision
      setFormRevision(saved.revision)
      setDirty(pending)
    },
    onDraftPending,
    onDraftFlushReady,
  )
  const changedWhileEditing = dirty && formRevision !== draft.revision
  useEffect(() => {
    if (!dirty) {
      dataRef.current = { ...draft.data }
      revisionRef.current = draft.revision
      setData({ ...draft.data })
      setFormRevision(draft.revision)
    }
  }, [draft.revision, dirty])
  const [choiceSearch, setChoiceSearch] = useState('')
  const customers = useChoices(
      'customers',
      choiceSearch,
      [String(data.customer || '')],
      draft.resource === 'payments',
    ),
    products = useChoices(
      'products',
      choiceSearch,
      [String(data.product || '')],
      draft.resource === 'inventory-movements',
    )
  const change = (key: string, value: unknown) => {
    setDirty(true)
    const next = { ...dataRef.current, [key]: value }
    dataRef.current = next
    setData(next)
    if (!changedWhileEditing)
      autosave.schedule(
        Object.fromEntries(
          reviewFields(draft)
            .filter((field) => next[field] !== undefined)
            .map((field) => [field, next[field]]),
        ),
        revisionRef.current,
      )
  }
  const field = (key: string, label: string, type = 'text') => (
    <Field label={label}>
      <input
        className={input}
        type={type}
        step={type === 'number' ? 'any' : undefined}
        value={data[key] ?? ''}
        required={[
          'amount',
          'description',
          'quantity',
          'name',
          'phone',
          'sku',
          'salePrice',
        ].includes(key)}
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
      inert={busy}
      aria-busy={busy}
      className="min-w-0 space-y-3 [&_input]:min-h-11 [&_input]:text-base [&_select]:min-h-11 [&_select]:text-base sm:[&_input]:text-sm sm:[&_select]:text-sm"
      onSubmit={async (event) => {
        event.preventDefault()
        if (changedWhileEditing || disabled) return
        setBusy(true)
        setError('')
        try {
          const saved = await autosave.flush()
          const fields = reviewFields(draft)
          await onConfirm(
            Object.fromEntries(
              fields.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]),
            ),
            saved?.revision || revisionRef.current,
          )
        } catch (error) {
          setError((error as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-xs leading-6 text-[var(--muted)]">
        {onDraftSave && !test
          ? 'ड्राफ्ट के बदलाव अपने-आप सुरक्षित होंगे। रिकॉर्ड सेव करने के लिए “सेव” या “हाँ” कहें, या नीचे बटन दबाएँ।'
          : 'Review and correct the details. The server recalculates totals and checks stock when you confirm.'}
      </p>
      {changedWhileEditing && (
        <div role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          आपकी नई बात से ड्राफ्ट बदला है। लिखे हुए बदलाव सुरक्षित हैं। सेव करने से पहले नया ड्राफ्ट जाँचें।{' '}
          <button
            type="button"
            className="mt-2 block font-bold underline"
            onClick={() => {
              autosave.discard()
              setData({ ...draft.data })
              setDirty(false)
              setFormRevision(draft.revision)
            }}
          >
            लिखे बदलाव छोड़कर नया ड्राफ्ट देखें
          </button>
        </div>
      )}
      {draft.resource === 'bills' && ['update', 'cancel_bill'].includes(draft.operation || '') && (
        <>
          {field('customerName', 'ग्राहक का नाम')}
          {field('notes', 'नोट')}
        </>
      )}
      {['payments', 'inventory-movements'].includes(draft.resource) && (
        <Field label="Search records">
          <input
            className={input}
            value={choiceSearch}
            onChange={(e) => setChoiceSearch(e.target.value)}
          />
        </Field>
      )}
      {draft.resource === 'products' && (
        <>
          {field('name', 'सामान का नाम')}
          {field('sku', 'SKU / सामान कोड')}
          <Field label="इकाई">
            <select
              className={input}
              value={data.unit || 'piece'}
              onChange={(e) => change('unit', e.target.value)}
            >
              {['piece', 'kg', 'g', 'l', 'ml', 'pack', 'box'].map((unit) => (
                <option key={unit}>{unit}</option>
              ))}
            </select>
          </Field>
          {field('salePrice', 'बिक्री की कीमत (₹)', 'number')}
          {field('purchasePrice', 'खरीद की कीमत (₹)', 'number')}
          {draft.operation !== 'update' && field('stock', 'शुरुआती स्टॉक', 'number')}
          {field('category', 'श्रेणी')}
          {field('lowStockAt', 'कम स्टॉक की सीमा', 'number')}
        </>
      )}
      {draft.resource === 'customers' && (
        <>
          {field('name', 'ग्राहक का नाम')}
          {field('phone', 'मोबाइल नंबर')}
          <details
            open={Boolean(data.address || data.notes || Number(data.openingBalance || 0))}
            className="rounded-xl border border-slate-200 p-3"
          >
            <summary className="cursor-pointer text-sm font-semibold">
              पता, नोट और शुरुआती बकाया (वैकल्पिक)
            </summary>
            <div className="mt-3 space-y-3">
              {field('address', 'पता')}
              {field('notes', 'नोट')}
              {field('openingBalance', 'शुरुआती बकाया (₹)', 'number')}
            </div>
          </details>
        </>
      )}
      {draft.resource === 'bills' && draft.operation !== 'update' && (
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
          <Field label="खर्च की श्रेणी">
            <select
              className={input}
              value={data.category || 'other'}
              onChange={(e) => change('category', e.target.value)}
            >
              {['stock', 'rent', 'utilities', 'delivery', 'salary', 'maintenance', 'other'].map(
                (category) => (
                  <option key={category}>{category}</option>
                ),
              )}
            </select>
          </Field>
          <Field label="तारीख">
            <input
              className={input}
              type="date"
              required
              value={data.expenseDate ? indiaDay(data.expenseDate) : ''}
              onChange={(e) =>
                change(
                  'expenseDate',
                  e.target.value ? new Date(`${e.target.value}T00:00:00+05:30`).toISOString() : '',
                )
              }
            />
          </Field>
          <Field label="भुगतान का तरीका">
            <select
              className={input}
              value={data.paymentMethod || 'cash'}
              onChange={(e) => change('paymentMethod', e.target.value)}
            >
              {['cash', 'upi', 'card', 'bank'].map((method) => (
                <option key={method}>{method}</option>
              ))}
            </select>
          </Field>
          {field('notes', 'नोट')}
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
      {autosave.status && (
        <p role="status" className="text-xs leading-5 text-slate-600">
          {autosave.status}
        </p>
      )}
      <ErrorBox error={error || autosave.error || customers.error || products.error} />
      {test && (
        <p className="rounded-xl bg-green-50 p-3 text-xs text-green-800">
          Voice test only. No business record can be saved.
        </p>
      )}
      <button
        className={`${button} min-h-11 w-full`}
        disabled={
          test ||
          disabled ||
          changedWhileEditing ||
          busy ||
          (draft.resource === 'bills' && draft.operation !== 'update' && !data.items?.length)
        }
      >
        {busy ? 'Confirming…' : 'Confirm and save'}
      </button>
    </form>
  )
}
