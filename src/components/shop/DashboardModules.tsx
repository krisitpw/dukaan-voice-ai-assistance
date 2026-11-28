'use client'
import { useEffect, useState } from 'react'
import type { Bill } from '@/payload-types'
import { Icon, type IconName } from './ShopIcon'
import { RecordEditor } from './BusinessModules'
import { money, periodRange } from '@/lib/shop-utils'
import {
  shopAPI,
  useList,
  useRecordUpdates,
  button,
  input,
  ListState,
  Pager,
  Modal,
  ErrorBox,
} from './client'
import { BillEditor } from './InvoiceModules'
type Go = (
  screen:
    | 'voice'
    | 'stock'
    | 'customers'
    | 'expenses'
    | 'reports'
    | 'settings'
    | 'bills'
    | 'invoice'
    | 'bill-detail',
  id?: string,
) => void
export function DashboardModule({
  header,
  go,
}: {
  header: (name: string, shop: string) => React.ReactNode
  go: Go
}) {
  const [account, setAccount] = useState<any>(null),
    [report, setReport] = useState<any>(null),
    [error, setError] = useState(''),
    [create, setCreate] = useState(false),
    [quick, setQuick] = useState<'products' | 'customers' | 'expenses' | null>(null),
    [version, setVersion] = useState(0),
    bills = useList('bills')
  useRecordUpdates(() => setVersion((value) => value + 1))
  useEffect(() => {
    let active = true
    setError('')
    const range = periodRange('Day')
    Promise.allSettled([
      shopAPI('/app-api/account'),
      shopAPI(
        `/app-api/reports/summary?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
      ),
    ]).then(([account, report]) => {
      if (!active) return
      if (account.status === 'fulfilled') setAccount(account.value)
      if (report.status === 'fulfilled') setReport(report.value)
      else setError(report.reason?.message || 'Report unavailable.')
      if (account.status === 'rejected') setError(account.reason?.message || 'Account unavailable.')
    })
    return () => {
      active = false
    }
  }, [version])
  return (
    <div>
      {header(account?.user?.name || '', account?.shop?.name || 'Your shop')}
      <main className="content space-y-5">
        <ErrorBox error={error} retry={() => setVersion((value) => value + 1)} />
        <section className="sales-card">
          <div className="sales-top">
            <div>
              <span>Today’s sales</span>
              <strong>{report ? money(report.sales) : error ? 'Unavailable' : 'Loading…'}</strong>
            </div>
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15">
              <Icon name="chart" size={24} />
            </span>
          </div>
          <div className="sales-foot">
            <span>
              {report ? `${report.billCount} bills created today` : 'Your shop at a glance'}
            </span>
            <span>
              <i /> Live overview
            </span>
          </div>
        </section>
        <button className="voice-banner w-full text-left" onClick={() => go('voice')}>
          <div className="voice-orb">
            <span />
            <span />
            <Icon name="mic" size={27} />
          </div>
          <div>
            <small>YOUR SHOP ASSISTANT</small>
            <h2>Speak to Dukaan AI</h2>
            <p>Bas boliye, hum sambhal lenge.</p>
          </div>
          <Icon name="arrow" size={20} />
        </button>
        <div className="quick-grid">
          {(
            [
              ['New bill', 'Create an invoice', 'bill', 'green', () => go('voice')],
              ['Add stock', 'Manage your inventory', 'box', 'orange', () => setQuick('products')],
              ['Customers', 'Accounts & payments', 'user', 'purple', () => go('customers')],
              [
                'Record expense',
                'Track shop spending',
                'expense',
                'blue',
                () => setQuick('expenses'),
              ],
            ] as [string, string, IconName, string, () => void][]
          ).map(([label, hint, icon, color, action]) => (
            <button key={label} onClick={action}>
              <span className={`quick-icon ${color}`}>
                <Icon name={icon} size={20} />
              </span>
              <span>
                <b>{label}</b>
                <small>{hint}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="metric-row">
          <button onClick={() => go('expenses')}>
            <span className="metric-icon expense-bg">
              <Icon name="wallet" size={18} />
            </span>
            <span>
              <small>Today’s expenses</small>
              <b>{report ? money(report.expenses) : '—'}</b>
            </span>
            <Icon name="chevron" size={15} />
          </button>
          <button onClick={() => go('reports')}>
            <span className="metric-icon due-bg">
              <Icon name="chart" size={18} />
            </span>
            <span>
              <small>Reports & insights</small>
              <b>View performance</b>
            </span>
            <Icon name="chevron" size={15} />
          </button>
        </div>
        <div className="section-head">
          <h2>Recent bills</h2>
          <button onClick={() => go('bills')}>
            View all <Icon name="chevron" size={14} />
          </button>
        </div>
        <ListState {...bills} retry={bills.refresh} />
        <section className="list-card">
          {bills.docs.slice(0, 5).map((bill, index) => {
            const name =
              typeof bill.customer === 'object' && bill.customer
                ? bill.customer.name
                : bill.customerName || 'Walk-in customer'
            return (
              <button key={bill.id} className="bill-row" onClick={() => go('bill-detail', bill.id)}>
                <span className={`customer-avatar av${index % 4}`}>
                  {name.slice(0, 2).toUpperCase()}
                </span>
                <span className="bill-info">
                  <b>{name}</b>
                  <small>{bill.invoiceNumber}</small>
                </span>
                <span className="bill-amount">
                  <b>{money(Number(bill.total || 0))}</b>
                  <small>{bill.paymentStatus}</small>
                </span>
                <Icon name="chevron" size={14} />
              </button>
            )
          })}
          {!bills.loading && !bills.docs.length && !bills.error && (
            <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
              <span className="quick-icon green">
                <Icon name="bill" size={22} />
              </span>
              <b className="text-xs">Your first bill starts here</b>
              <p className="text-xs text-[var(--muted)]">Create a bill or ask Dukaan AI to help.</p>
              <button
                className="mt-1 text-xs font-bold text-[var(--green-dark)]"
                onClick={() => setCreate(true)}
              >
                + Create a bill
              </button>
            </div>
          )}
        </section>
      </main>
      {quick && (
        <Modal
          title={
            quick === 'products'
              ? 'Add product'
              : quick === 'customers'
                ? 'Add customer'
                : 'Record expense'
          }
          close={() => setQuick(null)}
        >
          <RecordEditor
            resource={quick}
            onSaved={() => {
              setQuick(null)
              setVersion((value) => value + 1)
              bills.refresh()
            }}
          />
        </Modal>
      )}
      {create && (
        <Modal title="Create bill" close={() => setCreate(false)}>
          <BillEditor onSaved={(id) => go('invoice', id)} />
        </Modal>
      )}
    </div>
  )
}
export function BillsModule({ header, go }: { header: React.ReactNode; go: Go }) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState(''),
    [create, setCreate] = useState(false),
    list = useList('bills', `search=${encodeURIComponent(search)}&status=${status}`, page)
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <div className="flex flex-wrap gap-3">
          <input
            className={`${input} flex-1`}
            aria-label="Search bills"
            placeholder="Invoice or customer name"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
          <button className={button} onClick={() => setCreate(true)}>
            New bill
          </button>
        </div>
        <select
          className={input}
          aria-label="Filter payment status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value)
            setPage(1)
          }}
        >
          <option value="">All bills</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Due / partial</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <ListState {...list} retry={list.refresh} />
        <section className="divide-y rounded-2xl border bg-white">
          {list.docs.map((bill) => (
            <button
              key={bill.id}
              className="flex w-full justify-between gap-4 p-4 text-left text-sm"
              onClick={() => go('bill-detail', bill.id)}
            >
              <span>
                <b>{bill.invoiceNumber}</b>
                <small className="mt-1 block text-zinc-500">
                  {typeof bill.customer === 'object' && bill.customer
                    ? bill.customer.name
                    : bill.customerName || 'Walk-in'}{' '}
                  · {bill.paymentStatus}
                </small>
              </span>
              <span className="text-right">
                <b>{money(Number(bill.total || 0))}</b>
                <small className="mt-1 block text-zinc-500">
                  Due {money(Number(bill.balanceDue || 0))}
                </small>
              </span>
            </button>
          ))}
          {!list.loading && !list.error && !list.docs.length && (
            <p className="p-5 text-sm text-zinc-500">No bills match this filter.</p>
          )}
        </section>
        <Pager page={page} pages={list.totalPages} total={list.totalDocs} onPage={setPage} />
      </main>
      {create && (
        <Modal title="Create bill" close={() => setCreate(false)}>
          <BillEditor onSaved={(id) => go('invoice', id)} />
        </Modal>
      )}
    </div>
  )
}
