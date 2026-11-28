'use client'

import { StockModule, CustomersModule, ExpensesModule } from './shop/BusinessModules'
import { InvoiceModule } from './shop/InvoiceModules'
import ReportsModule from './shop/ReportsModule'
import VoiceAITest from './voice/VoiceAITest'
import type { VoiceNavControls } from './voice/voice-controls'
import SettingsModule from './shop/SettingsModule'
import { DashboardModule, BillsModule } from './shop/DashboardModules'
import { authenticationRequest } from '@/lib/auth-request'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { setOfflineWorkspace } from '@/lib/offline-store'
import PhoneSignIn from './PhoneSignIn'
import PasswordRecovery from './PasswordRecovery'

import { Icon, type IconName } from './shop/ShopIcon'
import { shopAPI, notifyShopRecordsChanged } from './shop/client'

type Screen =
  | 'home'
  | 'bills'
  | 'voice'
  | 'stock'
  | 'reports'
  | 'settings'
  | 'customers'
  | 'expenses'
  | 'invoice'
  | 'bill-detail'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

function Header({
  title,
  subtitle,
  back,
  onBack,
  onSettings,
  invoice = false,
}: {
  title: string
  subtitle?: string
  back?: boolean
  onBack?: () => void
  onSettings?: () => void
  invoice?: boolean
}) {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return (
    <header
      className={`topbar ${invoice ? 'bg-transparent! px-4! py-5! sm:px-6! [&_h1]:text-2xl! [&_.icon-btn]:size-12! [&_.icon-btn]:rounded-2xl! [&_.icon-btn]:text-[#087c38]! [&_.avatar]:rounded-full! [&_.avatar]:bg-[#087c38]!' : ''}`}
    >
      <div className="header-title">
        {back && (
          <button className="icon-btn" onClick={onBack} aria-label="Go back">
            <Icon name="back" />
          </button>
        )}
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      <div className="header-actions">
        {!back && (
          <>
            <span className="online-pill">
              <i /> {online ? 'Online' : 'Offline cache'}
            </span>
          </>
        )}
        {onSettings && (
          <button className="avatar" onClick={onSettings} aria-label="Open settings">
            AI
          </button>
        )}
      </div>
    </header>
  )
}

export function BottomNav({
  screen,
  go,
  voiceControls,
}: {
  screen: Screen
  go: (s: Screen) => void
  voiceControls?: VoiceNavControls | null
}) {
  const activeScreen = screen === 'invoice' || screen === 'bill-detail' ? 'bills' : screen
  const nav: { id: Screen; label: string; icon: IconName }[] = [
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'bills', label: 'Bills', icon: 'bill' },
    { id: 'voice', label: 'Voice', icon: 'mic' },
    { id: 'stock', label: 'Stock', icon: 'box' },
    { id: 'reports', label: 'Reports', icon: 'chart' },
  ]
  return (
    <nav className="bottom-nav" aria-label="Shop navigation">
      {voiceControls && (voiceControls.active || voiceControls.loading) && (
        <div className="voice-session-dock" aria-label="Conversation controls">
          <button
            type="button"
            className="voice-session-status"
            aria-label="Open voice conversation"
            onClick={() => go('voice')}
          >
            <span aria-live="polite" aria-atomic="true">
              {voiceControls.status}
            </span>
            <small>{voiceControls.muted ? 'Microphone muted' : 'Voice conversation'}</small>
          </button>
          {voiceControls.active && (
            <>
              <button
                type="button"
                className={`voice-session-mute ${voiceControls.muted ? 'is-muted' : ''}`}
                aria-label={voiceControls.muted ? 'Unmute conversation' : 'Mute conversation'}
                aria-pressed={voiceControls.muted}
                disabled={voiceControls.muteDisabled}
                onClick={voiceControls.mute}
              >
                {voiceControls.muting ? (
                  <span className="voice-control-spinner" aria-hidden="true" />
                ) : (
                  <Icon name={voiceControls.muted ? 'mic-off' : 'mic'} size={21} />
                )}
                <small>
                  {voiceControls.muting ? 'Updating...' : voiceControls.muted ? 'Unmute' : 'Mute'}
                </small>
              </button>
              <button
                type="button"
                className="voice-session-stop"
                aria-label="End conversation"
                disabled={voiceControls.endDisabled}
                onClick={voiceControls.end}
              >
                <Icon name="stop" size={20} />
                <small>{voiceControls.phase === 'stopping' ? 'Stopping...' : 'Stop'}</small>
              </button>
            </>
          )}
        </div>
      )}
      {nav.map((n) => (
        <button
          type="button"
          key={n.id}
          className={`${activeScreen === n.id ? 'active' : ''} ${n.id === 'voice' ? `voice-nav ${voiceControls?.active && voiceControls.muted ? 'is-muted' : ''} ${voiceControls?.active || voiceControls?.phase === 'failed' ? `is-${voiceControls.phase}` : ''}` : ''}`}
          aria-current={activeScreen === n.id ? 'page' : undefined}
          aria-label={
            n.id === 'voice' && screen === 'voice' ? voiceControls?.label || n.label : n.label
          }
          aria-pressed={
            n.id === 'voice' && screen === 'voice'
              ? Boolean(voiceControls?.active && !voiceControls.muted)
              : undefined
          }
          disabled={n.id === 'voice' && screen === 'voice' && voiceControls?.disabled}
          onClick={() => {
            if (n.id === 'voice' && screen === 'voice' && voiceControls) voiceControls.primary()
            else go(n.id)
          }}
        >
          <span className="nav-icon" aria-hidden="true">
            {n.id === 'voice' && voiceControls?.loading ? (
              <span className="voice-control-spinner" />
            ) : (
              <Icon
                name={
                  n.id === 'voice' && voiceControls?.active && voiceControls.muted
                    ? 'mic-off'
                    : n.id === 'voice' && voiceControls?.phase === 'speaking'
                      ? 'volume'
                      : n.icon
                }
              />
            )}
          </span>
          <small>{n.label}</small>
          {n.id === 'voice' && screen === 'voice' && !voiceControls?.active && (
            <span className="sr-only" aria-live="polite">
              {voiceControls?.status}
            </span>
          )}
        </button>
      ))}
    </nav>
  )
}

