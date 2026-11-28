'use client'

import { useCallback, useEffect, useState } from 'react'
import VoiceProviderSettings from './voice/VoiceProviderSettings'
import ProviderEditor from './ProviderEditor'
import ProviderTest from './ProviderTest'
import ProviderDelete from './ProviderDelete'
import ServiceIntegrationEditor from './ServiceIntegrationEditor'
import { modelIssue, type ProviderIntegration as PlatformIntegration } from '@/lib/provider-catalog'
import type {
  Plan,
  Shop,
  Subscription,
  PlatformAuditLog,
  UsageEvent,
  PlatformSetting,
} from '@/payload-types'

const navigation = [
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'shops', label: 'Shopkeepers', icon: 'store' },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'card' },
  { id: 'plans', label: 'Plans & pricing', icon: 'layers' },
  { id: 'integrations', label: 'AI providers', icon: 'spark' },
  { id: 'voice-engines', label: 'AI Voice Engines', icon: 'mic' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'chat' },
  { id: 'firebase', label: 'Authentication', icon: 'shield' },
  { id: 'usage', label: 'Usage analytics', icon: 'chart' },
  { id: 'audit', label: 'Audit logs', icon: 'clock' },
  { id: 'settings', label: 'System settings', icon: 'settings' },
] as const
type View = (typeof navigation)[number]['id']
type Row =
  | Shop
  | Subscription
  | Plan
  | PlatformIntegration
  | PlatformAuditLog
  | UsageEvent
  | PlatformSetting
type Identity = { name: string; email: string; canReadBusinessRecords: boolean }
type Overview = {
  shops: number
  activeUsers: number
  subscriptions: number
  aiUsage: number
  revenue: number
  latest: Shop[]
}
const paths: Record<string, React.ReactNode> = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  store: (
    <>
      <path d="m3 9 2-6h14l2 6M4 11v10h16V11M3 9c0 4 4 4 4 0 0 4 5 4 5 0 0 4 5 4 5 0 0 4 4 4 4 0M9 21v-7h6v7" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5" />
    </>
  ),
  spark: (
    <>
      <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4M18 4h4" />
    </>
  ),
  chat: (
    <>
      <path d="M21 11a9 9 0 0 1-13 8L3 21l1-6a9 9 0 1 1 17-4Z" />
      <path d="M8 10h8M8 14h5" />
    </>
  ),
  shield: (
    <>
      <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  chart: (
    <>
      <path d="M3 3v18h18M7 16v-5M12 16V7M17 16v-8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  settings: (
    <>
      <path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3H9Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  arrow: <path d="m9 5 7 7-7 7M3 12h13" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  logout: (
    <>
      <path d="M9 3H4v18h5M14 7l5 5-5 5M9 12h10" />
    </>
  ),
  close: <path d="m6 6 12 12M6 18 18 6" />,
}
function Glyph({ name, size = 19 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.grid}
    </svg>
  )
}
const input =
  'w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-50'
const primary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50'
const secondary =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-50'
const currency = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const date = (value?: string | null) =>
  value
    ? new Date(value).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : 'Not yet'
