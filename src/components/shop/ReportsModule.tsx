'use client'
import { Icon, type IconName } from './ShopIcon'
import { useEffect, useMemo, useState } from 'react'
import { periodRange, money, type Period } from '@/lib/shop-utils'
import {
  shopAPI,
  useRecordUpdates,
  download,
  button,
  ErrorBox,
  ModuleIntro,
  tabs,
  tab,
} from './client'
type Summary = {
  sales: number
  expenses: number
  dues: number
  billCount: number
  averageBill: number
  grossProfit: number
  daily: Array<{ date: string; sales: number; expenses: number }>
}
export default function ReportsModule({ header }: { header: React.ReactNode }) {
  const [period, setPeriod] = useState<Period>('Week'),
    [data, setData] = useState<Summary | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [version, setVersion] = useState(0)
  useRecordUpdates(() => setVersion((value) => value + 1))
  const range = useMemo(() => periodRange(period), [period, version]),
    query = `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    setData(null)
    shopAPI(`/app-api/reports/summary?${query}`)
      .then((data) => {
        if (current) setData(data)
      })
      .catch((error) => {
        if (current) setError(error.message)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [query, version])
  return (
    <div>
      {header}
      <main className="content space-y-4">
        <ModuleIntro
          title="A clearer picture of your shop"
          description="Real numbers. Better everyday decisions."
          icon="chart"
        />
        <div className={tabs}>
          {(['Day', 'Week', 'Month'] as Period[]).map((value) => (
            <button key={value} className={tab(value === period)} onClick={() => setPeriod(value)}>
              {value}
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-500">
          Indian Standard Time ·{' '}
          {new Date(range.from).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}–
          {new Date(range.to).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}
        </p>
        {loading && <p role="status">Loading report…</p>}
        <ErrorBox error={error} retry={() => setVersion((value) => value + 1)} />
        {data && (
          <>
            <section className="report-card">
              <div className="report-title">
                <div>
                  <small>
                    {period === 'Day' ? 'Today’s' : `Last ${period === 'Week' ? '7' : '30'} days’`}{' '}
                    sales
                  </small>
                  <strong>{money(data.sales)}</strong>
                </div>
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-green-50 text-[var(--green)]">
                  <Icon name="chart" size={22} />
                </span>
              </div>
              <svg
                role="img"
                aria-label="Daily sales chart"
                viewBox={`0 0 ${Math.max(data.daily.length, 1) * 32} 135`}
                className="mt-5 h-40 w-full"
                preserveAspectRatio="none"
              >
                <line x1="0" y1="116" x2={data.daily.length * 32} y2="116" stroke="#e7ece8" />
                {data.daily.map((day, index) => {
                  const max = Math.max(...data.daily.map((value) => value.sales), 1),
                    height = (day.sales / max) * 100
                  return (
                    <g key={day.date}>
                      <title>
                        {day.date}: {money(day.sales)}
                      </title>
                      <rect
                        x={index * 32 + 5}
                        y={116 - height}
                        width="22"
                        height={height}
                        rx="4"
                        fill={day.sales === max ? '#16a34a' : '#cfead8'}
                      />
                      <text
                        x={index * 32 + 16}
                        y="132"
                        textAnchor="middle"
                        fontSize={data.daily.length > 14 ? '6' : '8'}
                        fill="#718078"
                      >
                        {day.date.slice(8)}
                      </text>
                    </g>
                  )
                })}
              </svg>
              {!data.billCount && (
                <p className="mt-3 text-center text-[11px] text-[var(--muted)]">
                  Your sales chart will grow with every bill.
                </p>
              )}
            </section>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ['Expenses', money(data.expenses), 'wallet', 'bg-orange-50 text-orange-500'],
                  [
                    'Net after expenses',
                    money(data.grossProfit),
                    'rupee',
                    'bg-green-50 text-green-600',
                  ],
                  ['Dues on period bills', money(data.dues), 'clock', 'bg-amber-50 text-amber-600'],
                  ['Bills', data.billCount, 'bill', 'bg-purple-50 text-purple-500'],
                ] as [string, string | number, IconName, string][]
              ).map(([label, value, icon, color]) => (
                <section key={label} className="rounded-[18px] border bg-white p-4">
                  <span className={`mb-3 grid h-8 w-8 place-items-center rounded-xl ${color}`}>
                    <Icon name={icon} size={17} />
                  </span>
                  <p className="text-[10px] text-[var(--muted)]">{label}</p>
                  <strong className="mt-1 block break-words text-lg font-extrabold">{value}</strong>
                </section>
              ))}
            </div>
            <details className="list-card">
              <summary className="cursor-pointer px-4 py-3 text-xs font-bold">
                Daily breakdown · average bill {money(data.averageBill)}
              </summary>
              <div className="divide-y border-t">
                {data.daily.map((day) => (
                  <div key={day.date} className="flex justify-between px-4 py-3 text-[11px]">
                    <span className="text-[var(--muted)]">
                      {new Date(day.date + 'T12:00:00Z').toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                    <b>{money(day.sales)}</b>
                  </div>
                ))}
              </div>
            </details>
            <p className="text-xs leading-5 text-zinc-500">
              Cancelled bills are excluded. Net after expenses is sales minus recorded expenses; it
              is not a cost-of-goods profit calculation.
            </p>
            <button
              className={`${button} w-full`}
              onClick={async () => {
                try {
                  await download(
                    `/app-api/reports/summary?${query}&format=csv`,
                    'dukaan-report.csv',
                  )
                } catch (error) {
                  setError(String(error))
                }
              }}
            >
              <Icon name="download" size={17} /> Download detailed report (CSV)
            </button>
          </>
        )}
      </main>
    </div>
  )
}
