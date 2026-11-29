'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import type { Plan, PlatformSetting } from '@/payload-types'
import type { ProviderIntegration } from '@/lib/provider-catalog'
import {
  platformNavigation,
  platformHref,
  readPlatformLocation,
  type PlatformLocation,
  type PlatformIdentity,
  type PlatformOverview,
  type PlatformShop,
  type PlatformSubscription,
  type PlatformAnalytics,
  type PlatformUsage,
  type PlatformAudit,
} from '@/lib/platform-console'
import PlatformLogin from './platform/Login'
import PlatformShell from './platform/Shell'
import {
  platformAPI,
  PlanForm,
  ShopProfileForm,
  ProvisionShop,
  SubscriptionForm,
  AccessResult,
  type SetupAccess,
} from './platform/forms'
import {
  OverviewView,
  ShopTable,
  SubscriptionTable,
  PlansView,
  ProvidersView,
  AnalyticsView,
  AuditView,
  ShopDetailView,
  PlatformSettingsView,
  type ShopDetailData,
} from './platform/Views'
import { Icon } from './shop/ShopIcon'
import {
  Loading,
  ErrorState,
  Search,
  DateFilter,
  Metric,
  Pager,
  Dialog,
  Field,
  Empty,
  DataTable,
  Cell,
  Status,
  primary,
  secondary,
  input,
  date,
  number,
  muted,
} from './platform/ui'
const VoiceProviderSettings = dynamic(() => import('./voice/VoiceProviderSettings'), {
  loading: () => <Loading />,
})
const ProviderEditor = dynamic(() => import('./ProviderEditor'), { loading: () => <Loading /> })
const ServiceIntegrationEditor = dynamic(() => import('./ServiceIntegrationEditor'), {
  loading: () => <Loading />,
})
const ProviderTest = dynamic(() => import('./ProviderTest'), { loading: () => <Loading /> })

type Row =
  | Plan
  | PlatformSetting
  | ProviderIntegration
  | PlatformShop
  | PlatformSubscription
  | PlatformUsage
  | PlatformAudit