function related(value: unknown, field = 'name') {
  return value && typeof value === 'object' && field in value
    ? String((value as Record<string, unknown>)[field] || '—')
    : '—'
}
function Badge({ children, tone = 'green' }: { children: React.ReactNode; tone?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${tone === 'red' ? 'bg-red-50 text-red-600' : tone === 'gray' ? 'bg-zinc-100 text-zinc-500' : tone === 'amber' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  )
}
async function api(path: string, body?: unknown, method?: string) {
  const response = await fetch(`/app-api/platform/${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    cache: 'no-store',
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message || 'Request failed.')
  return data
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-2 text-xs font-bold text-zinc-600">
      {label}
      {children}
    </label>
  )
}

export default function SuperadminApp() {
  const [user, setUser] = useState<Identity | null>(null)
  const [checking, setChecking] = useState(true)
  const [view, setView] = useState<View>('overview')
  const [rows, setRows] = useState<Row[]>([])
  const [overview, setOverview] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [modal, setModal] = useState<'plan' | 'integration' | 'subscription' | null>(null)
  const [editing, setEditing] = useState<Plan | PlatformIntegration | null>(null)
  const [providerPreset, setProviderPreset] = useState<'agora' | 'sarvam' | 'murf' | undefined>()
  const configureAgora = () => {
    setProviderPreset('agora')
    setEditing((rows as PlatformIntegration[]).find((row) => row.provider === 'agora') || null)
    setModal('integration')
  }
  const configureMurf = () => {
    setProviderPreset('murf')
    setEditing(
      (rows as PlatformIntegration[]).find(
        (row) => row.provider === 'murf' && row.capability === 'tts',
      ) || null,
    )
    setModal('integration')
  }
  const [detail, setDetail] = useState<Shop | null>(null)
  const [detailUsage, setDetailUsage] = useState<UsageEvent[]>([])
  const [menu, setMenu] = useState(false)
  const [testing, setTesting] = useState<PlatformIntegration | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [configured, setConfigured] = useState<Record<string, boolean>>({})
  const title = navigation.find((item) => item.id === view)!.label
  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError('')
    try {
      if (view === 'overview') setOverview(await api('overview'))
      else {
        const resource = ['whatsapp', 'firebase', 'voice-engines'].includes(view)
          ? 'integrations'
          : view
        const data = await api(
          `${resource}?page=${page}&search=${encodeURIComponent(search)}&status=${status}`,
        )
        setRows(data.docs)
        setPages(data.totalPages || 1)
        if (data.credentials)
          setConfigured(
            Object.fromEntries(
              data.credentials.map((value: { id: string; configured: boolean }) => [
                value.id,
                value.configured,
              ]),
            ),
          )
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to load data.')
    } finally {
      setLoading(false)
    }
  }, [user, view, page, search, status])
  useEffect(() => {
    api('auth')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false))
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  async function mutate(path: string, body: unknown, success: string) {
    setError('')
    setMessage('')
    if (path === 'test') setTestingId((body as { id: string }).id)
    try {
      await api(path, body)
      setMessage(success)
      await load()
      return true
    } catch (error) {
      const failure = error instanceof Error ? error.message : 'Request failed.'
      // The server records failed connection tests too. Refresh before restoring
      // the error so the card cannot keep displaying its previous status.
      if (path === 'test') await load()
      setError(failure)
      return false
    } finally {
      if (path === 'test') setTestingId(null)
    }
  }
  const select = (next: View) => {
    setView(next)
    setRows([])
    setSearch('')
    setStatus('')
    setPage(1)
    setMessage('')
    setError('')
    setMenu(false)
  }
  return (
    <div className="min-h-screen bg-[#f7f9f8] text-[#18251e]">
      <aside
        className={`${menu ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-40 w-64 flex-col border-r border-zinc-200/80 bg-white lg:flex`}
      >
        <a href="/superadmin" className="flex items-center gap-3 px-7 pb-8 pt-8">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Glyph name="store" size={23} />
          </span>
          <span className="text-xl font-extrabold tracking-tight">
            Dukaan<span className="ml-1 text-emerald-600">AI</span>
            <small className="mt-0.5 block text-[9px] font-bold uppercase tracking-[2.2px] text-zinc-400">
              Platform console
            </small>
          </span>
        </a>
        <div className="mx-5 mb-7 flex items-center gap-3 rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-100 bg-white text-emerald-700">
            <Glyph name="layers" size={17} />
          </span>
          <div>
            <b className="block text-xs">Dukaan AI Platform</b>
            <span className="text-[10px] text-zinc-400">Superadmin workspace</span>
          </div>
        </div>
        <p className="px-7 text-[9px] font-extrabold uppercase tracking-[1.8px] text-zinc-400">
          Management
        </p>
        <nav className="mt-3 flex-1 space-y-1 overflow-y-auto px-4">
          {navigation.map((item, index) => (
            <div key={item.id}>
              {index === 4 && (
                <p className="mb-3 mt-7 px-3 text-[9px] font-extrabold uppercase tracking-[1.8px] text-zinc-400">
                  Platform & integrations
                </p>
              )}
              <button
                onClick={() => select(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-xs font-semibold transition ${view === item.id ? 'bg-emerald-50 text-emerald-800' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800'}`}
              >
                <Glyph name={item.icon} />
                {item.label}
                {view === item.id && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-600" />
                )}
              </button>
            </div>
          ))}
        </nav>
        <div className="m-5 rounded-xl bg-[#f1f7f3] p-4">
          <Glyph name="shield" />
          <p className="mt-2 text-xs font-bold">Secure by design</p>
          <p className="mt-1 text-[10px] leading-5 text-zinc-500">
            Isolated shop workspaces.
            <br />
            Every privileged action audited.
          </p>
        </div>
        <a
          href="/"
          className="flex items-center gap-3 border-t border-zinc-100 px-7 py-5 text-xs font-semibold text-zinc-500"
        >
          <Glyph name="arrow" size={16} />
          Open shopkeeper app
        </a>
      </aside>
      {menu && (
        <button
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
        />
      )}
      <div className="lg:pl-64">
        <header className="flex h-[84px] items-center justify-between gap-4 border-b border-zinc-200/80 bg-white px-5 md:px-10">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMenu(!menu)}
              aria-label="Open navigation"
              className="lg:hidden"
            >
              <Glyph name="grid" />
            </button>
            <span className="text-xs text-zinc-400">
              Platform <span className="mx-3 text-zinc-300">/</span>{' '}
              <b className="font-semibold text-zinc-700">{title}</b>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold text-emerald-700 sm:block">
              Superadmin portal
            </span>
            <span className="h-7 w-px bg-zinc-100" />
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#edf2ee] text-xs font-extrabold text-emerald-800">
                {user?.name?.slice(0, 2).toUpperCase() || 'SA'}
              </span>
              <div className="hidden sm:block">
                <b className="block text-[11px]">{user?.name || 'Administrator'}</b>
                <span className="text-[10px] text-zinc-400">
                  {user ? 'Platform administrator' : 'Restricted access'}
                </span>
              </div>
            </div>
            {user && (
              <button
                title="Sign out"
                onClick={async () => {
                  try {
                    await api('auth', undefined, 'DELETE')
                    setUser(null)
                    setOverview(null)
                    setRows([])
                  } catch (error) {
                    setError(String(error))
                  }
                }}
                className="text-zinc-400"
              >
                <Glyph name="logout" size={17} />
              </button>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] px-5 py-8 md:px-10">
          <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="mb-2 text-[10px] font-bold uppercase tracking-[1.8px] text-emerald-700">
                Your business, connected
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight md:text-[28px]">
                {view === 'overview' ? 'Platform overview' : title}
              </h1>
              <p className="mt-2 text-xs leading-6 text-zinc-500">
                {view === 'overview'
                  ? 'A clear view of every shop, subscription and conversation.'
                  : `Manage ${title.toLowerCase()} across your Dukaan AI platform.`}
              </p>
            </div>
            {user && (
              <div className="flex gap-2">
                <button className={secondary} onClick={() => void load()} disabled={loading}>
                  <Glyph name="clock" size={15} />
                  Refresh
                </button>
                {['plans', 'subscriptions', 'integrations', 'whatsapp', 'firebase'].includes(
                  view,
                ) && (
                  <button
                    className={primary}
                    onClick={() => {
                      setEditing(null)
                      setProviderPreset(undefined)
                      setModal(
                        view === 'plans'
                          ? 'plan'
                          : view === 'subscriptions'
                            ? 'subscription'
                            : 'integration',
                      )
                    }}
                  >
                    <Glyph name="plus" size={16} />
                    {view === 'plans'
                      ? 'Create plan'
                      : view === 'subscriptions'
                        ? 'Activate plan'
                        : 'Add integration'}
                  </button>
                )}
              </div>
            )}
          </div>
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700"
            >
              <div className="flex-1">
                {error}
                {user &&
                  view === 'integrations' &&
                  /Agora.*(?:authentication|App ID|Certificate)/.test(error) && (
                    <button
                      type="button"
                      onClick={configureAgora}
                      className="mt-2 block font-bold underline"
                    >
                      Update Agora credentials
                    </button>
                  )}
              </div>
              <button aria-label="Dismiss error" onClick={() => setError('')}>
                <Glyph name="close" size={16} />
              </button>
            </div>
          )}
          {message && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-800"
            >
              {message}
            </div>
          )}
          {checking ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-12 text-center text-sm text-zinc-500">
              Checking your secure session…
            </div>
          ) : !user ? (
            <PlatformLogin
              onSuccess={async () => {
                const data = await api('auth')
                setUser(data.user)
              }}
            />
          ) : (
            <>
              {loading && (
                <p role="status" className="mb-4 text-xs text-zinc-400">
                  Updating platform data…
                </p>
              )}
              {['integrations', 'voice-engines'].includes(view) && (
                <VoiceProviderSettings
                  onConfigureAgora={configureAgora}
                  onConfigureMurf={configureMurf}
                  onConfigureSarvam={() => {
                    setProviderPreset('sarvam')
                    setEditing(
                      (rows as PlatformIntegration[]).find((row) => row.provider === 'sarvam') ||
                        null,
                    )
                    setModal('integration')
                  }}
                />
              )}
              {view === 'overview' && overview && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      {
                        label: 'Total shops',
                        value: overview.shops,
                        icon: 'store',
                        detail: `${overview.activeUsers} active shop users`,
                      },
                      {
                        label: 'Active subscriptions',
                        value: overview.subscriptions,
                        icon: 'card',
                        detail: 'Including active free trials',
                      },
                      {
                        label: 'Monthly revenue',
                        value: currency(overview.revenue),
                        icon: 'chart',
                        detail: 'Paid activations this month',
                      },
                      {
                        label: 'Service requests',
                        value: overview.aiUsage,
                        icon: 'spark',
                        detail: 'AI, voice & WhatsApp usage',
                      },
                    ].map((metric) => (
                      <section
                        key={metric.label}
                        className="rounded-2xl border border-zinc-200/80 bg-white p-5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-zinc-500">
                          <span>{metric.label}</span>
                          <span className="rounded-lg bg-zinc-50 p-2 text-emerald-700">
                            <Glyph name={metric.icon} size={18} />
                          </span>
                        </div>
                        <div className="mt-4 text-[30px] font-extrabold tracking-tight">
                          {metric.value}
                        </div>
                        <p className="mt-3 border-t border-zinc-100 pt-3 text-[10px] text-zinc-400">
                          {metric.detail}
                        </p>
                      </section>
                    ))}
                  </div>
                  <div className="mt-6 grid gap-6 xl:grid-cols-[1.7fr_1fr]">
                    <section className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white">
                      <div className="flex items-center justify-between border-b border-zinc-100 p-5">
                        <div>
                          <h2 className="text-sm font-extrabold">Recently registered shops</h2>
                          <p className="mt-1 text-[11px] text-zinc-400">
                            Your growing community of local businesses
                          </p>
                        </div>
                        <button
                          className="text-xs font-bold text-emerald-700"
                          onClick={() => select('shops')}
                        >
                          View all
                        </button>
                      </div>
                      {overview.latest.length ? (
                        overview.latest.map((shop) => (
                          <button
                            key={shop.id}
                            onClick={() => {
                              setDetail(shop)
                              setDetailUsage([])
                            }}
                            className="flex w-full items-center gap-3 border-b border-zinc-50 px-5 py-4 text-left hover:bg-zinc-50"
                          >
                            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f5f2] text-emerald-700">
                              <Glyph name="store" size={18} />
                            </span>
                            <div className="flex-1">
                              <b className="block text-xs">{shop.name}</b>
                              <span className="mt-1 block text-[10px] text-zinc-400">
                                {related(shop.owner)} · {date(shop.createdAt)}
                              </span>
                            </div>
                            <Badge tone={shop.status === 'suspended' ? 'red' : 'green'}>
                              {shop.status || 'active'}
                            </Badge>
                            <Glyph name="arrow" size={15} />
                          </button>
                        ))
                      ) : (
                        <Empty text="New shops will appear here when owners register." />
                      )}
                    </section>
                    <section className="rounded-2xl bg-[#153c2b] p-6 text-white">
                      <span className="inline-flex rounded-xl bg-white/10 p-3 text-emerald-200">
                        <Glyph name="spark" size={24} />
                      </span>
                      <p className="mt-6 text-[10px] font-bold uppercase tracking-[2px] text-emerald-200">
                        One platform. Every dukaan.
                      </p>
                      <h2 className="mt-3 text-2xl font-bold leading-snug tracking-tight">
                        Built for local.
                        <br />
                        Managed centrally.
                      </h2>
                      <p className="mt-4 text-xs leading-6 text-emerald-100/65">
                        Manage your AI stack, set fair usage limits and help every shopkeeper do
                        more with their voice.
                      </p>
                      <button
                        onClick={() => select('integrations')}
                        className="mt-6 inline-flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-xs font-bold text-emerald-900"
                      >
                        Manage integrations <Glyph name="arrow" size={15} />
                      </button>
                    </section>
                  </div>
                  <div className="mt-6 grid gap-4 md:grid-cols-3">
                    {[
                      {
                        title: 'Subscription control',
                        text: 'Activate plans, track renewals and keep businesses moving.',
                        tab: 'subscriptions' as View,
                        icon: 'card',
                      },
                      {
                        title: 'Platform security',
                        text: 'Review the full trail of privileged platform activity.',
                        tab: 'audit' as View,
                        icon: 'shield',
                      },
                      {
                        title: 'Usage intelligence',
                        text: 'Understand AI adoption, service usage and failures.',
                        tab: 'usage' as View,
                        icon: 'chart',
                      },
                    ].map((item) => (
                      <button
                        onClick={() => select(item.tab)}
                        key={item.title}
                        className="flex gap-4 rounded-2xl border border-zinc-200/80 bg-white p-5 text-left hover:border-emerald-300"
                      >
                        <span className="text-emerald-700">
                          <Glyph name={item.icon} />
                        </span>
                        <div>
                          <h3 className="text-xs font-extrabold">{item.title}</h3>
                          <p className="mt-2 text-[11px] leading-5 text-zinc-400">{item.text}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {view === 'shops' && (
                <>
                  <div className="mb-5 flex flex-wrap gap-3">
                    <div className="relative min-w-60 flex-1">
                      <span className="absolute left-3 top-3 text-zinc-400">
                        <Glyph name="search" size={17} />
                      </span>
                      <input
                        aria-label="Search shops"
                        className={`${input} pl-10`}
                        placeholder="Search shops by name…"
                        value={search}
                        onChange={(event) => {
                          setSearch(event.target.value)
                          setPage(1)
                        }}
                      />
                    </div>
                    <select
                      aria-label="Filter shops"
                      className={`${input} max-w-44`}
                      value={status}
                      onChange={(event) => {
                        setStatus(event.target.value)
                        setPage(1)
                      }}
                    >
                      <option value="">All statuses</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                  <Table
                    headings={['Shop & owner', 'Business', 'Registered', 'Status', '']}
                    empty={!rows.length}
                  >
                    {(rows as Shop[]).map((shop) => (
                      <tr key={shop.id}>
                        <Cell>
                          <b className="block font-bold text-zinc-800">{shop.name}</b>
                          <span className="mt-1 block text-[10px] text-zinc-400">
                            {related(shop.owner)} · {shop.phone}
                          </span>
                        </Cell>
                        <Cell>{shop.businessType}</Cell>
                        <Cell>{date(shop.createdAt)}</Cell>
                        <Cell>
                          <Badge tone={shop.status === 'suspended' ? 'red' : 'green'}>
                            {shop.status || 'active'}
                          </Badge>
                        </Cell>
                        <Cell>
                          <div className="flex gap-3">
                            <button
                              className="font-bold text-emerald-700"
                              onClick={() => {
                                setDetail(shop)
                                setDetailUsage([])
                              }}
                            >
                              Details
                            </button>
                            <button
                              className={
                                shop.status === 'suspended' ? 'text-emerald-700' : 'text-red-500'
                              }
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `${shop.status === 'suspended' ? 'Activate' : 'Suspend'} ${shop.name}?`,
                                  )
                                )
                                  void mutate(
                                    'shops',
                                    {
                                      id: shop.id,
                                      status: shop.status === 'suspended' ? 'active' : 'suspended',
                                    },
                                    'Shop status updated.',
                                  )
                              }}
                            >
                              {shop.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>
                          </div>
                        </Cell>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
              {view === 'plans' && (
                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
                  {(rows as Plan[]).map((plan) => (
                    <section
                      key={plan.id}
                      className={`rounded-2xl border bg-white p-5 ${plan.code === 'standard' ? 'border-emerald-400 ring-4 ring-emerald-50' : 'border-zinc-200'}`}
                    >
                      <Badge tone={plan.active ? 'green' : 'gray'}>
                        {plan.active ? 'Available' : 'Inactive'}
                      </Badge>
                      <h2 className="mt-5 text-lg font-extrabold">{plan.name}</h2>
                      <div className="mt-4 text-3xl font-extrabold tracking-tight">
                        {currency(plan.price)}
                      </div>
                      <p className="mt-2 text-xs text-zinc-400">
                        {plan.billingCycle} · {plan.durationDays} days
                      </p>
                      <ul className="my-6 space-y-3 border-y border-zinc-100 py-5 text-xs text-zinc-500">
                        {[
                          `${plan.voiceMinutes} voice minutes`,
                          `${plan.aiRequests} AI requests`,
                          `${plan.maxUsers} users · ${plan.maxShops} shops`,
                          `${plan.maxProducts} products`,
                          `${plan.maxBills} bills`,
                          plan.whatsappEnabled
                            ? 'WhatsApp invoices included'
                            : 'WhatsApp not included',
                        ].map((line) => (
                          <li key={line} className="flex items-center gap-2">
                            <span className="text-emerald-600">—</span>
                            {line}
                          </li>
                        ))}
                      </ul>
                      <button
                        className={`${secondary} w-full`}
                        onClick={() => {
                          setEditing(plan)
                          setModal('plan')
                        }}
                      >
                        Edit plan
                      </button>
                    </section>
                  ))}
                  {!rows.length && <Empty text="Create your first subscription plan." />}
                </div>
              )}
              {view === 'subscriptions' && (
                <Table
                  headings={['Shop', 'Plan', 'Validity', 'Payment', 'Amount', 'Status']}
                  empty={!rows.length}
                >
                  {(rows as Subscription[]).map((subscription) => (
                    <tr key={subscription.id}>
                      <Cell>{related(subscription.shop)}</Cell>
                      <Cell>{related(subscription.plan)}</Cell>
                      <Cell>
                        {date(subscription.startsAt)} – {date(subscription.endsAt)}
                      </Cell>
                      <Cell>
                        <Badge tone={subscription.paymentStatus === 'paid' ? 'green' : 'amber'}>
                          {subscription.paymentStatus}
                        </Badge>
                      </Cell>
                      <Cell>{currency(subscription.amountPaid || 0)}</Cell>
                      <Cell>
                        <Badge tone={new Date(subscription.endsAt) < new Date() ? 'red' : 'green'}>
                          {new Date(subscription.endsAt) < new Date()
                            ? 'expired'
                            : subscription.status}
                        </Badge>
                      </Cell>
                    </tr>
                  ))}
                </Table>
              )}
              {['integrations', 'whatsapp', 'firebase'].includes(view) && (
                <>
                  <div className="mb-5 flex gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-4 text-emerald-900">
                    <Glyph name="shield" size={20} />
                    <p className="flex-1 text-xs leading-6">
                      Configure API keys directly below. Saved AI credentials are encrypted on the
                      server and never returned to the browser. Environment credentials remain
                      supported.
                    </p>
                  </div>
                  {view === 'integrations' && (
                    <p className="mb-5 text-xs leading-6 text-zinc-500">
                      Each card enables one capability. Sarvam STT, LLM and TTS share one saved API
                      key. Keep one entry per capability you use; delete duplicate entries below.
                    </p>
                  )}
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {(rows as PlatformIntegration[])
                      .filter((item) =>
                        view === 'whatsapp'
                          ? item.provider === 'whatsapp'
                          : view === 'firebase'
                            ? item.provider === 'firebase'
                            : !['firebase', 'whatsapp'].includes(item.provider),
                      )
                      .map((item) => (
                        <section
                          key={item.id}
                          className="rounded-2xl border border-zinc-200 bg-white p-5"
                        >
                          <div className="flex justify-between">
                            <span className="rounded-xl bg-zinc-50 p-3 text-emerald-700">
                              <Glyph
                                name={
                                  item.capability === 'auth'
                                    ? 'shield'
                                    : item.capability === 'whatsapp'
                                      ? 'chat'
                                      : 'spark'
                                }
                                size={22}
                              />
                            </span>
                            <Badge
                              tone={
                                !item.enabled
                                  ? 'gray'
                                  : !configured[item.id]
                                    ? 'amber'
                                    : modelIssue(item.provider, item.capability, item.model || '')
                                      ? 'red'
                                      : item.lastStatus === 'connected' ||
                                          item.lastStatus === 'credentials_verified'
                                        ? 'green'
                                        : item.lastStatus === 'error'
                                          ? 'red'
                                          : 'amber'
                              }
                            >
                              {!item.enabled
                                ? 'Disabled'
                                : !configured[item.id]
                                  ? 'Needs credentials'
                                  : modelIssue(item.provider, item.capability, item.model || '')
                                    ? 'Review model'
                                    : item.lastStatus === 'credentials_verified'
                                      ? item.provider === 'firebase' || item.provider === 'whatsapp'
                                        ? 'Access verified'
                                        : 'Key verified'
                                      : item.lastStatus === 'connected'
                                        ? 'Verified'
                                        : item.lastStatus === 'error'
                                          ? 'Test failed'
                                          : 'Not tested'}
                            </Badge>
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            <h2 className="text-base font-extrabold capitalize">
                              {item.provider === 'google' ? 'Google TTS' : item.provider}
                            </h2>
                            {item.isDefault && (
                              <span className="rounded bg-emerald-50 px-2 py-1 text-[9px] font-bold text-emerald-700">
                                DEFAULT
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-[11px] text-zinc-400">
                            {item.capability.toUpperCase()} · {item.model || 'Platform integration'}
                          </p>
                          <div className="my-4 space-y-2 rounded-xl bg-zinc-50 p-3 text-[10px] text-zinc-500">
                            <div className="flex justify-between">
                              <span>Credentials</span>
                              <b>{configured[item.id] ? 'Configured' : 'Not configured'}</b>
                            </div>
                            <div className="flex justify-between">
                              <span>Last tested</span>
                              <span>{date(item.lastTestedAt)}</span>
                            </div>
                          </div>
                          {modelIssue(item.provider, item.capability, item.model || '') && (
                            <p className="mb-3 text-xs leading-5 text-amber-800">
                              {modelIssue(item.provider, item.capability, item.model || '')} Open
                              Configure to review it.
                            </p>
                          )}
                          {item.lastError && configured[item.id] && (
                            <p className="mb-3 text-[11px] leading-5 text-red-600">
                              {item.lastError}
                            </p>
                          )}
                          <div className="flex gap-2">
                            <button
                              className={`${secondary} flex-1 text-xs`}
                              onClick={() => {
                                setError('')
                                setEditing(item)
                                setModal('integration')
                              }}
                            >
                              Configure
                            </button>
                            <button
                              className={`${secondary} flex-1 text-xs`}
                              disabled={
                                testingId !== null ||
                                !configured[item.id] ||
                                Boolean(
                                  modelIssue(item.provider, item.capability, item.model || ''),
                                )
                              }
                              title={
                                !configured[item.id]
                                  ? 'Add credentials in Configure first'
                                  : undefined
                              }
                              onClick={() =>
                                item.capability === 'stt'
                                  ? setTesting(item)
                                  : void mutate(
                                      'test',
                                      { id: item.id },
                                      'Provider test completed successfully.',
                                    )
                              }
                            >
                              {testingId === item.id ? 'Testing…' : 'Test connection'}
                            </button>
                          </div>
                          <ProviderDelete
                            integration={item}
                            onDeleted={async () => {
                              await load()
                              setMessage(
                                'Integration deleted. Shared provider credentials were preserved.',
                              )
                            }}
                          />
                        </section>
                      ))}
                  </div>
                </>
              )}
              {view === 'usage' && (
                <>
                  <p className="mb-4 text-xs text-zinc-500">
                    Voice minutes use conservative byte/character estimates. Failed attempts count
                    toward limits to prevent provider abuse.
                  </p>
                  <Table
                    headings={['Shop', 'Service', 'Provider', 'Units', 'Result', 'Latency', 'Time']}
                    empty={!rows.length}
                  >
                    {(rows as UsageEvent[]).map((event) => (
                      <tr key={event.id}>
                        <Cell>{related(event.shop)}</Cell>
                        <Cell>{event.capability.toUpperCase()}</Cell>
                        <Cell>{event.provider}</Cell>
                        <Cell>
                          {Math.ceil(event.units)}{' '}
                          {['stt', 'tts'].includes(event.capability) ? 'est. seconds' : 'requests'}
                        </Cell>
                        <Cell>
                          <Badge tone={event.success ? 'green' : 'red'}>
                            {event.success ? 'Success' : event.errorCode || 'Pending / failed'}
                          </Badge>
                        </Cell>
                        <Cell>{event.latencyMs || 0} ms</Cell>
                        <Cell>{date(event.createdAt)}</Cell>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
              {view === 'audit' && (
                <Table
                  headings={['Action', 'Administrator', 'Shop', 'Time', 'Details']}
                  empty={!rows.length}
                >
                  {(rows as PlatformAuditLog[]).map((log) => (
                    <tr key={log.id}>
                      <Cell>
                        <b className="font-semibold">{log.action}</b>
                      </Cell>
                      <Cell>{related(log.actor, 'email')}</Cell>
                      <Cell>{related(log.shop)}</Cell>
                      <Cell>{new Date(log.createdAt).toLocaleString('en-IN')}</Cell>
                      <Cell>
                        <span className="block max-w-64 truncate text-[10px]">
                          {JSON.stringify(log.metadata || {})}
                        </span>
                      </Cell>
                    </tr>
                  ))}
                </Table>
              )}
              {view === 'settings' && (
                <SettingsForm
                  initial={rows[0] as PlatformSetting | undefined}
                  save={(data) => mutate('settings', data, 'System settings saved.')}
                />
              )}
              {![
                'overview',
                'plans',
                'integrations',
                'voice-engines',
                'whatsapp',
                'firebase',
                'settings',
              ].includes(view) && (
                <div className="mt-5 flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    Page {page} of {pages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      className={secondary}
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </button>
                    <button
                      className={secondary}
                      disabled={page >= pages}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          <footer className="mt-10 flex flex-wrap justify-between gap-3 border-t border-zinc-200/70 pt-5 text-[10px] text-zinc-400">
            <span>© {new Date().getFullYear()} Dukaan AI · Made for local businesses</span>
            <span className="flex items-center gap-1.5">
              <Glyph name="shield" size={12} />
              Tenant isolated · Access controlled
            </span>
          </footer>
        </main>
      </div>
      {modal && (
        <Modal
          title={
            modal === 'plan'
              ? `${editing ? 'Edit' : 'Create'} subscription plan`
              : modal === 'subscription'
                ? 'Activate a subscription'
                : view === 'whatsapp'
                  ? 'Configure WhatsApp Business'
                  : view === 'firebase'
                    ? 'Configure phone OTP'
                    : 'Configure integration'
          }
          close={() => setModal(null)}
        >
          {modal === 'integration' && (view === 'firebase' || view === 'whatsapp') ? (
            <ServiceIntegrationEditor
              provider={view}
              integration={editing as PlatformIntegration | null}
              onSaved={async () => {
                setModal(null)
                setError('')
                setMessage(
                  'Integration saved. Run a connection test, then complete provider-side setup.',
                )
                await load()
              }}
            />
          ) : modal === 'integration' && ['integrations', 'voice-engines'].includes(view) ? (
            <ProviderEditor
              defaultProvider={providerPreset}
              integration={editing as PlatformIntegration | null}
              onSaved={async () => {
                setModal(null)
                setError('')
                setMessage('Provider saved. Run a connection test to verify it.')
                await load()
              }}
            />
          ) : (
            <Editor
              type={modal}
              editing={editing}
              defaultProvider={
                view === 'firebase' ? 'firebase' : view === 'whatsapp' ? 'whatsapp' : undefined
              }
              save={async (data) => {
                const ok = await mutate(
                  modal === 'plan'
                    ? 'plans'
                    : modal === 'subscription'
                      ? 'subscriptions'
                      : 'integrations',
                  data,
                  'Changes saved successfully.',
                )
                if (ok) setModal(null)
                return ok
              }}
            />
          )}
        </Modal>
      )}
      {testing && (
        <Modal title="Test speech provider" close={() => setTesting(null)}>
          <ProviderTest
            integration={testing}
            onFailure={load}
            onSuccess={async (message) => {
              setTesting(null)
              setError('')
              setMessage(message)
              await load()
            }}
          />
        </Modal>
      )}
      {detail && (
        <Modal title="Shop workspace" close={() => setDetail(null)}>
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <span className="rounded-2xl bg-emerald-50 p-4 text-emerald-700">
                <Glyph name="store" size={28} />
              </span>
              <div>
                <h3 className="text-xl font-extrabold">{detail.name}</h3>
                <p className="mt-1 text-sm text-zinc-400">{detail.businessType} business</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-5 rounded-2xl bg-zinc-50 p-5">
              {[
                { label: 'Owner', value: related(detail.owner) },
                { label: 'Email', value: related(detail.owner, 'email') },
                { label: 'Contact', value: detail.phone },
                { label: 'Registered', value: date(detail.createdAt) },
                { label: 'Address', value: detail.address || 'Not provided' },
                { label: 'GSTIN', value: detail.gstin || 'Not provided' },
              ].map((field) => (
                <div key={field.label}>
                  <dt className="text-[10px] text-zinc-400">{field.label}</dt>
                  <dd className="mt-1 break-words text-xs font-semibold">{field.value}</dd>
                </div>
              ))}
            </dl>
            <p className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-xs leading-6 text-emerald-800">
              Shop business records are private. Support access requires a separately granted
              permission and a recorded access reason. Platform management does not automatically
              expose invoices or customer details.
            </p>
            <button
              className={primary}
              onClick={() => {
                select('subscriptions')
                setDetail(null)
              }}
            >
              View subscriptions
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function PlatformLogin({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="grid overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm xl:grid-cols-[1.1fr_1fr]">
      <div className="relative overflow-hidden bg-[#153c2b] p-8 text-white md:p-12">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/10" />
        <div className="absolute -bottom-48 -right-32 h-[440px] w-[440px] rounded-full border border-white/10" />
        <span className="relative inline-flex items-center gap-2 rounded-full border border-emerald-200/20 bg-white/5 px-3 py-1.5 text-[10px] font-bold tracking-wide text-emerald-100">
          <Glyph name="shield" size={13} />A dedicated space for platform management
        </span>
        <div className="relative my-12 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-200/20 bg-white/10 text-emerald-200">
          <Glyph name="store" size={34} />
        </div>
        <h2 className="relative text-3xl font-bold leading-tight tracking-tight md:text-[38px]">
          Every shop.
          <br />
          One powerful platform.
        </h2>
        <p className="relative mt-5 max-w-sm text-sm leading-7 text-emerald-100/65">
          The control centre for your Dukaan AI network. Keep your shopkeepers connected, supported
          and ready to grow.
        </p>
        <div className="relative mt-10 grid grid-cols-2 gap-5 border-t border-white/10 pt-7">
          {[
            { label: 'Centralised intelligence', icon: 'spark' },
            { label: 'Secure tenant isolation', icon: 'shield' },
            { label: 'Flexible subscriptions', icon: 'card' },
            { label: 'Complete visibility', icon: 'chart' },
          ].map((item) => (
            <div
              className="flex items-center gap-2 text-[10px] text-emerald-100/80"
              key={item.label}
            >
              <Glyph name={item.icon} size={16} />
              {item.label}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-center p-7 md:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-5 inline-flex rounded-xl bg-emerald-50 p-3 text-emerald-700">
            <Glyph name="shield" size={24} />
          </div>
          <p className="text-[10px] font-bold uppercase tracking-[2px] text-emerald-700">
            Superadmin access
          </p>
          <h2 className="mt-3 text-[27px] font-extrabold tracking-tight">Welcome to the console</h2>
          <p className="mt-3 text-xs leading-6 text-zinc-400">
            Sign in with your platform administrator account.
            <br />
            Shopkeeper accounts use the separate business app.
          </p>
          <form
            className="mt-7 space-y-5"
            onSubmit={async (event) => {
              event.preventDefault()
              setBusy(true)
              setError('')
              try {
                await api('auth', { email, password })
                await onSuccess()
              } catch (error) {
                setError(error instanceof Error ? error.message : 'Unable to sign in.')
              } finally {
                setBusy(false)
              }
            }}
          >
            <Field label="Administrator email">
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={input}
                placeholder="you@company.com"
                required
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={input}
                placeholder="Enter your secure password"
                required
              />
            </Field>
            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}
            <button className={`${primary} w-full py-3.5`} disabled={busy}>
              {busy ? 'Verifying credentials…' : 'Sign in to platform'}
              <Glyph name="arrow" size={16} />
            </button>
          </form>
          <p className="mt-6 rounded-xl bg-zinc-50 p-4 text-[10px] leading-5 text-zinc-400">
            <b className="text-zinc-600">Invite-only administration.</b> Public registration cannot
            create an administrator. Your first account must be provisioned using the secure
            bootstrap process.
          </p>
          <a
            href="/"
            className="mt-6 inline-flex items-center gap-2 text-xs font-bold text-emerald-700"
          >
            Looking for your shop? Open Dukaan AI
            <Glyph name="arrow" size={14} />
          </a>
        </div>
      </div>
    </div>
  )
}
function Cell({ children }: { children: React.ReactNode }) {
  return (
    <td className="whitespace-nowrap border-b border-zinc-100 px-5 py-4 text-[11px] text-zinc-500">
      {children}
    </td>
  )
}
function Table({
  headings,
  children,
  empty,
}: {
  headings: string[]
  children: React.ReactNode
  empty: boolean
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
      <table className="w-full text-left">
        <thead className="bg-zinc-50/60">
          <tr>
            {headings.map((heading, index) => (
              <th
                key={index}
                className="whitespace-nowrap border-b border-zinc-100 px-5 py-4 text-[10px] font-bold uppercase tracking-wide text-zinc-400"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <Empty text="No records to display yet." />}
    </div>
  )
}
function Empty({ text }: { text: string }) {
  return (
    <div className="p-12 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-50 text-zinc-300">
        <Glyph name="layers" size={24} />
      </span>
      <p className="mt-4 text-xs text-zinc-400">{text}</p>
    </div>
  )
}
function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: React.ReactNode
  close: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-sm"
      onClick={close}
    >
      <section
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button aria-label="Close dialog" onClick={close} className="rounded-lg bg-zinc-50 p-2">
            <Glyph name="close" size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

function SettingsForm({
  initial,
  save,
}: {
  initial?: PlatformSetting
  save: (data: unknown) => Promise<boolean>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <form
      key={initial?.id || 'new'}
      className="max-w-2xl space-y-5 rounded-2xl border border-zinc-200 bg-white p-6"
      onSubmit={async (event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        setBusy(true)
        await save({
          registrationEnabled: form.has('registrationEnabled'),
          supportEmail: form.get('supportEmail'),
          maintenanceMessage: form.get('maintenanceMessage'),
        })
        setBusy(false)
      }}
    >
      <h2 className="text-base font-extrabold">Platform preferences</h2>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          name="registrationEnabled"
          type="checkbox"
          defaultChecked={initial?.registrationEnabled !== false}
          className="h-4 w-4 accent-emerald-700"
        />
        Allow new shop registrations
      </label>
      <Field label="Support email">
        <input
          name="supportEmail"
          type="email"
          className={input}
          defaultValue={initial?.supportEmail || ''}
          placeholder="support@your-company.com"
        />
      </Field>
      <Field label="Maintenance / support message">
        <textarea
          name="maintenanceMessage"
          className={input}
          maxLength={500}
          defaultValue={initial?.maintenanceMessage || ''}
          rows={3}
        />
      </Field>
      <p className="text-xs leading-6 text-zinc-400">
        Infrastructure secrets and Firebase private credentials are managed separately in the server
        environment.
      </p>
      <button disabled={busy} className={primary}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </form>
  )
}

function Editor({
  type,
  editing,
  defaultProvider,
  save,
}: {
  type: 'plan' | 'integration' | 'subscription'
  editing: Plan | PlatformIntegration | null
  defaultProvider?: string
  save: (data: unknown) => Promise<boolean>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shops, setShops] = useState<Shop[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [provider, setProvider] = useState(
    (editing as PlatformIntegration)?.provider || defaultProvider || 'sarvam',
  )
  const plan = editing as Plan | null
  const integration = editing as PlatformIntegration | null
  useEffect(() => {
    if (type === 'subscription')
      Promise.all([api('shops'), api('plans')])
        .then(([shops, plans]) => {
          setShops(shops.docs)
          setPlans(plans.docs)
        })
        .catch((error) => setError(error.message))
  }, [type])
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        const form = new FormData(event.currentTarget)
        let data: Record<string, unknown> = {}
        if (type === 'plan') {
          for (const field of ['name', 'code', 'currency', 'billingCycle'])
            data[field] = form.get(field)
          for (const field of [
            'price',
            'durationDays',
            'voiceMinutes',
            'aiRequests',
            'maxUsers',
            'maxShops',
            'maxProducts',
            'maxBills',
          ])
            data[field] = Number(form.get(field))
          for (const field of ['whatsappEnabled', 'reportsEnabled', 'active'])
            data[field] = form.has(field)
        } else if (type === 'integration')
          data = {
            provider,
            capability: form.get('capability'),
            model: form.get('model'),
            enabled: form.has('enabled'),
            isDefault: form.has('isDefault'),
          }
        else
          data = {
            shop: form.get('shop'),
            plan: form.get('plan'),
            paymentStatus: form.get('paymentStatus'),
            amountPaid: Number(form.get('amountPaid')),
            paymentReference: form.get('paymentReference'),
          }
        if (editing) data.id = editing.id
        const ok = await save(data)
        if (!ok) setError('Unable to save. Check the platform error message and your field values.')
        setBusy(false)
      }}
    >
      {type === 'plan' && (
        <>
          <p className="rounded-xl bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">
            Plan duration applies to new activations. Existing subscriptions keep their assigned
            expiry dates; renew them separately.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Plan name">
              <input name="name" className={input} defaultValue={plan?.name} required />
            </Field>
            <Field label="Plan code">
              <input
                name="code"
                className={input}
                defaultValue={plan?.code}
                pattern="[a-z0-9-]+"
                required
              />
            </Field>
            <Field label="Price (INR)">
              <input
                name="price"
                className={input}
                type="number"
                min="0"
                step="0.01"
                defaultValue={plan?.price || 0}
                required
              />
            </Field>
            <Field label="Billing cycle">
              <select
                name="billingCycle"
                className={input}
                defaultValue={plan?.billingCycle || 'monthly'}
              >
                <option value="trial">Free trial</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </Field>
            <input type="hidden" name="currency" value="INR" />
            {[
              { key: 'durationDays', label: 'Duration in days', value: 30 },
              { key: 'voiceMinutes', label: 'Voice minutes', value: 100 },
              { key: 'aiRequests', label: 'AI requests', value: 500 },
              { key: 'maxUsers', label: 'Maximum users', value: 1 },
              { key: 'maxShops', label: 'Maximum shops', value: 1 },
              { key: 'maxProducts', label: 'Maximum products', value: 1000 },
              { key: 'maxBills', label: 'Maximum bills (all time)', value: 1000 },
            ].map((field) => (
              <Field key={field.key} label={field.label}>
                <input
                  name={field.key}
                  className={input}
                  type="number"
                  min={['durationDays', 'maxUsers', 'maxShops'].includes(field.key) ? 1 : 0}
                  defaultValue={plan ? Number(plan[field.key as keyof Plan]) : field.value}
                  required
                />
              </Field>
            ))}
          </div>
          <div className="flex flex-wrap gap-5">
            {[
              { key: 'whatsappEnabled', label: 'WhatsApp', value: false },
              { key: 'reportsEnabled', label: 'Reports', value: true },
              { key: 'active', label: 'Available', value: true },
            ].map((field) => (
              <label key={field.key} className="flex items-center gap-2 text-xs">
                <input
                  className="accent-emerald-700"
                  name={field.key}
                  type="checkbox"
                  defaultChecked={plan ? Boolean(plan[field.key as keyof Plan]) : field.value}
                />
                {field.label}
              </label>
            ))}
          </div>
        </>
      )}
      {type === 'integration' && (
        <>
          <Field label="Provider">
            <select
              className={input}
              value={provider}
              onChange={(event) =>
                setProvider(event.target.value as PlatformIntegration['provider'])
              }
            >
              {[
                'sarvam',
                'deepgram',
                'openai',
                'gemini',
                'anthropic',
                'google',
                'agora',
                'whatsapp',
                'firebase',
              ].map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Capability">
            <select
              name="capability"
              key={provider}
              className={input}
              defaultValue={
                integration?.capability ||
                (provider === 'firebase'
                  ? 'auth'
                  : provider === 'whatsapp'
                    ? 'whatsapp'
                    : provider === 'agora'
                      ? 'transport'
                      : ['gemini', 'anthropic'].includes(provider)
                        ? 'llm'
                        : provider === 'google'
                          ? 'tts'
                          : 'stt')
              }
            >
              {['stt', 'llm', 'tts', 'transport', 'whatsapp', 'auth'].map((capability) => (
                <option key={capability} value={capability}>
                  {capability.toUpperCase()}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default model">
            <input
              name="model"
              className={input}
              defaultValue={integration?.model || ''}
              placeholder="e.g. gemini-2.0-flash"
            />
          </Field>
          <div className="flex gap-6">
            {['enabled', 'isDefault'].map((field) => (
              <label key={field} className="flex items-center gap-2 text-xs">
                <input
                  name={field}
                  type="checkbox"
                  className="accent-emerald-700"
                  defaultChecked={Boolean(integration?.[field as keyof PlatformIntegration])}
                />
                {field === 'enabled' ? 'Enable provider' : 'Use as default'}
              </label>
            ))}
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-xs leading-6 text-emerald-900">
            <b>Credential fields in the server environment</b>
            <p className="mt-1 break-words font-mono text-[10px]">
              {
                (
                  {
                    sarvam: 'SARVAM_API_KEY',
                    deepgram: 'DEEPGRAM_API_KEY',
                    openai: 'APP_OPENAI_API_KEY',
                    gemini: 'APP_GEMINI_API_KEY',
                    anthropic: 'APP_ANTHROPIC_API_KEY',
                    google: 'GOOGLE_TTS_API_KEY',
                    agora: 'AGORA_APP_ID, AGORA_APP_CERTIFICATE',
                    whatsapp:
                      'WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_BUSINESS_ACCOUNT_ID, WHATSAPP_WEBHOOK_VERIFY_TOKEN, WHATSAPP_APP_SECRET',
                    firebase:
                      'FIREBASE_SERVICE_ACCOUNT_JSON (private), FIREBASE_WEB_CONFIG_JSON (public Firebase app configuration)',
                  } as Record<string, string>
                )[provider]
              }
            </p>
            <p className="mt-2">
              Saved secrets are write-only. Add or rotate them in the server environment. This
              portal never receives full keys.
            </p>
          </div>
        </>
      )}
      {type === 'subscription' && (
        <>
          <Field label="Shop">
            <select name="shop" className={input} required>
              <option value="">Select a shop</option>
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Plan">
            <select name="plan" className={input} required>
              <option value="">Select an active plan</option>
              {plans
                .filter((plan) => plan.active)
                .map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} · {currency(plan.price)}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Payment status">
            <select name="paymentStatus" className={input}>
              <option value="paid">Paid</option>
              <option value="waived">Waived / complimentary</option>
            </select>
          </Field>
          <Field label="Amount received (INR)">
            <input
              name="amountPaid"
              type="number"
              step="0.01"
              min="0"
              defaultValue="0"
              className={input}
              required
            />
          </Field>
          <Field label="Payment / approval reference">
            <input
              name="paymentReference"
              className={input}
              placeholder="Bank reference or approval note"
              maxLength={180}
              required
            />
          </Field>
          <p className="text-xs leading-6 text-zinc-400">
            Activation begins immediately for the configured plan duration. This operation is
            audited. Existing subscription history is retained.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <button disabled={busy} className={`${primary} w-full`}>
        {busy ? 'Saving…' : type === 'subscription' ? 'Activate subscription' : 'Save changes'}
      </button>
    </form>
  )
}
