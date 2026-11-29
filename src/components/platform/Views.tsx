'use client'
import { useState } from 'react'
import type { Plan, PlatformSetting } from '@/payload-types'
import type { ProviderIntegration } from '@/lib/provider-catalog'
import { modelIssue } from '@/lib/provider-catalog'
import type {
  PlatformOverview,
  PlatformShop,
  PlatformSubscription,
  PlatformUsage,
  PlatformAudit,
  PlatformAnalytics,
  PlatformLocation,
} from '@/lib/platform-console'
import { Icon } from '../shop/ShopIcon'
import ProviderDelete from '../ProviderDelete'
import { SettingsForm } from './forms'
import {
  Badge,
  Status,
  Metric,
  Empty,
  DataTable,
  Cell,
  Trend,
  Distribution,
  panel,
  primary,
  secondary,
  date,
  currency,
  number,
  muted,
} from './ui'

export function ShopTable({
  shops,
  open,
  edit,
}: {
  shops: PlatformShop[]
  open: (id: string) => void
  edit?: (shop: PlatformShop) => void
}) {
  return (
    <DataTable
      headings={['Shop / Owner', 'Contact', 'Plan', 'Status', 'Joined on', 'Actions']}
      empty={!shops.length}
    >
      {shops.map((shop) => (
        <tr key={shop.id} className="hover:bg-[#F3FAF5]/50">
          <Cell>
            <button onClick={() => open(shop.id)} className="flex items-center gap-3 text-left">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#E8F8EE] text-[#087C38]">
                <Icon name="store" size={20} />
              </span>
              <span>
                <b className="block text-[#17231C]">{shop.name}</b>
                <span className="mt-1 block text-[11px]">{shop.ownerName}</span>
              </span>
            </button>
          </Cell>
          <Cell>
            <span className="whitespace-nowrap">{shop.phone}</span>
            <span className="mt-1 block text-[10px]">{shop.ownerEmail}</span>
          </Cell>
          <Cell>
            <Badge tone="gray">{shop.planName || 'Not assigned'}</Badge>
          </Cell>
          <Cell>
            <Status value={shop.status} />
            <span className="mt-1.5 block text-[10px] text-[#717B74]">
              {shop.subscriptionStatus || 'No subscription'}
            </span>
          </Cell>
          <Cell>
            <span className="whitespace-nowrap">{date(shop.createdAt)}</span>
          </Cell>
          <Cell>
            <div className="flex items-center gap-1">
              <button
                aria-label={`View ${shop.name}`}
                className="grid size-10 place-items-center rounded-lg hover:bg-[#E8F8EE]"
                onClick={() => open(shop.id)}
              >
                <Icon name="eye" size={17} />
              </button>
              {edit && (
                <button
                  aria-label={`Edit ${shop.name}`}
                  className="grid size-10 place-items-center rounded-lg hover:bg-[#E8F8EE]"
                  onClick={() => edit(shop)}
                >
                  <Icon name="edit" size={17} />
                </button>
              )}
            </div>
          </Cell>
        </tr>
      ))}
    </DataTable>
  )
}
export function OverviewView({
  overview,
  navigate,
}: {
  overview: PlatformOverview
  navigate: (location: PlatformLocation) => void
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total Shops" value={number(overview.shops)} icon="store" />
        <Metric label="Active Shops" value={number(overview.activeShops)} icon="store" />
        <Metric label="Total Subscriptions" value={number(overview.subscriptions)} icon="box" />
        <Metric
          label="Voice Sessions"
          value={number(overview.voiceCalls)}
          icon="mic"
          detail="Started in selected period · excludes tests"
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Trend title="Shop growth" points={overview.growth} />
        <Distribution items={overview.distribution} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Trend title="Voice usage trends" points={overview.voiceTrend} />
        <section className={`${panel} p-5`}>
          <h2 className="text-sm font-extrabold">Recorded subscription payments</h2>
          <p className="mt-5 text-3xl font-extrabold">{currency(overview.revenue)}</p>
          <p className={`mt-3 ${muted}`}>
            Amounts recorded as paid on assignments created in the selected period. This is not MRR
            or verified payment settlement.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#E4EAE5] pt-4">
            <div>
              <p className={muted}>Service events</p>
              <b>{number(overview.aiUsage)}</b>
            </div>
            <div>
              <p className={muted}>Expiring in 7 days</p>
              <b>{number(overview.expiring)}</b>
            </div>
          </div>
        </section>
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-extrabold">Recent shopkeepers</h2>
          <button
            className="text-xs font-bold text-[#087C38]"
            onClick={() => navigate({ view: 'shops' })}
          >
            View all shops →
          </button>
        </div>
        <ShopTable shops={overview.latest} open={(shop) => navigate({ view: 'shops', shop })} />
      </section>
      <section className={`${panel} p-5`}>
        <h2 className="mb-4 text-sm font-extrabold">Recent platform activity</h2>
        {overview.activity.length ? (
          <ul className="divide-y divide-[#E4EAE5]">
            {overview.activity.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-xs">
                <span>
                  <b>{item.action}</b>
                  <span className="ml-2 text-[#717B74]">
                    {item.actorName} {item.shopName && `· ${item.shopName}`}
                  </span>
                </span>
                <time className="text-[#717B74]">{date(item.createdAt, true)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="No recent administration activity." />
        )}
      </section>
    </div>
  )
}
export function SubscriptionTable({
  rows,
  manage,
}: {
  rows: PlatformSubscription[]
  manage: (row: PlatformSubscription) => void
}) {
  return (
    <DataTable
      headings={['Shop', 'Plan', 'Start date', 'End date', 'Status', 'Payment / Amount', 'Actions']}
      empty={!rows.length}
    >
      {rows.map((s) => (
        <tr key={s.id}>
          <Cell>
            <b className="text-[#17231C]">{s.shopName}</b>
          </Cell>
          <Cell>
            <Badge tone="gray">{s.planName}</Badge>
          </Cell>
          <Cell>{date(s.startsAt)}</Cell>
          <Cell>{date(s.endsAt)}</Cell>
          <Cell>
            <Status value={s.effectiveStatus} />
          </Cell>
          <Cell>
            <span className="block font-bold">{currency(s.amountPaid || 0)}</span>
            <span className="mt-1 block text-[10px]">
              {s.paymentStatus} · {s.paymentReference || 'No reference'}
            </span>
          </Cell>
          <Cell>
            <button className="min-h-10 font-bold text-[#087C38]" onClick={() => manage(s)}>
              Manage
            </button>
          </Cell>
        </tr>
      ))}
    </DataTable>
  )
}
export function PlansView({
  rows,
  edit,
  subscribers,
}: {
  rows: Plan[]
  edit: (p: Plan) => void
  subscribers: (p: Plan) => void
}) {
  return rows.length ? (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((p) => (
        <section key={p.id} className={`${panel} flex flex-col p-6`}>
          <div className="flex items-center justify-between">
            <span className="rounded-xl bg-[#E8F8EE] p-2.5 text-[#087C38]">
              <Icon name="box" size={22} />
            </span>
            <Badge tone={p.active ? 'green' : 'gray'}>{p.active ? 'Available' : 'Inactive'}</Badge>
          </div>
          <h2 className="mt-5 text-lg font-extrabold">{p.name}</h2>
          <p className="mt-1 text-xs text-[#717B74]">{p.code}</p>
          <p className="mt-4 text-3xl font-extrabold tracking-tight">{currency(p.price)}</p>
          <p className="mt-2 text-xs text-[#717B74]">
            {p.billingCycle} · {p.durationDays} days · {p.currency}
          </p>
          <ul className="my-5 flex-1 space-y-3 border-y border-[#E4EAE5] py-5 text-xs text-[#526058]">
            {[
              `${number(p.voiceMinutes)} voice minutes`,
              `${number(p.aiRequests)} AI requests`,
              `${p.maxUsers} users · ${p.maxShops} shops`,
              `${number(p.maxProducts)} products · ${number(p.maxBills)} bills`,
              p.whatsappEnabled ? 'WhatsApp included' : 'WhatsApp not included',
              p.reportsEnabled ? 'Reports included' : 'Reports not included',
            ].map((s) => (
              <li key={s} className="flex items-center gap-2">
                <Icon name="check" size={14} />
                {s}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button className={`${secondary} flex-1`} onClick={() => edit(p)}>
              Edit plan
            </button>
            <button className={secondary} onClick={() => subscribers(p)}>
              Subscribers
            </button>
          </div>
        </section>
      ))}
    </div>
  ) : (
    <Empty text="No plans found." hint="Add a plan to begin assigning subscriptions." />
  )
}
export function ProvidersView({
  rows,
  configured,
  analytics,
  configure,
  test,
  testingId,
  refresh,
  notify,
}: {
  rows: ProviderIntegration[]
  configured: Record<string, boolean>
  analytics?: PlatformAnalytics | null
  configure: (item: ProviderIntegration) => void
  test: (item: ProviderIntegration) => void
  testingId: string | null
  refresh: () => Promise<void>
  notify: (s: string) => void
}) {
  return (
    <div className="space-y-3">
      {rows.length ? (
        rows.map((item) => {
          const issue = modelIssue(item.provider, item.capability, item.model || ''),
            usage = analytics?.breakdown.find(
              (r) => r.label === item.provider && r.capability === item.capability,
            )
          return (
            <section key={item.id} className={`${panel} p-5`}>
              <div className="flex flex-wrap items-start gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#E8F8EE] text-[#087C38]">
                  <Icon
                    name={
                      item.provider === 'whatsapp'
                        ? 'whatsapp'
                        : item.provider === 'firebase'
                          ? 'shield'
                          : 'spark'
                    }
                    size={26}
                  />
                </span>
                <div className="min-w-40 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold capitalize">
                      {item.provider === 'google'
                        ? 'Google TTS'
                        : item.provider === 'firebase'
                          ? 'Firebase Authentication'
                          : item.provider}
                    </h2>
                    {item.isDefault && <Badge>Default</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-[#717B74]">
                    {item.capability.toUpperCase()} ·{' '}
                    {item.provider === 'agora'
                      ? 'Real-time voice transport'
                      : item.provider === 'firebase'
                        ? 'Phone OTP integration'
                        : item.provider === 'whatsapp'
                          ? 'Business messaging'
                          : 'AI processing'}
                  </p>
                </div>
                <div className="space-y-2">
                  <Badge
                    tone={
                      !item.enabled
                        ? 'gray'
                        : !configured[item.id] || issue
                          ? 'amber'
                          : item.lastStatus === 'error'
                            ? 'red'
                            : item.lastStatus === 'untested'
                              ? 'gray'
                              : 'green'
                    }
                  >
                    {!item.enabled
                      ? 'Disabled'
                      : !configured[item.id]
                        ? 'Needs credentials'
                        : issue
                          ? 'Review model'
                          : item.lastStatus === 'credentials_verified'
                            ? 'Credentials verified'
                            : item.lastStatus === 'connected'
                              ? 'Service tested'
                              : item.lastStatus === 'error'
                                ? 'Test failed'
                                : 'Not tested'}
                  </Badge>
                  <p className="text-[10px] text-[#717B74]">
                    {configured[item.id] ? 'Configured' : 'Not configured'}
                  </p>
                </div>
                <div className="min-w-28">
                  <p className="text-[10px] font-bold text-[#717B74]">Model</p>
                  <p className="mt-1 text-xs">{item.model || 'Not applicable'}</p>
                </div>
                <div className="min-w-24">
                  <p className="text-[10px] font-bold text-[#717B74]">Usage · selected period</p>
                  <p className="mt-1 text-xs font-bold">{number(usage?.count || 0)} events</p>
                </div>
                <div className="flex gap-2">
                  <button
                    className={secondary}
                    onClick={() => configure(item)}
                    aria-label={`Configure ${item.provider} ${item.capability}`}
                  >
                    <Icon name="edit" size={16} />
                    Configure
                  </button>
                  <button
                    className={secondary}
                    onClick={() => test(item)}
                    disabled={testingId !== null || !configured[item.id] || Boolean(issue)}
                  >
                    {testingId === item.id ? 'Testing…' : 'Test connection'}
                  </button>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4EAE5] pt-3">
                <p className="text-[10px] text-[#717B74]">
                  Last tested: {date(item.lastTestedAt, true)} · Enabled:{' '}
                  {item.enabled ? 'Yes' : 'No'} · A configuration or credential test does not prove
                  live microphone or delivery readiness.
                </p>
                <ProviderDelete
                  integration={item}
                  onDeleted={async () => {
                    await refresh()
                    notify('Integration deleted. Shared credentials were preserved.')
                  }}
                />
              </div>
              {(issue || item.lastError) && (
                <p className="mt-3 text-xs text-[#D97706]">{issue || item.lastError}</p>
              )}
            </section>
          )
        })
      ) : (
        <Empty
          text="No integrations in this module."
          hint="Add a provider configuration to get started."
        />
      )}
    </div>
  )
}
export function AnalyticsView({
  analytics,
  rows,
}: {
  analytics: PlatformAnalytics
  rows: PlatformUsage[]
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Service events" value={number(analytics.requests)} icon="spark" />
        <Metric
          label="Estimated voice minutes"
          value={number(analytics.voiceSeconds / 60)}
          icon="mic"
        />
        <Metric label="Unsuccessful / pending" value={number(analytics.failures)} icon="clock" />
        <Metric
          label="Average recorded latency"
          value={
            analytics.latencyMs == null ? 'Not available' : `${number(analytics.latencyMs)} ms`
          }
          icon="chart"
        />
      </div>
      <p className={muted}>
        Usage units differ by capability. STT/TTS seconds are estimates; LLM and WhatsApp units are
        requests/messages. Latency covers recorded service operations, not microphone, RTC or
        first-audio latency. An unsuccessful event can still be pending.
      </p>
      <div className="grid gap-5 xl:grid-cols-2">
        <section>
          <h2 className="mb-3 text-sm font-extrabold">Provider breakdown</h2>
          <DataTable
            headings={['Provider / Capability', 'Events', 'Units', 'Unsuccessful']}
            empty={!analytics.breakdown.length}
          >
            {analytics.breakdown.map((r) => (
              <tr key={`${r.label}-${r.capability}`}>
                <Cell>
                  {r.label} · {r.capability?.toUpperCase()}
                </Cell>
                <Cell>{number(r.count)}</Cell>
                <Cell>{number(r.units || 0)}</Cell>
                <Cell>{number(r.failures || 0)}</Cell>
              </tr>
            ))}
          </DataTable>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-extrabold">Most active shops · top 20</h2>
          <DataTable headings={['Shop', 'Events', 'Unsuccessful']} empty={!analytics.shops.length}>
            {analytics.shops.map((r, i) => (
              <tr key={`${r.label}-${i}`}>
                <Cell>{r.label}</Cell>
                <Cell>{number(r.count)}</Cell>
                <Cell>{number(r.failures || 0)}</Cell>
              </tr>
            ))}
          </DataTable>
        </section>
      </div>
      <section>
        <h2 className="mb-3 text-sm font-extrabold">Service history</h2>
        <DataTable
          headings={['Shop', 'Capability', 'Provider', 'Units', 'Result', 'Latency', 'Time']}
          empty={!rows.length}
        >
          {rows.map((r) => (
            <tr key={r.id}>
              <Cell>{r.shopName}</Cell>
              <Cell>{r.capability.toUpperCase()}</Cell>
              <Cell>{r.provider}</Cell>
              <Cell>{number(r.units)}</Cell>
              <Cell>
                <Badge tone={r.success ? 'green' : 'amber'}>
                  {r.success ? 'Success' : r.errorCode || 'Pending / failed'}
                </Badge>
              </Cell>
              <Cell>{r.latencyMs == null ? 'Not recorded' : `${number(r.latencyMs)} ms`}</Cell>
              <Cell>{date(r.createdAt, true)}</Cell>
            </tr>
          ))}
        </DataTable>
      </section>
    </div>
  )
}
export function AuditView({ rows }: { rows: PlatformAudit[] }) {
  return (
    <DataTable
      headings={['Timestamp', 'Administrator', 'Action', 'Target shop', 'Details']}
      empty={!rows.length}
    >
      {rows.map((r) => (
        <tr key={r.id}>
          <Cell>{date(r.createdAt, true)}</Cell>
          <Cell>
            <b className="block text-[#17231C]">{r.actorName}</b>
            <span className="mt-1 block text-[10px]">{r.actorEmail}</span>
          </Cell>
          <Cell>
            <span className="font-semibold">{r.action}</span>
          </Cell>
          <Cell>{r.shopName || 'Platform'}</Cell>
          <Cell>
            <details>
              <summary className="cursor-pointer font-bold text-[#087C38]">View metadata</summary>
              <pre className="mt-2 max-w-64 whitespace-pre-wrap break-words text-[10px]">
                {JSON.stringify(r.metadata || {}, null, 2)}
              </pre>
            </details>
          </Cell>
        </tr>
      ))}
    </DataTable>
  )
}
export type ShopDetailData = {
  shop: PlatformShop
  counts: { products: number; customers: number; bills: number; voiceCalls: number }
  analytics: PlatformAnalytics
  subscriptions: PlatformSubscription[]
  audit: PlatformAudit[]
}
export function ShopDetailView({
  data,
  tab,
  onTab,
  edit,
  assign,
  manage,
  toggle,
  reset,
  back,
}: {
  data: ShopDetailData
  tab: string
  onTab: (tab: string) => void
  edit: () => void
  assign: () => void
  manage: (s: PlatformSubscription) => void
  toggle: () => void
  reset: () => void
  back: () => void
}) {
  const shop = data.shop
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <button className={secondary} onClick={back} aria-label="Back to shopkeepers">
          <Icon name="back" size={18} />
        </button>
        <span className="grid size-12 place-items-center rounded-xl bg-[#087C38] text-white">
          <Icon name="store" size={26} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-extrabold">{shop.name}</h1>
          <p className="mt-1 break-all text-[10px] text-[#717B74]">ID: {shop.id}</p>
        </div>
        <Status value={shop.status} />
        <button className={secondary} onClick={edit}>
          <Icon name="edit" size={16} />
          Edit Shop
        </button>
      </div>
      <div
        className="flex gap-5 overflow-x-auto border-b border-[#E4EAE5]"
        role="tablist"
        aria-label="Shop details"
      >
        {['overview', 'subscription', 'usage', 'settings', 'audit'].map((t) => (
          <button
            role="tab"
            aria-selected={tab === t}
            key={t}
            onClick={() => onTab(t)}
            className={`min-h-11 whitespace-nowrap border-b-2 px-1 text-xs font-bold capitalize ${tab === t ? 'border-[#087C38] text-[#087C38]' : 'border-transparent text-[#717B74]'}`}
          >
            {t === 'audit' ? 'Audit history' : t}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className={`${panel} p-5`}>
            <h2 className="text-sm font-extrabold">Shop details</h2>
            <dl className="mt-5 space-y-4">
              {[
                ['Owner', shop.ownerName],
                ['Email', shop.ownerEmail],
                ['Phone', shop.phone],
                ['Owner mobile', shop.ownerPhone],
                ['Address', shop.address || 'Not provided'],
                ['GSTIN', shop.gstin || 'Not provided'],
                ['Created', date(shop.createdAt)],
                ['Plan', shop.planName || 'Not assigned'],
                ['Subscription', shop.subscriptionStatus || 'No subscription'],
              ].map(([k, v]) => (
                <div className="flex gap-3 text-xs" key={k}>
                  <dt className="w-24 shrink-0 text-[#717B74]">{k}</dt>
                  <dd className="break-words font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className={`${panel} p-5`}>
            <h2 className="text-sm font-extrabold">Usage & records</h2>
            <dl className="mt-4 divide-y divide-[#E4EAE5]">
              {[
                ['Voice sessions (30 days)', data.counts.voiceCalls],
                ['Bills created (all time)', data.counts.bills],
                ['Products (current)', data.counts.products],
                ['Customers (current)', data.counts.customers],
                ['AI requests (30 days)', data.analytics.aiRequests],
                ['WhatsApp units (30 days)', data.analytics.whatsapp],
              ].map(([k, v]) => (
                <div
                  key={String(k)}
                  className="flex items-center justify-between gap-3 py-4 text-xs"
                >
                  <dt className="text-[#526058]">{k}</dt>
                  <dd className="text-lg font-extrabold">{number(Number(v))}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      )}
      {tab === 'subscription' && (
        <>
          <button className={`${primary} mb-3`} onClick={assign}>
            Assign / change plan
          </button>
          <SubscriptionTable rows={data.subscriptions} manage={manage} />
          <p className={`mt-3 ${muted}`}>
            Latest 20 assignments. Full filtered history is available in Subscriptions.
          </p>
        </>
      )}
      {tab === 'usage' && (
        <>
          <AnalyticsView analytics={data.analytics} rows={[]} />
          <p className={muted}>Last 30 days. Open Usage Analytics for paginated event details.</p>
        </>
      )}
      {tab === 'audit' && <AuditView rows={data.audit} />}
      {tab === 'settings' && (
        <section className={`${panel} space-y-5 p-6`}>
          <h2 className="font-bold">Shop access & profile</h2>
          <p className={muted}>
            Shop: {shop.status}. Owner account: {shop.ownerActive ? 'Active' : 'Disabled'}.
            Suspending shop access preserves all business records. Reactivating a shop does not
            enable a separately disabled owner.
          </p>
          <div className="flex flex-wrap gap-3">
            <button className={secondary} onClick={edit}>
              Edit shop profile
            </button>
            <button className={secondary} onClick={toggle}>
              {shop.status === 'suspended' ? 'Activate shop access' : 'Suspend shop access'}
            </button>
            <button className={secondary} onClick={reset}>
              Prepare secure access reset
            </button>
          </div>
          <p className={muted}>
            Private customer and invoice details are not exposed here. Platform administration does
            not automatically grant access to shop business records.
          </p>
        </section>
      )}
    </div>
  )
}
export function PlatformSettingsView({
  initial,
  onSaved,
  navigate,
  version,
}: {
  initial?: PlatformSetting
  onSaved: (s: string) => void
  navigate: (v: PlatformLocation) => void
  version: number
}) {
  const [tab, setTab] = useState('general')
  return (
    <div className="grid items-start gap-5 md:grid-cols-[210px_1fr]">
      <nav className={`${panel} space-y-1 p-3`} aria-label="Platform settings sections">
        {['general', 'voice & language', 'billing & payments', 'security', 'advanced'].map((t) => (
          <button
            key={t}
            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-xs font-semibold capitalize ${tab === t ? 'bg-[#E8F8EE] text-[#087C38]' : 'text-[#526058] hover:bg-[#F3FAF5]'}`}
            onClick={() => setTab(t)}
          >
            <Icon
              name={t === 'security' ? 'shield' : t === 'voice & language' ? 'mic' : 'settings'}
              size={16}
            />
            {t}
          </button>
        ))}
      </nav>
      <section className={`${panel} p-5 sm:p-7`}>
        {tab === 'general' || tab === 'advanced' ? (
          <SettingsForm
            key={`${initial?.id}-${version}-${tab}`}
            initial={initial}
            onSaved={onSaved}
          />
        ) : tab === 'voice & language' ? (
          <div className="space-y-4">
            <h2 className="font-bold">Voice & language</h2>
            <p className={muted}>
              Configure the default engine, Hindi/English locales and provider stages in the
              existing voice settings. Engine readiness and live-session test results are shown
              separately.
            </p>
            <button className={primary} onClick={() => navigate({ view: 'voice-engines' })}>
              Open AI Voice Engines
            </button>
          </div>
        ) : tab === 'billing & payments' ? (
          <div className="space-y-4">
            <h2 className="font-bold">Billing & payments</h2>
            <p className={muted}>
              Plans define usage limits. Paid or waived subscription assignments are recorded
              manually with an approval reference. No payment gateway settlement is implied.
            </p>
            <button className={secondary} onClick={() => navigate({ view: 'plans' })}>
              Manage plans
            </button>
            <button className={secondary} onClick={() => navigate({ view: 'subscriptions' })}>
              Manage subscriptions
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-bold">Security</h2>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="font-bold">Platform session</dt>
                <dd className={muted}>
                  8 hours · active administrator required on each platform API request.
                </dd>
              </div>
              <div>
                <dt className="font-bold">Shop session</dt>
                <dd className={muted}>
                  Separate 14-day realm. Platform login does not create a shop session.
                </dd>
              </div>
              <div>
                <dt className="font-bold">Provider secrets</dt>
                <dd className={muted}>
                  Encrypted at rest, write-only credential fields. Empty fields preserve saved
                  values.
                </dd>
              </div>
            </dl>
            <button className={secondary} onClick={() => navigate({ view: 'audit' })}>
              Review audit logs
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
