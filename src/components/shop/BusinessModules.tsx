'use client'
import { Icon } from './ShopIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CustomerCard, DeleteCustomerConfirmation, customerPageAfterDelete } from './CustomerCard'
import { removeLocalRecord } from '@/lib/offline-store'
import type { Customer, Product, Expense, Bill, Payment } from '@/payload-types'
import { money, localDateTime, periodRange, type Period } from '@/lib/shop-utils'
import {
  shopAPI,
  useList,
  useAll,
  input,
  button,
  Field,
  ErrorBox,
  ListState,
  Pager,
  Modal,
  ModuleIntro,
  EmptyState,
  secondaryButton,
  tabs,
  tab,
} from './client'

type Editable = 'products' | 'customers' | 'expenses'
type Data = Record<string, unknown>
type Spec = {
  name: string
  label: string
  type?: string
  required?: boolean
  min?: number
  options?: string[]
  default?: unknown
}
const specifications: Record<Editable, Spec[]> = {
  products: [
    { name: 'name', label: 'Product name', required: true },
    { name: 'sku', label: 'SKU', required: true },
    { name: 'category', label: 'Category' },
    {
      name: 'unit',
      label: 'Unit',
      options: ['piece', 'kg', 'g', 'l', 'ml', 'pack', 'box'],
      default: 'piece',
    },
    { name: 'salePrice', label: 'Sale price', type: 'number', min: 0, required: true },
    { name: 'purchasePrice', label: 'Purchase price', type: 'number', min: 0 },
    { name: 'stock', label: 'Current stock', type: 'number', min: 0, default: 0 },
    { name: 'lowStockAt', label: 'Low-stock threshold', type: 'number', min: 0, default: 5 },
    { name: 'barcode', label: 'Barcode (optional)' },
    { name: 'active', label: 'Product is active', type: 'checkbox', default: true },
  ],
  customers: [
    { name: 'name', label: 'Customer name', required: true },
    { name: 'phone', label: 'Phone including country code', type: 'tel', required: true },
    { name: 'address', label: 'Address' },
    {
      name: 'openingBalance',
      label: 'Opening balance (negative means credit)',
      type: 'number',
      default: 0,
    },
    { name: 'notes', label: 'Notes' },
    {
      name: 'whatsappOptIn',
      label: 'Customer has consented to WhatsApp messages',
      type: 'checkbox',
      default: false,
    },
  ],
  expenses: [
    { name: 'description', label: 'Description', required: true },
    { name: 'amount', label: 'Amount', type: 'number', min: 0.01, required: true },
    {
      name: 'category',
      label: 'Category',
      options: ['stock', 'rent', 'utilities', 'delivery', 'salary', 'maintenance', 'other'],
      default: 'other',
    },
    { name: 'expenseDate', label: 'Expense date and time', type: 'datetime-local', required: true },
    {
      name: 'paymentMethod',
      label: 'Paid by',
      options: ['cash', 'upi', 'card', 'bank'],
      default: 'cash',
    },
    { name: 'notes', label: 'Notes' },
  ],
}
export function RecordEditor({
  resource,
  record,
  initial,
  onSaved,
}: {
  resource: Editable
  record?: Data
  initial?: Data
  onSaved: () => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const submitting = useRef(false)
  return (
    <form
      className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${resource === 'customers' ? '[&_input]:min-h-11! [&_input]:text-base! sm:[&_input]:text-sm!' : ''}`}
      onSubmit={async (event) => {
        event.preventDefault()
        if (submitting.current) return
        submitting.current = true
        setBusy(true)
        setError('')
        try {
          const form = new FormData(event.currentTarget),
            data: Data = {}
          for (const spec of specifications[resource]) {
            const value = String(form.get(spec.name) || '')
            if (spec.type === 'checkbox') data[spec.name] = form.has(spec.name)
            else if (spec.type === 'number') {
              if (value) data[spec.name] = Number(value)
              else if (spec.name === 'purchasePrice') data[spec.name] = null
            } else if (spec.type === 'datetime-local')
              data[spec.name] = new Date(value).toISOString()
            else data[spec.name] = value.trim()
          }
          await shopAPI(
            `/app-api/data/${resource}${record ? `/${record.id}` : ''}`,
            data,
            record ? 'PATCH' : 'POST',
          )
          onSaved()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Unable to save.')
        } finally {
          submitting.current = false
          setBusy(false)
        }
      }}
    >
      <p className="text-[11px] leading-5 text-[var(--muted)] sm:col-span-2">
        {resource === 'products'
          ? 'Keep your shelves up to date. Add product details and opening stock.'
          : resource === 'customers'
            ? 'Keep customer details and account balances in one place.'
            : 'Every little expense counts. Add the amount and how you paid.'}
      </p>
      {specifications[resource].map((spec) => {
        let value = record?.[spec.name] ?? initial?.[spec.name] ?? spec.default ?? ''
        if (spec.type === 'datetime-local') value = localDateTime(value ? String(value) : undefined)
        return spec.type === 'checkbox' ? (
          <label
            key={spec.name}
            className="flex items-center gap-3 rounded-xl bg-[#f4f8f5] p-3 text-[11px] leading-5 sm:col-span-2"
          >
            <input
              name={spec.name}
              type="checkbox"
              defaultChecked={Boolean(value)}
              disabled={busy}
              className="accent-emerald-700"
            />
            {spec.label}
          </label>
        ) : (
          <div
            key={spec.name}
            className={
              ['name', 'description', 'address', 'notes'].includes(spec.name) ? 'sm:col-span-2' : ''
            }
          >
            <Field label={spec.label}>
              {spec.options ? (
                <select
                  className={input}
                  name={spec.name}
                  defaultValue={String(value)}
                  disabled={busy}
                >
                  {spec.options.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              ) : (
                <input
                  className={input}
                  name={spec.name}
                  type={spec.type || 'text'}
                  defaultValue={String(value)}
                  required={
                    spec.required || (spec.type === 'number' && spec.name !== 'purchasePrice')
                  }
                  min={spec.min}
                  step={spec.type === 'number' ? 'any' : undefined}
                  maxLength={
                    spec.type === 'number'
                      ? undefined
                      : resource === 'customers' && spec.name === 'phone'
                        ? 20
                        : resource === 'customers' && spec.name === 'name'
                          ? 140
                          : spec.name === 'notes'
                            ? 1000
                            : spec.name === 'address'
                              ? 500
                              : 180
                  }
                  disabled={busy}
                />
              )}
            </Field>
          </div>
        )
      })}
      <div className="sm:col-span-2">
        <ErrorBox error={error} />
      </div>
      <button disabled={busy} className={`${button} w-full sm:col-span-2`}>
        <Icon name="check" size={16} />
        {busy
          ? 'Saving…'
          : record
            ? 'Save changes'
            : resource === 'products'
              ? 'Add product'
              : resource === 'customers'
                ? 'Add customer'
                : 'Save expense'}
      </button>
    </form>
  )
}
export function StockAdjustment({
  product,
  onSaved,
  initialQuantity,
}: {
  product: Product
  initialQuantity?: number
  onSaved: () => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const form = new FormData(event.currentTarget),
            quantity = Number(form.get('quantity')) * (form.get('direction') === 'remove' ? -1 : 1)
          await shopAPI('/app-api/data/inventory-movements', {
            product: product.id,
            quantity,
            type: quantity > 0 ? 'purchase' : 'adjustment',
            reason: String(form.get('reason')),
          })
          onSaved()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Unable to adjust stock.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-sm text-zinc-500">
        {product.name} · currently {product.stock} {product.unit}
      </p>
      <Field label="Change">
        <select className={input} name="direction">
          <option value="add">Add stock</option>
          <option value="remove">Remove stock</option>
        </select>
      </Field>
      <Field label="Quantity">
        <input
          className={input}
          name="quantity"
          type="number"
          min="0.001"
          step="any"
          required
          defaultValue={initialQuantity}
        />
      </Field>
      <Field label="Reason">
        <input
          className={input}
          name="reason"
          maxLength={240}
          required
          defaultValue="Stock received"
        />
      </Field>
      <ErrorBox error={error} />
      <button className={`${button} w-full`} disabled={busy}>
        {busy ? 'Saving…' : 'Confirm stock change'}
      </button>
    </form>
  )
}
export function StockModule({ header }: { header: React.ReactNode }) {
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<Product | null | undefined>(),
    [adjust, setAdjust] = useState<Product | null>(null),
    [message, setMessage] = useState(''),
    [error, setError] = useState('')
  const list = useList('products', `search=${encodeURIComponent(search)}&stock=${filter}`, page)
  const done = () => {
    setEditing(undefined)
    setAdjust(null)
    setMessage('Stock saved.')
    list.refresh()
  }
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <ModuleIntro
          title="Your inventory"
          description="A little organisation. A well-stocked shop."
          icon="box"
        />
        <div className="flex flex-wrap gap-3">
          <input
            className={`${input} min-w-40 flex-1`}
            aria-label="Search products"
            placeholder="Search name, SKU or barcode"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
          <button className={button} onClick={() => setEditing(null)}>
            <Icon name="plus" size={16} /> Add product
          </button>
        </div>
        <div className={tabs}>
          {[
            ['all', 'All products'],
            ['low', 'Low stock'],
            ['out', 'Out of stock'],
          ].map(([value, label]) => (
            <button
              key={value}
              className={tab(filter === value)}
              onClick={() => {
                setFilter(value)
                setPage(1)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <ListState {...list} retry={list.refresh} />
        <ErrorBox error={error} />
        {message && (
          <p role="status" className="text-sm text-emerald-700">
            {message}
          </p>
        )}
        <section className="divide-y divide-[var(--line)] overflow-hidden rounded-[20px] border bg-white shadow-[0_3px_16px_#18322004]">
          {list.docs.map((product) => (
            <article key={product.id} className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-extrabold">{product.name}</h2>
                  <p className="mt-1 text-xs text-zinc-500">
                    {product.sku} · {money(product.salePrice)} / {product.unit}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-3 py-1 text-xs font-bold ${product.stock <= Number(product.lowStockAt || 0) ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}
                >
                  {product.stock} {product.unit}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-bold">
                <button
                  disabled={list.offline}
                  className={`${secondaryButton} !bg-green-50 !text-[var(--green-dark)] disabled:opacity-30`}
                  onClick={() => setAdjust(product)}
                >
                  <Icon name="plus" size={14} /> Add / adjust stock
                </button>
                <button
                  className={secondaryButton}
                  disabled={list.offline}
                  onClick={() => setEditing(product)}
                >
                  <Icon name="edit" size={14} /> Edit
                </button>
                <button
                  disabled={list.offline}
                  className="rounded-xl px-3 py-2 text-[11px] text-red-500 transition hover:bg-red-50"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `Delete ${product.name}? Referenced sale history will prevent deletion.`,
                      )
                    )
                      return
                    try {
                      await shopAPI(`/app-api/data/products/${product.id}`, undefined, 'DELETE')
                      list.refresh()
                    } catch (error) {
                      setError(String(error))
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
          {!list.loading && !list.error && !list.docs.length && (
            <EmptyState
              icon="box"
              title={search ? 'No products found' : 'Make room for your first product'}
              description="Add your products to track stock and create bills faster."
              action={
                <button className={button} onClick={() => setEditing(null)}>
                  <Icon name="plus" size={15} /> Add product
                </button>
              }
            />
          )}
        </section>
        <Pager page={page} pages={list.totalPages} total={list.totalDocs} onPage={setPage} />
      </main>
      {editing !== undefined && (
        <Modal title={editing ? 'Edit product' : 'Add product'} close={() => setEditing(undefined)}>
          <RecordEditor
            resource="products"
            record={editing as unknown as Data | undefined}
            onSaved={done}
          />
        </Modal>
      )}
      {adjust && (
        <Modal title="Adjust stock" close={() => setAdjust(null)}>
          <StockAdjustment product={adjust} onSaved={done} />
        </Modal>
      )}
    </div>
  )
}
export function PaymentForm({
  customer,
  bills,
  onSaved,
  initialAmount,
}: {
  customer: Customer
  bills: Bill[]
  onSaved: () => void
  initialAmount?: number
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const data = new FormData(event.currentTarget),
            bill = String(data.get('bill') || '')
          await shopAPI('/app-api/data/payments', {
            customer: customer.id,
            ...(bill ? { bill } : {}),
            amount: Number(data.get('amount')),
            method: String(data.get('method')),
            direction: String(data.get('direction')),
            reference: String(data.get('reference') || ''),
            paidAt: new Date().toISOString(),
          })
          onSaved()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Payment could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <Field label="Apply to">
        <select name="bill" className={input}>
          <option value="">Opening balance / account credit</option>
          {bills
            .filter((bill) => bill.paymentStatus !== 'cancelled')
            .map((bill) => (
              <option key={bill.id} value={bill.id}>
                {bill.invoiceNumber} · due {money(Number(bill.balanceDue || 0))}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Amount">
        <input
          name="amount"
          type="number"
          min="0.01"
          step="any"
          className={input}
          required
          defaultValue={initialAmount}
        />
      </Field>
      <Field label="Type">
        <select name="direction" className={input}>
          <option value="received">Payment received</option>
          <option value="refunded">Refund paid</option>
        </select>
      </Field>
      <Field label="Method">
        <select name="method" className={input}>
          {['cash', 'upi', 'card', 'bank'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </Field>
      <Field label="Reference (optional)">
        <input name="reference" maxLength={120} className={input} />
      </Field>
      <p className="text-xs leading-5 text-zinc-500">
        Confirm the actual money received or refunded. This creates an immutable ledger record.
      </p>
      <ErrorBox error={error} />
      <button className={`${button} w-full`} disabled={busy}>
        {busy ? 'Saving…' : 'Confirm payment record'}
      </button>
    </form>
  )
}
type Ledger = { customer: Customer; bills: Bill[]; payments: Payment[]; balance: number }
export function CustomerLedger({
  customer,
  onBill,
}: {
  customer: Customer
  onBill?: (id: string) => void
}) {
  const [data, setData] = useState<Ledger | null>(null),
    [error, setError] = useState(''),
    [pay, setPay] = useState(false),
    [version, setVersion] = useState(0)
  useEffect(() => {
    setError('')
    let active = true
    shopAPI<Ledger>(`/app-api/customers/${customer.id}/ledger`)
      .then((data) => {
        if (active) setData(data)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
    return () => {
      active = false
    }
  }, [customer.id, version])
  return (
    <div className="space-y-4">
      <ErrorBox error={error} retry={() => setVersion((value) => value + 1)} />
      {!data && !error && <p role="status">Loading ledger…</p>}
      {data && (
        <>
          <div className="rounded-xl bg-emerald-50 p-4">
            <p className="text-xs text-emerald-800">
              {data.balance < 0 ? 'Customer credit' : 'Outstanding balance'}
            </p>
            <strong className="text-2xl">{money(Math.abs(data.balance))}</strong>
          </div>
          <button className={button} onClick={() => setPay((value) => !value)}>
            {pay ? 'Close payment form' : 'Record payment / refund'}
          </button>
          {pay && (
            <PaymentForm
              customer={data.customer}
              bills={data.bills}
              onSaved={() => {
                setPay(false)
                setVersion((value) => value + 1)
              }}
            />
          )}
          <h3 className="text-sm font-bold">Bills</h3>
          {data.bills.map((bill) => (
            <button
              key={bill.id}
              onClick={() => onBill?.(bill.id)}
              className="flex w-full justify-between gap-3 rounded-xl border p-3 text-left text-xs"
            >
              <span>
                {bill.invoiceNumber} · {bill.paymentStatus}
              </span>
              <span>
                {money(Number(bill.total || 0))} · due {money(Number(bill.balanceDue || 0))}
              </span>
            </button>
          ))}
          <h3 className="text-sm font-bold">Payments</h3>
          {data.payments.map((payment) => (
            <p key={payment.id} className="flex justify-between border-b py-2 text-xs">
              <span>
                {new Date(payment.paidAt).toLocaleDateString('en-IN')} · {payment.direction}
              </span>
              <b>{money(payment.amount)}</b>
            </p>
          ))}
          {!data.payments.length && (
            <p className="text-xs text-zinc-500">No payment records yet.</p>
          )}
        </>
      )}
    </div>
  )
}
export function CustomersModule({
  header,
  onBill,
}: {
  header: React.ReactNode
  onBill: (id: string) => void
}) {
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<Customer | null | undefined>(),
    [ledger, setLedger] = useState<Customer | null>(null)
  const [deleting, setDeleting] = useState<Customer | null>(null),
    [deletePending, setDeletePending] = useState(false),
    [deleteError, setDeleteError] = useState(''),
    [notice, setNotice] = useState('')
  const deleteInFlight = useRef(false)
  const list = useList('customers', `search=${encodeURIComponent(search)}`, page)
  useEffect(() => {
    if (!list.loading && !list.error && !list.offline && page > Math.max(1, list.totalPages))
      setPage(Math.max(1, list.totalPages))
  }, [list.loading, list.error, list.offline, list.totalPages, page])
  async function confirmDelete() {
    if (!deleting || deleteInFlight.current || list.offline) return
    deleteInFlight.current = true
    setDeletePending(true)
    setDeleteError('')
    try {
      await shopAPI(`/app-api/data/customers/${deleting.id}`, undefined, 'DELETE')
      await removeLocalRecord('customers', deleting.id).catch(() => {})
      setDeleting(null)
      setNotice('Customer deleted successfully.')
      setPage(customerPageAfterDelete(page, list.docs.length))
      list.refresh()
    } catch (failure) {
      setDeleteError((failure as Error).message)
    } finally {
      deleteInFlight.current = false
      setDeletePending(false)
    }
  }
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <div className="flex flex-wrap gap-3">
          <input
            className={`${input} flex-1 text-base! sm:text-sm!`}
            aria-label="Search customers"
            placeholder="Search name or phone"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
          <button
            type="button"
            className={button}
            onClick={() => {
              setNotice('')
              setEditing(null)
            }}
          >
            <Icon name="plus" size={16} />
            Add customer
          </button>
        </div>
        {notice && (
          <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">
            {notice}
          </p>
        )}
        <ListState {...list} retry={list.refresh} />
        <section
          aria-label="Customer list"
          className="space-y-3 rounded-[18px] border border-[#e2e7e3] bg-white p-3 sm:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#17291e]">Customers</h2>
            <span className="rounded-full bg-[#e8f8ee] px-2 py-1 text-[11px] font-medium text-[#087c38]">
              Your customers
            </span>
          </div>
          {list.docs.map((customer) => (
            <CustomerCard
              key={customer.id}
              customer={customer}
              onLedger={() => setLedger(customer)}
              onEdit={() => {
                setNotice('')
                setEditing(customer)
              }}
              onDelete={() => {
                setDeleteError('')
                setDeleting(customer)
              }}
              deleteDisabled={deletePending || list.offline}
            />
          ))}
          {!list.loading && !list.error && !list.docs.length && (
            <EmptyState
              icon="user"
              title={search.trim() ? 'No customers found' : 'Know your customers better'}
              description={
                search.trim()
                  ? 'Try another customer name or phone number.'
                  : 'Add a customer to keep their bills, payments and balance together.'
              }
              action={
                search.trim() ? undefined : (
                  <button type="button" className={button} onClick={() => setEditing(null)}>
                    <Icon name="plus" size={15} />
                    Add customer
                  </button>
                )
              }
            />
          )}
        </section>
        <Pager
          page={page}
          pages={Math.max(1, list.totalPages)}
          total={list.totalDocs}
          onPage={setPage}
        />
      </main>
      {editing !== undefined && (
        <Modal
          title={editing ? 'Edit customer' : 'Add customer'}
          close={() => setEditing(undefined)}
        >
          <RecordEditor
            key={editing?.id || 'new'}
            resource="customers"
            record={editing as unknown as Data | undefined}
            onSaved={() => {
              setNotice(editing ? 'Customer updated successfully.' : 'Customer added successfully.')
              setEditing(undefined)
              list.refresh()
            }}
          />
        </Modal>
      )}
      {ledger && (
        <Modal title={`${ledger.name} · ledger`} close={() => setLedger(null)}>
          <CustomerLedger customer={ledger} onBill={onBill} />
        </Modal>
      )}
      {deleting && (
        <DeleteCustomerConfirmation
          customer={deleting}
          pending={deletePending}
          error={deleteError}
          onCancel={() => {
            if (!deleteInFlight.current) setDeleting(null)
          }}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </div>
  )
}
export function ExpensesModule({ header }: { header: React.ReactNode }) {
  const [period, setPeriod] = useState<Period>('Month'),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<Expense | null | undefined>(),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0)
  const range = useMemo(() => periodRange(period), [period, revision]),
    list = useList(
      'expenses',
      `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
      page,
    )
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <ModuleIntro
          title="Shop expenses"
          description="Stay on top of every rupee you spend."
          icon="wallet"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={tabs}>
            {(['Day', 'Week', 'Month'] as Period[]).map((value) => (
              <button
                key={value}
                className={tab(period === value)}
                onClick={() => {
                  setPeriod(value)
                  setPage(1)
                }}
              >
                {value}
              </button>
            ))}
          </div>
          <button className={button} onClick={() => setEditing(null)}>
            <Icon name="plus" size={16} /> Add expense
          </button>
        </div>
        <ListState {...list} retry={list.refresh} />
        <ErrorBox error={error} />
        <section className="divide-y divide-[var(--line)] overflow-hidden rounded-[20px] border bg-white shadow-[0_3px_16px_#18322004]">
          {list.docs.map((expense) => (
            <article key={expense.id} className="p-4 sm:p-5">
              <div className="flex justify-between gap-3">
                <span className="metric-icon expense-bg shrink-0">
                  <Icon name="expense" size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="text-sm font-extrabold">{expense.description}</b>
                  <small className="mt-1 block text-zinc-500">
                    {expense.category} · {new Date(expense.expenseDate).toLocaleString('en-IN')}
                  </small>
                </span>
                <b>{money(expense.amount)}</b>
              </div>
              <div className="mt-3 flex gap-5 text-xs font-bold">
                <button onClick={() => setEditing(expense)}>Edit</button>
                <button
                  className="rounded-xl px-3 py-2 text-[11px] text-red-500 transition hover:bg-red-50"
                  onClick={async () => {
                    if (!confirm('Delete this expense record?')) return
                    try {
                      await shopAPI(`/app-api/data/expenses/${expense.id}`, undefined, 'DELETE')
                      list.refresh()
                    } catch (error) {
                      setError(String(error))
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
          {!list.loading && !list.error && !list.docs.length && (
            <EmptyState
              icon="wallet"
              title="A clean slate"
              description="No expenses in this period. Record your spending to keep reports accurate."
              action={
                <button className={button} onClick={() => setEditing(null)}>
                  <Icon name="plus" size={15} /> Add expense
                </button>
              }
            />
          )}
        </section>
        <Pager page={page} pages={list.totalPages} total={list.totalDocs} onPage={setPage} />
      </main>
      {editing !== undefined && (
        <Modal title={editing ? 'Edit expense' : 'Add expense'} close={() => setEditing(undefined)}>
          <RecordEditor
            resource="expenses"
            record={editing as unknown as Data | undefined}
            onSaved={() => {
              setEditing(undefined)
              setRevision((value) => value + 1)
              list.refresh()
            }}
          />
        </Modal>
      )}
    </div>
  )
}