type Listing = {
  docs: Row[]
  totalDocs: number
  totalPages: number
  credentials?: { id: string; configured: boolean }[]
  analytics?: PlatformAnalytics
}
type WhatsAppActivity = {
  summary: { status: string; count: number }[]
  docs: {
    id: string
    shopName: string
    status: string
    errorCode: string | null
    updatedAt: string
  }[]
  totalDocs: number
  totalPages: number
  lastReceipt: string | null
}
const descriptions: Record<string, string> = {
  overview: 'Monitor your Dukaan AI network, shops and usage in real time.',
  shops: 'Manage all registered shops on Dukaan AI.',
  subscriptions: 'All shop subscriptions and their current status.',
  plans: 'Manage pricing, limits and features for your shopkeepers.',
  integrations: 'Configure and manage AI providers for voice and text processing.',
  'voice-engines': 'Manage independent Agora and Sarvam voice experiences.',
  whatsapp: 'Configure business messaging and review recorded delivery status.',
  firebase: 'Manage supported authentication integrations and access readiness.',
  usage: 'Understand service adoption, usage and recorded latency.',
  audit: 'Review privileged changes across your platform.',
  settings: 'Configure your Dukaan AI platform.',
}
export default function SuperadminApp({ loginPage = false }: { loginPage?: boolean }) {
  const router = useRouter(),
    [user, setUser] = useState<PlatformIdentity | null>(null),
    [checking, setChecking] = useState(true),
    [sessionError, setSessionError] = useState('')
  const [location, setLocation] = useState<PlatformLocation>({ view: 'overview' }),
    [rows, setRows] = useState<Row[]>([]),
    [overview, setOverview] = useState<PlatformOverview | null>(null),
    [analytics, setAnalytics] = useState<PlatformAnalytics | null>(null),
    [detail, setDetail] = useState<ShopDetailData | null>(null),
    [wa, setWa] = useState<WhatsAppActivity | null>(null)
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [version, setVersion] = useState(0),
    [loggingOut, setLoggingOut] = useState(false)
  const [search, setSearch] = useState(''),
    [debounced, setDebounced] = useState(''),
    [status, setStatus] = useState(''),
    [accountStatus, setAccountStatus] = useState(''),
    [planFilter, setPlanFilter] = useState(''),
    [provider, setProvider] = useState(''),
    [capability, setCapability] = useState(''),
    [shopFilter, setShopFilter] = useState(''),
    [actor, setActor] = useState(''),
    [action, setAction] = useState('')
  const [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [total, setTotal] = useState(0),
    [days, setDays] = useState('30'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const [configured, setConfigured] = useState<Record<string, boolean>>({}),
    [plans, setPlans] = useState<Plan[]>([]),
    [planSearch, setPlanSearch] = useState('')
  const [modal, setModal] = useState<
      'plan' | 'provider' | 'provision' | 'subscription' | 'profile' | null
    >(null),
    [editingPlan, setEditingPlan] = useState<Plan | null>(null),
    [editingProvider, setEditingProvider] = useState<ProviderIntegration | null>(null),
    [preset, setPreset] = useState<'agora' | 'sarvam' | 'murf' | undefined>(),
    [editingShop, setEditingShop] = useState<PlatformShop | null>(null),
    [editingSubscription, setEditingSubscription] = useState<PlatformSubscription | undefined>(),
    [setup, setSetup] = useState<SetupAccess | null>(null)
  const [confirmation, setConfirmation] = useState<{
      type: 'status' | 'reset'
      shop: PlatformShop
    } | null>(null),
    [pending, setPending] = useState(false),
    [testing, setTesting] = useState<ProviderIntegration | null>(null),
    [testingId, setTestingId] = useState<string | null>(null)
  const generation = useRef(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const checkSession = useCallback(async () => {
    setChecking(true)
    setSessionError('')
    try {
      const result = await platformAPI<{ user: PlatformIdentity }>('auth')
      setUser(result.user)
    } catch (e) {
      setUser(null)
      if ((e as { status?: number }).status !== 401 && (e as { status?: number }).status !== 403)
        setSessionError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }, [])
  useEffect(() => {
    void checkSession()
  }, [checkSession])
  useEffect(() => {
    const read = () => {
      setLocation(readPlatformLocation(window.location.search))
      setModal(null)
      setSearch('')
      setDebounced('')
      setStatus('')
      setAccountStatus('')
      setPlanFilter('')
      setShopFilter('')
      setProvider('')
      setCapability('')
      setActor('')
      setAction('')
      setPage(1)
    }
    read()
    window.addEventListener('popstate', read)
    return () => window.removeEventListener('popstate', read)
  }, [])
  useEffect(() => {
    if (checking || sessionError) return
    if (!user && !loginPage) {
      router.replace(
        `/superadmin/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      )
    } else if (user && loginPage) {
      const target = new URLSearchParams(window.location.search).get('next')
      router.replace(target?.startsWith('/superadmin?') ? target : '/superadmin')
    }
  }, [user, checking, loginPage, router, sessionError])
  const navigate = useCallback((next: PlatformLocation) => {
    window.history.pushState({}, '', platformHref(next))
    setLocation(next)
    setPage(1)
    setSearch('')
    setDebounced('')
    setStatus('')
    setAccountStatus('')
    setPlanFilter(next.plan || '')
    setShopFilter('')
    setProvider('')
    setCapability('')
    setActor('')
    setAction('')
    setModal(null)
    setDetail(null)
    setError('')
    setMessage('')
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search)
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 8000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    if (!user || !['shops', 'subscriptions'].includes(location.view)) return
    const c = new AbortController(),
      timer = setTimeout(() => {
        platformAPI<{ docs: Plan[] }>(
          `plans?search=${encodeURIComponent(planSearch)}`,
          undefined,
          'GET',
          c.signal,
        )
          .then((r) => setPlans(r.docs))
          .catch(() => {})
      }, 200)
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [user, version, planSearch, location.view])
  const usesDateRange =
    ['overview', 'subscriptions', 'integrations', 'whatsapp', 'usage', 'audit'].includes(
      location.view,
    ) && !location.shop
  const query = new URLSearchParams({
    page: String(page),
    search: debounced,
    status,
    accountStatus,
    plan: planFilter || location.plan || '',
    provider,
    capability,
    shop: shopFilter,
    actor,
    action,
    ...(usesDateRange ? (days === 'custom' ? { from, to } : { days }) : {}),
  }).toString()
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!user || loginPage) return
      const request = ++generation.current
      setLoading(true)
      setError('')
      if (usesDateRange && days === 'custom' && (!from || !to)) {
        setError('Choose both a start and end date.')
        setLoading(false)
        return
      }
      try {
        if (location.shop && location.view === 'shops') {
          const value = await platformAPI<ShopDetailData>(
            `shop-detail?id=${encodeURIComponent(location.shop)}`,
            undefined,
            'GET',
            signal,
          )
          if (request === generation.current) setDetail(value)
        } else if (location.view === 'overview') {
          const value = await platformAPI<PlatformOverview>(
            `console-overview?${query}`,
            undefined,
            'GET',
            signal,
          )
          if (request === generation.current) setOverview(value)
        } else if (location.view !== 'voice-engines') {
          const resource =
            location.view === 'shops'
              ? 'console-shops'
              : location.view === 'subscriptions'
                ? 'console-subscriptions'
                : location.view === 'usage'
                  ? 'console-usage'
                  : location.view === 'audit'
                    ? 'console-audit'
                    : ['integrations', 'whatsapp', 'firebase'].includes(location.view)
                      ? 'integrations'
                      : location.view
          const params = new URLSearchParams(query)
          if (['whatsapp', 'firebase'].includes(location.view))
            params.set('provider', location.view)
          const filters = params.toString()
          const value = await platformAPI<Listing>(
            `${resource}?${filters}`,
            undefined,
            'GET',
            signal,
          )
          if (request !== generation.current) return
          setRows(value.docs)
          setTotal(value.totalDocs)
          setPages(value.totalPages)
          setAnalytics(value.analytics || null)
          if (value.credentials)
            setConfigured(Object.fromEntries(value.credentials.map((c) => [c.id, c.configured])))
          if (['shops', 'subscriptions'].includes(location.view)) {
            const summary = await platformAPI<PlatformOverview>(
              'console-overview',
              undefined,
              'GET',
              signal,
            )
            if (request === generation.current) setOverview(summary)
          }
          if (['integrations', 'whatsapp', 'firebase'].includes(location.view)) {
            const usage = await platformAPI<{ analytics: PlatformAnalytics }>(
              `console-usage?${query}`,
              undefined,
              'GET',
              signal,
            )
            if (request === generation.current) setAnalytics(usage.analytics)
          }
          if (location.view === 'whatsapp') {
            const activity = await platformAPI<WhatsAppActivity>(
              `whatsapp-activity?${query}`,
              undefined,
              'GET',
              signal,
            )
            if (request === generation.current) setWa(activity)
          }
        }
      } catch (e) {
        if (signal?.aborted || request !== generation.current) return
        if ((e as { status?: number }).status === 401) {
          setUser(null)
          return
        }
        setError((e as Error).message)
      } finally {
        if (request === generation.current && !signal?.aborted) setLoading(false)
      }
    },
    [user, loginPage, location.shop, location.view, query, days, from, to, usesDateRange],
  )
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, version])
  const saved = (text: string) => {
    setModal(null)
    setMessage(text)
    refresh()
  }
  const configure = async (item?: ProviderIntegration, p?: 'agora' | 'sarvam' | 'murf') => {
    try {
      let existing = item
      if (!existing && p) {
        const result = await platformAPI<{ docs: ProviderIntegration[] }>(
          `integrations?provider=${p}`,
        )
        existing = result.docs.find(
          (row) => row.capability === (p === 'agora' ? 'transport' : p === 'murf' ? 'tts' : 'stt'),
        )
      }
      setEditingProvider(existing || null)
      setPreset(p)
      setModal('provider')
    } catch (error) {
      setError((error as Error).message)
    }
  }
  const manage = (s?: PlatformSubscription) => {
    setEditingSubscription(s)
    setModal('subscription')
  }
  async function test(item: ProviderIntegration) {
    if (item.capability === 'stt') {
      setTesting(item)
      return
    }
    if (testingId) return
    setTestingId(item.id)
    setError('')
    try {
      const result = await platformAPI<{ message?: string }>('test', { id: item.id })
      setMessage(result.message || 'Provider test completed.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setTestingId(null)
      refresh()
    }
  }
  const title = platformNavigation.find((n) => n.id === location.view)!.label
  const filters =
    ['shops', 'subscriptions', 'plans', 'integrations', 'usage', 'audit'].includes(location.view) &&
    !location.shop
  const dateEnabled =
    ['overview', 'subscriptions', 'integrations', 'whatsapp', 'usage', 'audit'].includes(
      location.view,
    ) && !location.shop
  if (checking)
    return (
      <div className="min-h-dvh bg-[#F7F9F8] p-8">
        <Loading />
      </div>
    )
  if (!user || loginPage)
    return (
      <>
        {sessionError && (
          <div className="p-4">
            <ErrorState error={sessionError} retry={() => void checkSession()} />
          </div>
        )}
        <PlatformLogin
          onSuccess={async () => {
            const result = await platformAPI<{ user: PlatformIdentity }>('auth')
            setUser(result.user)
            refresh()
          }}
        />
      </>
    )
  return (
    <PlatformShell
      user={user}
      location={location}
      navigate={navigate}
      loggingOut={loggingOut}
      logout={async () => {
        if (loggingOut) return
        setLoggingOut(true)
        try {
          await platformAPI('auth', undefined, 'DELETE')
          setUser(null)
          setRows([])
          setOverview(null)
          setDetail(null)
          setSetup(null)
          setModal(null)
          router.replace('/superadmin/login')
        } catch (e) {
          setError((e as Error).message)
        } finally {
          setLoggingOut(false)
        }
      }}
    >
      {!location.shop && (
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight lg:text-[28px]">
              {location.view === 'overview' ? 'Platform overview' : title}
            </h1>
            <p className={`mt-1.5 ${muted}`}>{descriptions[location.view]}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {dateEnabled && (
              <DateFilter
                days={days}
                from={from}
                to={to}
                onChange={(v) => {
                  if (v.days !== undefined) setDays(v.days)
                  if (v.from !== undefined) setFrom(v.from)
                  if (v.to !== undefined) setTo(v.to)
                  setPage(1)
                }}
              />
            )}
            <button
              className={secondary}
              disabled={loading}
              aria-label="Refresh platform data"
              onClick={refresh}
            >
              <Icon name="clock" size={16} />
            </button>
            {['shops', 'plans', 'subscriptions', 'integrations', 'whatsapp', 'firebase'].includes(
              location.view,
            ) && (
              <button
                className={primary}
                onClick={() => {
                  setEditingPlan(null)
                  setEditingProvider(null)
                  setPreset(undefined)
                  setEditingSubscription(undefined)
                  setModal(
                    location.view === 'shops'
                      ? 'provision'
                      : location.view === 'plans'
                        ? 'plan'
                        : location.view === 'subscriptions'
                          ? 'subscription'
                          : 'provider',
                  )
                }}
              >
                <Icon name="plus" size={17} />
                {location.view === 'shops'
                  ? 'Add Shopkeeper'
                  : location.view === 'plans'
                    ? 'Add Plan'
                    : location.view === 'subscriptions'
                      ? 'Assign Plan'
                      : location.view === 'integrations'
                        ? 'Add Provider'
                        : 'Configure'}
              </button>
            )}
          </div>
        </div>
      )}
      {message && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#bde7ca] bg-[#E8F8EE] p-4 text-sm text-[#087C38]"
        >
          {message}
          <button aria-label="Dismiss notification" onClick={() => setMessage('')}>
            ×
          </button>
        </div>
      )}
      <ErrorState error={error} retry={() => void load()} />
      {filters && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div className="min-w-56 flex-1">
            <Search
              value={search}
              onChange={setSearch}
              placeholder={
                location.view === 'shops'
                  ? 'Search shop, owner, phone or email…'
                  : location.view === 'subscriptions'
                    ? 'Search shop or plan…'
                    : location.view === 'audit'
                      ? 'Search action…'
                      : 'Search by name…'
              }
            />
          </div>
          {['shops', 'subscriptions'].includes(location.view) && (
            <>
              <input
                aria-label="Find plan filter"
                className={`${input} w-36`}
                value={planSearch}
                placeholder="Find plan…"
                onChange={(e) => setPlanSearch(e.target.value)}
              />
              <select
                aria-label="Filter by plan"
                className={`${input} w-auto max-w-48`}
                value={planFilter || location.plan || ''}
                onChange={(e) => {
                  setPlanFilter(e.target.value)
                  if (location.plan) setLocation((l) => ({ ...l, plan: undefined }))
                  setPage(1)
                }}
              >
                <option value="">All Plans</option>
                {(planFilter || location.plan) &&
                  !plans.some((p) => p.id === (planFilter || location.plan)) && (
                    <option value={planFilter || location.plan}>Selected plan</option>
                  )}
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {location.view === 'shops' && (
                <select
                  aria-label="Filter account status"
                  className={`${input} w-auto`}
                  value={accountStatus}
                  onChange={(e) => {
                    setAccountStatus(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All account states</option>
                  <option value="active">Active shop access</option>
                  <option value="suspended">Suspended shop access</option>
                </select>
              )}
              <select
                aria-label="Filter by status"
                className={`${input} w-auto`}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">All subscription states</option>
                {['active', 'trial', 'scheduled', 'expired', 'cancelled'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </>
          )}
          {location.view === 'integrations' && (
            <select
              className={`${input} w-auto`}
              aria-label="Provider filter"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value)
                setPage(1)
              }}
            >
              <option value="">All providers</option>
              {[
                'openai',
                'gemini',
                'anthropic',
                'sarvam',
                'deepgram',
                'agora',
                'murf',
                'google',
              ].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
          {location.view === 'usage' && (
            <>
              <input
                aria-label="Provider"
                className={`${input} w-36`}
                placeholder="Provider…"
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value)
                  setPage(1)
                }}
              />
              <select
                className={`${input} w-auto`}
                aria-label="Capability"
                value={capability}
                onChange={(e) => {
                  setCapability(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">All capabilities</option>
                {['stt', 'llm', 'tts', 'whatsapp'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </>
          )}
          {['usage', 'audit'].includes(location.view) && (
            <input
              aria-label="Shop ID filter"
              className={`${input} w-44`}
              placeholder="Exact shop ID…"
              value={shopFilter}
              onChange={(e) => {
                setShopFilter(e.target.value)
                setPage(1)
              }}
            />
          )}
          {location.view === 'audit' && (
            <>
              <input
                aria-label="Administrator ID filter"
                className={`${input} w-44`}
                placeholder="Administrator ID…"
                value={actor}
                onChange={(e) => {
                  setActor(e.target.value)
                  setPage(1)
                }}
              />
              <input
                aria-label="Action filter"
                className={`${input} w-40`}
                placeholder="Action contains…"
                value={action}
                onChange={(e) => {
                  setAction(e.target.value)
                  setPage(1)
                }}
              />
            </>
          )}
        </div>
      )}
      {loading ? (
        <Loading />
      ) : error ? null : location.shop && location.view === 'shops' ? (
        detail && (
          <ShopDetailView
            data={detail}
            tab={
              ['overview', 'subscription', 'usage', 'settings', 'audit'].includes(
                location.tab || '',
              )
                ? location.tab!
                : 'overview'
            }
            onTab={(tab) => {
              window.history.pushState({}, '', platformHref({ ...location, tab }))
              setLocation((value) => ({ ...value, tab }))
            }}
            edit={() => {
              setEditingShop(detail.shop)
              setModal('profile')
            }}
            assign={() => manage()}
            manage={manage}
            toggle={() => setConfirmation({ type: 'status', shop: detail.shop })}
            reset={() => setConfirmation({ type: 'reset', shop: detail.shop })}
            back={() => navigate({ view: 'shops' })}
          />
        )
      ) : (
        <>
          {location.view === 'overview' && overview && (
            <OverviewView overview={overview} navigate={navigate} />
          )}
          {location.view === 'shops' && (
            <>
              {overview && (
                <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Metric label="Total Shops" value={number(overview.shops)} icon="store" />
                  <Metric label="Active Shops" value={number(overview.activeShops)} icon="check" />
                  <Metric label="Trial assignments" value={number(overview.trial)} icon="clock" />
                  <Metric
                    label="Suspended Shops"
                    value={number(overview.shops - overview.activeShops)}
                    icon="pause"
                  />
                </div>
              )}
              <ShopTable
                shops={rows as PlatformShop[]}
                open={(shop) => navigate({ view: 'shops', shop })}
                edit={(shop) => {
                  setEditingShop(shop)
                  setModal('profile')
                }}
              />
            </>
          )}
          {location.view === 'subscriptions' && (
            <>
              {overview && (
                <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Metric
                    label="Total Subscriptions"
                    value={number(overview.subscriptions)}
                    icon="box"
                  />
                  <Metric
                    label="Active / trial"
                    value={number(overview.activeSubscriptions)}
                    icon="check"
                  />
                  <Metric
                    label="Expiring in 7 days"
                    value={number(overview.expiring)}
                    icon="clock"
                  />
                  <Metric label="Expired" value={number(overview.expired)} icon="pause" />
                </div>
              )}
              <SubscriptionTable rows={rows as PlatformSubscription[]} manage={manage} />
            </>
          )}
          {location.view === 'plans' && (
            <PlansView
              rows={rows as Plan[]}
              edit={(p) => {
                setEditingPlan(p)
                setModal('plan')
              }}
              subscribers={(p) => navigate({ view: 'subscriptions', plan: p.id })}
            />
          )}
          {['integrations', 'whatsapp', 'firebase'].includes(location.view) && (
            <ProvidersView
              rows={rows as ProviderIntegration[]}
              configured={configured}
              analytics={analytics}
              configure={(item) => configure(item)}
              test={(item) => void test(item)}
              testingId={testingId}
              refresh={() => load()}
              notify={setMessage}
            />
          )}
          {location.view === 'voice-engines' && (
            <VoiceProviderSettings
              onConfigureAgora={() => configure(undefined, 'agora')}
              onConfigureMurf={() => configure(undefined, 'murf')}
              onConfigureSarvam={() => configure(undefined, 'sarvam')}
            />
          )}
          {location.view === 'firebase' && (
            <section className="mt-5 rounded-xl border border-[#E4EAE5] bg-white p-5">
              <h2 className="text-sm font-bold">Supported login methods</h2>
              <p className={`mt-2 ${muted}`}>
                Shopkeepers use email/password and configured Firebase phone OTP. Superadmin
                accounts use the separate platform email/password realm. Firebase Admin access tests
                do not prove successful OTP delivery on a physical device.
              </p>
            </section>
          )}
          {location.view === 'whatsapp' && wa && (
            <section className="mt-6 space-y-4">
              <h2 className="text-sm font-bold">Recorded delivery history</h2>
              <p className={muted}>
                Last verified webhook receipt: {date(wa.lastReceipt, true)}. Accepted means the
                provider accepted a request; only verified status callbacks establish delivery/read
                status.
              </p>
              <div className="flex flex-wrap gap-2">
                {wa.summary.map((s) => (
                  <span
                    key={s.status}
                    className="rounded-lg border border-[#E4EAE5] bg-white px-3 py-2 text-xs"
                  >
                    {s.status}: <b>{number(s.count)}</b>
                  </span>
                ))}
              </div>
              <DataTable
                headings={['Shop', 'Status', 'Error code', 'Last update']}
                empty={!wa.docs.length}
              >
                {wa.docs.map((m) => (
                  <tr key={m.id}>
                    <Cell>{m.shopName}</Cell>
                    <Cell>
                      <Status value={m.status} />
                    </Cell>
                    <Cell>{m.errorCode || '—'}</Cell>
                    <Cell>{date(m.updatedAt, true)}</Cell>
                  </tr>
                ))}
              </DataTable>
              <Pager page={page} pages={wa.totalPages} total={wa.totalDocs} onPage={setPage} />
            </section>
          )}
          {location.view === 'usage' && analytics && (
            <AnalyticsView analytics={analytics} rows={rows as PlatformUsage[]} />
          )}
          {location.view === 'audit' && <AuditView rows={rows as PlatformAudit[]} />}
          {location.view === 'settings' && (
            <PlatformSettingsView
              initial={rows[0] as PlatformSetting | undefined}
              version={version}
              onSaved={(text) => {
                setMessage(text)
                refresh()
              }}
              navigate={navigate}
            />
          )}
          {!['overview', 'voice-engines', 'settings', 'whatsapp'].includes(location.view) && (
            <Pager page={page} pages={pages} total={total} onPage={setPage} />
          )}
        </>
      )}
      {modal === 'plan' && (
        <PlanForm initial={editingPlan} close={() => setModal(null)} onSaved={saved} />
      )}
      {modal === 'profile' && editingShop && (
        <ShopProfileForm shop={editingShop} close={() => setModal(null)} onSaved={saved} />
      )}
      {modal === 'provision' && (
        <ProvisionShop
          close={() => setModal(null)}
          onSaved={(id) => {
            setModal(null)
            navigate({ view: 'shops', shop: id })
            setMessage('Shopkeeper provisioned. Share the account setup link privately.')
            refresh()
          }}
          onAccess={setSetup}
        />
      )}
      {modal === 'subscription' && (
        <SubscriptionForm
          initial={editingSubscription}
          shopId={location.shop}
          close={() => setModal(null)}
          onSaved={saved}
        />
      )}
      {modal === 'provider' && (
        <Dialog
          title={
            location.view === 'whatsapp'
              ? 'Configure WhatsApp Business'
              : location.view === 'firebase'
                ? 'Configure authentication'
                : 'Configure AI provider'
          }
          close={() => setModal(null)}
        >
          {location.view === 'whatsapp' || location.view === 'firebase' ? (
            <ServiceIntegrationEditor
              provider={location.view}
              integration={editingProvider}
              onSaved={async () =>
                saved('Integration saved. Run a configuration test to verify access.')
              }
            />
          ) : (
            <ProviderEditor
              defaultProvider={preset}
              integration={editingProvider}
              onSaved={async () => saved('Provider saved. Run a connection test to verify it.')}
            />
          )}
        </Dialog>
      )}
      {testing && (
        <Dialog title="Test speech provider" close={() => setTesting(null)}>
          <ProviderTest
            integration={testing}
            onFailure={() => load()}
            onSuccess={async (message) => {
              setTesting(null)
              setMessage(message)
              refresh()
            }}
          />
        </Dialog>
      )}
      {confirmation && (
        <Dialog
          title={
            confirmation.type === 'status'
              ? 'Confirm shop access change'
              : 'Prepare shop access reset'
          }
          close={() => setConfirmation(null)}
          busy={pending}
        >
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (pending) return
              const form = new FormData(e.currentTarget)
              setPending(true)
              setError('')
              try {
                if (confirmation.type === 'status') {
                  await platformAPI('shops', {
                    id: confirmation.shop.id,
                    status: confirmation.shop.status === 'suspended' ? 'active' : 'suspended',
                  })
                  setMessage('Shop access status updated.')
                } else {
                  const result = await platformAPI<{ access: SetupAccess }>('shop-access', {
                    id: confirmation.shop.id,
                    delivery: form.get('delivery'),
                    confirmed: true,
                  })
                  setSetup(result.access)
                }
                setConfirmation(null)
                refresh()
              } catch (e) {
                setError((e as Error).message)
              } finally {
                setPending(false)
              }
            }}
          >
            <p className={muted}>
              {confirmation.type === 'status'
                ? `${confirmation.shop.status === 'suspended' ? 'Activate' : 'Suspend'} access for ${confirmation.shop.name}? Business records and payment history are preserved.`
                : `Prepare a one-use password setup link for the existing owner of ${confirmation.shop.name}. The current password is not changed until the link is used.`}
            </p>
            {confirmation.type === 'reset' && (
              <Field label="Setup-link delivery">
                <select name="delivery" className={input}>
                  <option value="manual">Display once for private sharing</option>
                  <option value="email">Configured email service</option>
                </select>
              </Field>
            )}
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" required className="size-4 shrink-0 accent-[#087C38]" />I
              confirm this privileged change.
            </label>
            <ErrorState error={error} />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button className={primary} disabled={pending}>
                {pending ? 'Updating…' : 'Confirm'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {setup && <AccessResult access={setup} close={() => setSetup(null)} />}
    </PlatformShell>
  )
}
