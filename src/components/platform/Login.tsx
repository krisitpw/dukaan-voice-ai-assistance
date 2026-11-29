'use client'
import { useRef, useState } from 'react'
import { Icon } from '../shop/ShopIcon'
import { Brand, Field, input, primary, ErrorState } from './ui'
import { shopAPI } from '../shop/client'

export default function PlatformLogin({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const submitting = useRef(false)
  return (
    <main className="grid min-h-dvh bg-white text-[#17231C] lg:grid-cols-2">
      <section className="relative isolate flex flex-col overflow-hidden bg-gradient-to-br from-[#043d2b] via-[#064E36] to-[#087C38] px-6 py-8 text-white sm:px-12 lg:min-h-dvh lg:px-14 lg:py-10 xl:px-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-64 -top-32 -z-10 size-[650px] rounded-full border border-[#16A34A]/40 bg-[#16A34A]/10"
        />
        <Brand inverse />
        <span className="mt-8 inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/5 px-4 py-2 text-xs font-semibold sm:mt-12">
          <Icon name="shield" size={17} />
          Secure business platform for shopkeepers
        </span>
        <h1 className="mt-7 text-[38px] font-extrabold leading-[1.12] tracking-tight sm:text-5xl xl:text-[58px]">
          Every shop.
          <br />
          One powerful
          <br />
          <span className="text-[#86efac]">platform.</span>
        </h1>
        <p className="mt-5 max-w-lg text-sm leading-7 text-white/80 sm:text-base">
          Manage your Dukaan AI network, shopkeepers, subscriptions and voice experiences — all in
          one place.
        </p>
        <div className="mt-7 grid gap-5 sm:grid-cols-2">
          {(
            [
              { icon: 'spark', title: 'AI-powered commerce', text: 'Voice-first business tools' },
              { icon: 'user', title: 'Multi-shop management', text: 'Manage all your shops' },
              { icon: 'box', title: 'Flexible subscriptions', text: 'Scalable for every business' },
              { icon: 'chart', title: 'Insights & reports', text: 'Track growth and performance' },
            ] as const
          ).map((f) => (
            <div key={f.title} className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/10">
                <Icon name={f.icon} size={24} />
              </span>
              <div>
                <h2 className="text-sm font-bold">{f.title}</h2>
                <p className="mt-1 text-xs text-white/65">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="relative mx-auto mt-10 hidden w-full max-w-sm -rotate-3 rounded-3xl border-2 border-white/30 bg-white/15 p-3 shadow-2xl sm:block"
        >
          <div className="flex gap-1.5 px-2 py-2">
            {[0, 1, 2].map((n) => (
              <span key={n} className="size-2 rounded-full bg-white/80" />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-5">
            <div className="rounded-xl bg-[#E8F8EE] p-3">
              <div className="mb-7 h-2 w-14 rounded bg-[#86d99e]" />
              <div className="flex h-14 items-end gap-2">
                {['h-4', 'h-7', 'h-9', 'h-12', 'h-14'].map((h) => (
                  <span key={h} className={`${h} w-4 rounded-t bg-[#16A34A]`} />
                ))}
              </div>
            </div>
            <div className="flex flex-col items-center justify-center gap-4 rounded-xl bg-[#E8F8EE] text-[#16A34A]">
              <Icon name="mic" size={42} />
              <div className="flex items-center gap-1">
                {['h-2', 'h-4', 'h-6', 'h-3', 'h-5', 'h-2'].map((h, i) => (
                  <span key={i} className={`${h} w-1 rounded bg-[#16A34A]`} />
                ))}
              </div>
            </div>
          </div>
          <span className="absolute -right-4 -top-3 rounded-2xl bg-white p-4 text-[#087C38] shadow-lg">
            <Icon name="store" size={34} />
          </span>
        </div>
      </section>
      <section className="relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-white via-white to-[#F3FAF5] p-5 py-10 sm:p-10 xl:p-16">
        <div
          aria-hidden="true"
          className="absolute -right-36 -top-52 size-96 rounded-full border-[40px] border-[#E8F8EE]/60"
        />
        <div className="relative w-full max-w-xl rounded-3xl border border-[#E4EAE5] bg-white/95 p-6 shadow-[0_8px_40px_#064e3608] sm:p-10 xl:p-12">
          <span className="grid size-16 place-items-center rounded-2xl bg-[#E8F8EE] text-[#087C38]">
            <Icon name="store" size={36} />
          </span>
          <p className="mt-6 text-xs font-extrabold uppercase tracking-[.22em] text-[#087C38]">
            Platform login
          </p>
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">
            Welcome to Dukaan AI
          </h2>
          <p className="mt-3 text-sm text-[#717B74]">Sign in to access the platform console.</p>
          <form
            className="mt-8 space-y-5"
            onSubmit={async (e) => {
              e.preventDefault()
              if (submitting.current) return
              submitting.current = true
              setBusy(true)
              setError('')
              try {
                await shopAPI('/app-api/platform/auth', { email, password })
                setPassword('')
                await onSuccess()
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to sign in. Please retry.')
              } finally {
                submitting.current = false
                setBusy(false)
              }
            }}
          >
            <Field label="Administrator email">
              <input
                autoComplete="username"
                type="email"
                placeholder="you@company.com"
                className={input}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={busy}
                maxLength={254}
              />
            </Field>
            <Field label="Password">
              <span className="relative block">
                <input
                  autoComplete="current-password"
                  type={visible ? 'text' : 'password'}
                  placeholder="Enter your secure password"
                  className={`${input} pr-14`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  maxLength={128}
                  disabled={busy}
                />
                <button
                  type="button"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  aria-pressed={visible}
                  disabled={busy}
                  onClick={() => setVisible(!visible)}
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-lg text-[#717B74] focus-visible:outline-2 focus-visible:outline-[#087C38]"
                >
                  <Icon name="eye" size={19} />
                </button>
              </span>
            </Field>
            <ErrorState error={error} />
            <button className={`${primary} w-full py-3.5`} disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in to platform'}
              <Icon name="arrow" size={19} />
            </button>
          </form>
          <div className="mt-7 flex gap-3 rounded-xl bg-[#f4f6f5] p-4">
            <span className="text-[#087C38]">
              <Icon name="shield" size={22} />
            </span>
            <div>
              <h3 className="text-sm font-bold">Invite-only administration</h3>
              <p className="mt-1 text-xs leading-6 text-[#717B74]">
                Public registration is disabled. Your account must be provisioned by the platform
                administrator.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
