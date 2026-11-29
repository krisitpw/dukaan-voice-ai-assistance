'use client'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../shop/ShopIcon'
import { Modal } from '../shop/client'
import type { Aggregate } from '@/lib/platform-console'

export const panel = 'rounded-2xl border border-[#E4EAE5] bg-white shadow-[0_2px_8px_#17231c04]'
export const input =
  'min-h-11 min-w-0 rounded-lg border border-[#dce3de] bg-white px-3 py-2.5 text-sm text-[#17231C] outline-none transition placeholder:text-[#8a938d] focus:border-[#087C38] focus:ring-2 focus:ring-[#E8F8EE] disabled:opacity-60'
export const primary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#087C38] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#064E36] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087C38] disabled:cursor-not-allowed disabled:opacity-50'
export const secondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#E4EAE5] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#384b3f] transition hover:bg-[#F3FAF5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087C38] disabled:opacity-50'
export const muted = 'text-xs leading-6 text-[#717B74]'
export const currency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
export const number = (value: number) =>
  Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const date = (value?: string | null, time = false) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
      })
    : 'Not available'
export function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span
        className={`grid size-10 shrink-0 place-items-center rounded-xl text-white ${inverse ? 'bg-[#16A34A]/60' : 'bg-[#087C38]'}`}
      >
        <Icon name="store" size={25} />
      </span>
      <span>
        <b
          className={`block text-xl font-extrabold tracking-tight ${inverse ? 'text-white' : 'text-[#17231C]'}`}
        >
          Dukaan <span className={inverse ? 'text-[#86efac]' : 'text-[#16A34A]'}>AI</span>
        </b>
        <span
          className={`mt-0.5 block text-[8px] font-bold uppercase tracking-[.18em] ${inverse ? 'text-white/70' : 'text-[#717B74]'}`}
        >
          Platform console
        </span>
      </span>
    </span>
  )
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-2 text-xs font-bold text-[#354a3c] [&_input]:w-full [&_select]:w-full [&_textarea]:w-full">
      {label}
      {children}
    </label>
  )
}
export function Badge({
  children,
  tone = 'green',
}: {
  children: ReactNode
  tone?: 'green' | 'gray' | 'red' | 'amber'
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${tone === 'gray' ? 'bg-[#f0f2f1] text-[#717B74]' : tone === 'red' ? 'bg-red-50 text-[#DC2626]' : tone === 'amber' ? 'bg-amber-50 text-[#D97706]' : 'bg-[#E8F8EE] text-[#087C38]'}`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  )
}
export function Status({ value }: { value?: string | null }) {
  const status = value || 'No subscription'
  return (
    <Badge
      tone={
        ['cancelled', 'expired', 'suspended', 'error', 'failed'].includes(status)
          ? 'red'
          : ['trial', 'scheduled', 'unpaid', 'untested'].includes(status)
            ? 'amber'
            : status === 'No subscription'
              ? 'gray'
              : 'green'
      }
    >
      {status.replaceAll('_', ' ')}
    </Badge>
  )
}
export function Metric({
  label,
  value,
  icon,
  detail,
}: {
  label: string
  value: ReactNode
  icon: IconName
  detail?: string
}) {
  return (
    <section className={`${panel} flex min-w-0 items-center gap-3 p-4 xl:p-5`}>
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#E8F8EE] text-[#087C38]">
        <Icon name={icon} size={22} />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#526058]">{label}</p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight">{value}</p>
        {detail && <p className="mt-1 text-[10px] text-[#717B74]">{detail}</p>}
      </div>
    </section>
  )
}
export function Empty({ text = 'No matching records.', hint }: { text?: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center px-5 py-12 text-center">
      <span className="mb-3 rounded-2xl bg-[#F3FAF5] p-3 text-[#087C38]">
        <Icon name="box" size={24} />
      </span>
      <p className="text-sm font-bold">{text}</p>
      {hint && <p className={`mt-2 max-w-sm ${muted}`}>{hint}</p>}
    </div>
  )
}
export function Loading() {
  return (
    <div role="status" aria-label="Loading platform data" className="space-y-4">
      <span className="sr-only">Loading platform data…</span>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <div
            key={n}
            className="h-24 animate-pulse rounded-2xl border border-[#E4EAE5] bg-white motion-reduce:animate-none"
          />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl border border-[#E4EAE5] bg-white motion-reduce:animate-none" />
    </div>
  )
}
export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return error ? (
    <div
      role="alert"
      className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-[#DC2626]"
    >
      <span>{error}</span>
      {retry && (
        <button className="font-bold underline" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null
}
export function DataTable({
  headings,
  children,
  empty = false,
}: {
  headings: string[]
  children: ReactNode
  empty?: boolean
}) {
  return (
    <div className={`${panel} overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#f4f6f5]">
            <tr>
              {headings.map((h) => (
                <th
                  scope="col"
                  key={h}
                  className="whitespace-nowrap border-b border-[#E4EAE5] px-4 py-3.5 font-bold text-[#35463b]"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {empty && <Empty hint="Try changing your search or filters." />}
    </div>
  )
}
export function Cell({ children }: { children: ReactNode }) {
  return (
    <td className="border-b border-[#edf0ee] px-4 py-4 align-middle text-[#526058]">{children}</td>
  )
}
export function Pager({
  page,
  pages,
  total,
  onPage,
}: {
  page: number
  pages: number
  total: number
  onPage: (p: number) => void
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#717B74]">
      <span>
        {number(total)} records · Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <button className={secondary} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button className={secondary} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  )
}
export function Search({
  value,
  onChange,
  placeholder = 'Search records…',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{placeholder}</span>
      <span className="pointer-events-none absolute left-3 top-3 text-[#717B74]">
        <Icon name="search" size={18} />
      </span>
      <input
        type="search"
        className={`${input} w-full pl-10`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  )
}
export function Dialog({
  title,
  children,
  close,
  busy = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  busy?: boolean
}) {
  return (
    <Modal title={title} close={busy ? () => {} : close} closeDisabled={busy}>
      {children}
    </Modal>
  )
}
export function DateFilter({
  days,
  from,
  to,
  onChange,
}: {
  days: string
  from: string
  to: string
  onChange: (v: { days?: string; from?: string; to?: string }) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Date range"
        className={`${input} w-auto`}
        value={days}
        onChange={(e) => onChange({ days: e.target.value, from: '', to: '' })}
      >
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option>
        <option value="custom">Custom dates</option>
      </select>
      {days === 'custom' && (
        <>
          <input
            aria-label="From date"
            type="date"
            className={`${input} w-auto`}
            value={from}
            onChange={(e) => onChange({ from: e.target.value })}
          />
          <input
            aria-label="To date"
            type="date"
            className={`${input} w-auto`}
            value={to}
            onChange={(e) => onChange({ to: e.target.value })}
          />
        </>
      )}
    </div>
  )
}
export function Trend({
  title,
  points,
}: {
  title: string
  points: { date: string; count: number }[]
}) {
  const max = Math.max(1, ...points.map((p) => Number(p.count))),
    values = points
      .map(
        (p, i) =>
          `${40 + (i / Math.max(1, points.length - 1)) * 510},${174 - (Number(p.count) / max) * 130}`,
      )
      .join(' ')
  return (
    <section className={`${panel} p-5`}>
      <h2 className="text-sm font-extrabold">{title}</h2>
      <p className="mt-1 text-[11px] text-[#717B74]">Daily activity · Asia/Kolkata</p>
      {!points.length ? (
        <Empty text="No activity in this period." />
      ) : (
        <>
          <svg
            viewBox="0 0 580 218"
            role="img"
            aria-label={`${title}: ${points.map((p) => `${p.date}: ${p.count}`).join(', ')}`}
            className="mt-5 h-52 w-full"
          >
            <path d="M40 40H550M40 84H550M40 128H550M40 174H550" stroke="#edf0ee" fill="none" />
            <polygon
              points={`40,174 ${values} ${points.length === 1 ? 40 : 550},174`}
              fill="#E8F8EE"
            />
            <polyline
              points={values}
              fill="none"
              stroke="#16A34A"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {points.map((p, i) => (
              <circle
                key={p.date}
                cx={40 + (i / Math.max(1, points.length - 1)) * 510}
                cy={174 - (Number(p.count) / max) * 130}
                r="3.5"
                fill="#087C38"
              />
            ))}
            <text x="40" y="204" fontSize="11" fill="#717B74">
              {points[0].date}
            </text>
            <text x="550" y="204" textAnchor="end" fontSize="11" fill="#717B74">
              {points.at(-1)!.date}
            </text>
            <text x="8" y="45" fontSize="11" fill="#717B74">
              {max}
            </text>
            <text x="8" y="178" fontSize="11" fill="#717B74">
              0
            </text>
          </svg>
          <details className="text-xs text-[#717B74]">
            <summary className="cursor-pointer">View chart data</summary>
            <ul className="mt-2 max-h-40 overflow-auto">
              {points.map((p) => (
                <li key={p.date}>
                  {p.date}: {number(p.count)}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}
export function Distribution({ items }: { items: Aggregate[] }) {
  const total = items.reduce((sum, r) => sum + Number(r.count), 0),
    colors = ['#087C38', '#16A34A', '#86d99e', '#c6edbc']
  let offset = 0
  return (
    <section className={`${panel} p-5`}>
      <h2 className="text-sm font-extrabold">Plan distribution</h2>
      <p className="mt-1 text-[11px] text-[#717B74]">Currently active and trial assignments</p>
      {!total ? (
        <Empty text="No active subscriptions." />
      ) : (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-5">
          <svg
            viewBox="0 0 160 160"
            className="size-44"
            role="img"
            aria-label={`${total} active subscriptions`}
          >
            <circle cx="80" cy="80" r="58" fill="none" stroke="#F3FAF5" strokeWidth="22" />
            {items.map((item, i) => {
              const part = (Number(item.count) / total) * 364.425,
                start = offset
              offset += part
              return (
                <circle
                  key={item.label}
                  cx="80"
                  cy="80"
                  r="58"
                  fill="none"
                  stroke={colors[i % colors.length]}
                  strokeWidth="22"
                  strokeDasharray={`${part} ${364.425 - part}`}
                  strokeDashoffset={-start}
                  transform="rotate(-90 80 80)"
                />
              )
            })}
            <text x="80" y="81" textAnchor="middle" fontSize="25" fontWeight="800" fill="#17231C">
              {number(total)}
            </text>
            <text x="80" y="100" textAnchor="middle" fontSize="9" fill="#717B74">
              Subscriptions
            </text>
          </svg>
          <ul className="min-w-32 flex-1 space-y-3">
            {items.map((r, i) => (
              <li className="flex items-center gap-2 text-xs" key={r.label}>
                <svg width="9" height="9" aria-hidden="true">
                  <circle cx="4" cy="4" r="4" fill={colors[i % colors.length]} />
                </svg>
                <span className="flex-1">{r.label}</span>
                <b>{Math.round((Number(r.count) / total) * 100)}%</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