function SectionHead({
  title,
  action,
  onClick,
}: {
  title: string
  action?: string
  onClick?: () => void
}) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {action && (
        <button onClick={onClick}>
          {action} <Icon name="chevron" size={16} />
        </button>
      )}
    </div>
  )
}

type Go = (screen: Screen, id?: string) => void
function Home({ go }: { go: Go }) {
  return (
    <DashboardModule
      go={go}
      header={(name, shop) => (
        <Header
          title={name ? `Namaste, ${name.split(' ')[0]}` : 'Dukaan AI'}
          subtitle={shop}
          onSettings={() => go('settings')}
        />
      )}
    />
  )
}
function VoiceHeader({ go }: { go: Go }) {
  const [online, setOnline] = useState(true)
  const [shopName, setShopName] = useState('Your shop')
  useEffect(() => {
    let active = true
    const updateConnection = () => setOnline(navigator.onLine)
    updateConnection()
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    void shopAPI('/app-api/account')
      .then((account) => {
        if (active && typeof account.shop?.name === 'string') setShopName(account.shop.name)
      })
      .catch(() => {})
    return () => {
      active = false
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
    }
  }, [])
  return (
    <header className="voice-topbar">
      <div className="voice-brand flex-1">
        <span className="voice-brand-icon">
          <Icon name="store" size={22} />
        </span>
        <span className="min-w-0">
          <b className="truncate">Dukaan Dost AI</b>
          <small className="truncate">Aapka AI Dukaan Saathi</small>
        </span>
      </div>
      <div className="voice-topbar-actions shrink-0">
        <span
          className={`voice-connection ${online ? 'is-online' : 'is-offline'}`}
          aria-label={online ? 'Online' : 'Offline'}
        >
          <i aria-hidden="true" />{' '}
          <span className="hidden min-[380px]:inline">{online ? 'Online' : 'Offline'}</span>
        </span>
        <button
          type="button"
          className="voice-shop-pill"
          onClick={() => go('settings')}
          aria-label={`Shop settings for ${shopName}`}
        >
          <Icon name="store" size={16} />
          <span>{shopName}</span>
          <Icon name="chevron" size={13} />
        </button>
      </div>
    </header>
  )
}
function Voice({
  go,
  visible,
  onRecordsChanged,
  onVoiceControlsChange,
}: {
  go: Go
  visible: boolean
  onRecordsChanged: () => void
  onVoiceControlsChange: (controls: VoiceNavControls | null) => void
}) {
  const [savedBillId, setSavedBillId] = useState<string | null>(null)
  const [savedBillNumber, setSavedBillNumber] = useState<string | null>(null)
  const savedBill = async (id: string) => {
    setSavedBillId(id)
    setSavedBillNumber(null)
    try {
      const result = await shopAPI(`/app-api/data/bills/${encodeURIComponent(id)}`)
      if (typeof result.doc?.invoiceNumber === 'string')
        setSavedBillNumber(result.doc.invoiceNumber)
    } catch {
      // Keep the saved confirmation visible even when the invoice number cannot be reloaded.
    }
  }
  return (
    <>
      {visible && <VoiceHeader go={go} />}
      {visible && savedBillId && (
        <div className="voice-saved-bill" role="status">
          <span>
            {savedBillNumber
              ? `Bill ${savedBillNumber} saved successfully.`
              : 'Bill saved successfully.'}
          </span>
          <button type="button" onClick={() => go('invoice', savedBillId)}>
            View bill
          </button>
          <button
            type="button"
            aria-label="Dismiss saved bill notice"
            onClick={() => {
              setSavedBillId(null)
              setSavedBillNumber(null)
            }}
          >
            ×
          </button>
        </div>
      )}
      <VoiceAITest
        embedded
        visible={visible}
        onBill={savedBill}
        onControlsChange={onVoiceControlsChange}
        onNavigate={go}
        onRecordsChanged={onRecordsChanged}
        onNavigateToBills={() => go('bills')}
      />
    </>
  )
}
function Bills({ go }: { go: Go }) {
  return (
    <BillsModule
      header={
        <Header title="Bills" subtitle="Sales and payments" onSettings={() => go('settings')} />
      }
      go={go}
    />
  )
}
function Invoice({ go, billId }: { go: Go; billId: string | null; detail?: boolean }) {
  return (
    <InvoiceModule
      id={billId}
      header={
        <Header
          title="Bill Details"
          invoice
          onSettings={() => go('settings')}
          subtitle="Your shop invoice"
          back
          onBack={() => go('bills')}
        />
      }
    />
  )
}
function Stock({ go }: { go: Go }) {
  return (
    <StockModule
      header={
        <Header title="Stock" subtitle="Products and inventory" onSettings={() => go('settings')} />
      }
    />
  )
}
function Customers({ go }: { go: Go }) {
  return (
    <CustomersModule
      header={
        <Header
          title="Customers"
          subtitle="Customer accounts and payments"
          back
          onBack={() => go('home')}
        />
      }
      onBill={(id) => go('bill-detail', id)}
    />
  )
}
function Expenses({ go }: { go: Go }) {
  return (
    <ExpensesModule
      header={
        <Header title="Expenses" subtitle="Track shop expenses" back onBack={() => go('home')} />
      }
    />
  )
}
function Reports({ go }: { go: Go }) {
  return (
    <ReportsModule
      header={
        <Header title="Reports" subtitle="Actual shop records" onSettings={() => go('settings')} />
      }
    />
  )
}
function Settings({ go }: { go: Go }) {
  return (
    <SettingsModule
      header={
        <Header title="Settings" subtitle="Shop preferences" back onBack={() => go('home')} />
      }
    />
  )
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [idToken, setIdToken] = useState('')
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [form, setForm] = useState({ name: '', shopName: '', phone: '', email: '', password: '' })
  const update = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
    if (key === 'phone') setIdToken('')
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const request = authenticationRequest(mode, form, idToken)
      const response = await fetch(request.path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error?.message || 'Authentication failed.')
      onAuthenticated()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-brand">
        <span>
          <Icon name="store" size={30} />
        </span>
        <b>
          Dukaan <em>AI</em>
        </b>
      </div>
      <section className="auth-card">
        <span className="ai-badge">
          <Icon name="shield" size={15} /> Secure business account
        </span>
        <h1>{mode === 'login' ? 'Welcome back' : 'Apni dukaan shuru karein'}</h1>
        <p>
          {mode === 'login'
            ? 'Sign in to sync your shop securely.'
            : 'Create your private shop workspace in under a minute.'}
        </p>
        <form onSubmit={submit}>
          {mode === 'register' && (
            <>
              <label>
                Your name
                <input
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  autoComplete="name"
                  required
                />
              </label>
              <label>
                Shop name
                <input
                  value={form.shopName}
                  onChange={(e) => update('shopName', e.target.value)}
                  required
                />
              </label>
              <label>
                Mobile number
                <input
                  value={form.phone}
                  onChange={(e) => update('phone', e.target.value)}
                  inputMode="tel"
                  required
                />
              </label>
            </>
          )}
          <label>
            {mode === 'login' ? 'Email or verified phone number' : 'Email address'}
            <input
              value={form.email}
              onChange={(e) => update('email', e.target.value)}
              type={mode === 'login' ? 'text' : 'email'}
              autoComplete="email"
              required
            />
          </label>
          <label>
            Password
            <input
              value={form.password}
              onChange={(e) => update('password', e.target.value)}
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={8}
              required
            />
          </label>
          {error && <div className="auth-error">{error}</div>}
          <button type="submit" disabled={loading}>
            {loading
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign in securely'
                : 'Create shop account'}{' '}
            <Icon name="arrow" size={18} />
          </button>
        </form>
        <div className="mt-5 border-t border-zinc-100 pt-4">
          <button
            type="button"
            className="text-sm font-bold text-emerald-700"
            onClick={() => setPhoneOpen(!phoneOpen)}
          >
            {mode === 'login'
              ? 'Sign in with phone OTP'
              : idToken
                ? 'Phone verified'
                : 'Verify phone for OTP sign-in'}
          </button>
          {phoneOpen && (
            <div className="mt-4">
              <PhoneSignIn
                initialPhone={form.phone}
                label={mode === 'register' ? 'Verify registration phone' : 'Verify and sign in'}
                onToken={async (token, verifiedPhone) => {
                  if (mode === 'register') {
                    setIdToken(token)
                    if (verifiedPhone) setForm((current) => ({ ...current, phone: verifiedPhone }))
                    setPhoneOpen(false)
                    return
                  }
                  const response = await fetch('/app-api/auth/phone', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ idToken: token }),
                  })
                  const data = await response.json()
                  if (!response.ok) throw new Error(data.error?.message)
                  onAuthenticated()
                }}
              />
            </div>
          )}
        </div>
        <PasswordRecovery />
        <small>
          {mode === 'login' ? 'New to Dukaan AI?' : 'Already have an account?'}{' '}
          <button
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login')
              setError('')
              setIdToken('')
              setPhoneOpen(false)
            }}
          >
            {mode === 'login' ? 'Create account' : 'Sign in'}
          </button>
        </small>
        <div className="auth-trust">
          <Icon name="database" size={18} />
          <span>
            <b>Local-first by design</b>
            <small>Your offline data syncs only after you sign in.</small>
          </span>
        </div>
      </section>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<'loading' | 'signed-in' | 'signed-out'>('loading')
  const [screen, setScreen] = useState<Screen>('home')
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null)
  const [voiceControls, setVoiceControls] = useState<VoiceNavControls | null>(null)
  const recordsChanged = useCallback(() => notifyShopRecordsChanged(), [])
  const loadSession = async () => {
    try {
      const response = await fetch('/app-api/auth/me', { cache: 'no-store' })
      if (!response.ok) {
        localStorage.removeItem('dukaan-device-workspace')
        setSession('signed-out')
        return
      }
      const result = await response.json()
      const shopId = typeof result.user.shop === 'object' ? result.user.shop?.id : result.user.shop
      if (!shopId) {
        setSession('signed-out')
        return
      }
      setOfflineWorkspace(result.user.id, shopId)
      localStorage.setItem(
        'dukaan-device-workspace',
        JSON.stringify({ userId: result.user.id, shopId }),
      )
      setSession('signed-in')
    } catch {
      const cached = localStorage.getItem('dukaan-device-workspace')
      if (
        !navigator.onLine &&
        cached &&
        localStorage.getItem('dukaan-offline-enabled') !== 'false'
      ) {
        try {
          const identity = JSON.parse(cached)
          setOfflineWorkspace(identity.userId, identity.shopId)
          setSession('signed-in')
          return
        } catch {}
      }
      setSession('signed-out')
    }
  }
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      void navigator.serviceWorker.register('/sw.js')
    }
    void loadSession()
  }, [])
  const go = useCallback((s: Screen, id?: string) => {
    if (id) setSelectedBillId(id)
    setScreen(s)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])
  const page = useMemo(() => {
    switch (screen) {
      case 'home':
        return <Home go={go} />
      case 'voice':
        return null
      case 'bills':
        return <Bills go={go} />
      case 'invoice':
        return <Invoice go={go} billId={selectedBillId} />
      case 'bill-detail':
        return <Invoice go={go} billId={selectedBillId} detail />
      case 'stock':
        return <Stock go={go} />
      case 'customers':
        return <Customers go={go} />
      case 'expenses':
        return <Expenses go={go} />
      case 'reports':
        return <Reports go={go} />
      case 'settings':
        return <Settings go={go} />
    }
  }, [screen, selectedBillId])
  if (session === 'loading')
    return (
      <div className="app-loading">
        <span className="brand-mark">
          <Icon name="store" size={38} />
        </span>
        <b>Dukaan AI</b>
        <small>Loading your shop securely…</small>
      </div>
    )
  if (session === 'signed-out') return <AuthScreen onAuthenticated={() => void loadSession()} />
  return (
    <div className="app-shell">
      <div
        className={`app ${screen === 'voice' ? 'voice-app' : ''} ${voiceControls?.active || voiceControls?.loading ? 'has-voice-controls' : ''}`}
      >
        <div key={screen}>{page}</div>
        <Voice
          visible={screen === 'voice'}
          go={go}
          onRecordsChanged={recordsChanged}
          onVoiceControlsChange={setVoiceControls}
        />
        <BottomNav screen={screen} go={go} voiceControls={voiceControls} />
      </div>
    </div>
  )
}
