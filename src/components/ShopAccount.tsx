'use client'
import { useEffect, useState } from 'react'
import PhoneSignIn from './PhoneSignIn'
import type { Plan, Shop, Subscription } from '@/payload-types'
import { clearOfflineWorkspace } from '@/lib/offline-store'
import { shopAPI, input, button, Field, ErrorBox } from './shop/client'
type Account = {
  user: {
    name: string
    email: string
    language: string
    role: string
    phone?: string
    phoneLinked?: boolean
  }
  shop: Shop
  plan: Plan | null
  subscription: Subscription | null
  plans: Plan[]
  usage: { aiRequests: number; voiceMinutes: number }
}
export default function ShopAccount() {
  const [data, setData] = useState<Account | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [name, setName] = useState(''),
    [language, setLanguage] = useState('hinglish'),
    [busy, setBusy] = useState(false),
    [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    shopAPI<Account>('/app-api/account')
      .then((result) => {
        if (active) {
          setData(result)
          setName(result.user.name)
          setLanguage(result.user.language)
        }
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
    return () => {
      active = false
    }
  }, [version])
  return (
    <div className="space-y-5">
      <ErrorBox error={error} retry={() => setVersion((value) => value + 1)} />
      {!data && !error && (
        <p role="status" className="text-sm text-zinc-500">
          Loading account…
        </p>
      )}
      {data && (
        <>
          <section className="rounded-2xl bg-emerald-50 p-4">
            <p className="text-xs font-bold uppercase text-emerald-700">Your subscription</p>
            <h2 className="mt-2 text-xl font-bold">{data.plan?.name || 'Activation required'}</h2>
            <p className="mt-2 text-xs text-zinc-600">
              {data.subscription
                ? `Valid until ${new Date(data.subscription.endsAt).toLocaleDateString('en-IN')}`
                : 'Your existing records remain available. Contact the administrator to activate a plan.'}
            </p>
            {[
              {
                label: 'AI requests',
                used: data.usage.aiRequests,
                max: data.plan?.aiRequests || 0,
              },
              {
                label: 'Voice minutes (estimated)',
                used: Math.ceil(data.usage.voiceMinutes),
                max: data.plan?.voiceMinutes || 0,
              },
            ].map((meter) => (
              <div className="mt-3" key={meter.label}>
                <p className="flex justify-between text-xs">
                  <span>{meter.label}</span>
                  <span>
                    {meter.used} / {meter.max}
                  </span>
                </p>
                <progress
                  className="mt-2 h-2 w-full accent-emerald-600"
                  value={meter.used}
                  max={meter.max || 1}
                />
              </div>
            ))}
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-bold">Available plans</summary>
              {data.plans.map((plan) => (
                <p className="mt-3 rounded-xl bg-white p-3 text-xs" key={plan.id}>
                  <b>{plan.name}</b> · ₹{plan.price} / {plan.billingCycle}
                  <br />
                  {plan.maxProducts} products · {plan.maxBills} bills
                  <br />
                  Contact the administrator for activation or renewal.
                </p>
              ))}
            </details>
          </section>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault()
              setBusy(true)
              setError('')
              setMessage('')
              try {
                await shopAPI('/app-api/account', { name, language }, 'PATCH')
                setMessage('Account and language saved. Voice uses your chosen language.')
              } catch (error) {
                setError(String(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            <p className="text-xs text-zinc-500">
              {data.user.email} · {data.user.role}
            </p>
            <Field label="Your name">
              <input
                className={input}
                value={name}
                maxLength={120}
                required
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Language">
              <select
                className={input}
                value={language}
                disabled={busy}
                onChange={(event) => setLanguage(event.target.value)}
              >
                <option value="hinglish">Hinglish</option>
                <option value="hi">Hindi</option>
                <option value="en">English</option>
              </select>
            </Field>
            <button className={`${button} w-full`} disabled={busy}>
              {busy ? 'Saving…' : 'Save account settings'}
            </button>
          </form>
          <details className="border-t pt-4">
            <summary className="cursor-pointer text-sm font-bold">
              {data.user.phoneLinked ? 'Manage linked phone' : 'Link phone for OTP sign-in'}
            </summary>
            <p className="my-3 text-xs leading-5 text-zinc-500">
              Verify a number you own. Linking it enables OTP login for this existing account; it
              does not create another shop.
            </p>
            <PhoneSignIn
              initialPhone={data.user.phone || ''}
              label="Link verified phone"
              onToken={async (idToken) => {
                await shopAPI('/app-api/auth/phone', { idToken, link: true })
                setMessage('Verified phone linked. You can sign in with OTP.')
              }}
            />
          </details>
          {message && (
            <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">
              {message}
            </p>
          )}
          <button
            disabled={busy}
            className="text-sm font-bold text-red-600"
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                await shopAPI('/app-api/auth/logout', {}, 'POST')
                clearOfflineWorkspace()
                localStorage.removeItem('dukaan-device-workspace')
                window.location.assign('/')
              } catch (error) {
                setError(String(error))
                setBusy(false)
              }
            }}
          >
            Sign out of all sessions
          </button>
        </>
      )}
    </div>
  )
}
