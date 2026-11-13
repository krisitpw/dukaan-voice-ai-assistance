'use client'
import { useEffect, useRef, useState } from 'react'
import type { Auth, ConfirmationResult, RecaptchaVerifier } from 'firebase/auth'
import { normalizePhone, phoneError } from '@/lib/phone-client'
export default function PhoneSignIn({
  onToken,
  label = 'Verify phone number',
  initialPhone = '',
}: {
  onToken: (token: string, phone?: string) => Promise<void>
  label?: string
  initialPhone?: string
}) {
  const [phone, setPhone] = useState(initialPhone),
    [otp, setOtp] = useState(''),
    [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cooldown, setCooldown] = useState(0)
  const captcha = useRef<HTMLDivElement>(null),
    verifier = useRef<RecaptchaVerifier | null>(null),
    authRef = useRef<Auth | null>(null),
    alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      verifier.current?.clear()
    }
  }, [])
  useEffect(() => {
    if (!cooldown) return
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])
  async function send() {
    setBusy(true)
    setError('')
    try {
      const normalized = normalizePhone(phone)
      if (!/^\+[1-9]\d{7,14}$/.test(normalized))
        throw new Error('Enter a valid phone number including country code.')
      const response = await fetch('/app-api/auth/phone', { cache: 'no-store' }),
        data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || 'Phone sign-in is unavailable.')
      const [
        { initializeApp, getApps },
        { getAuth, RecaptchaVerifier, signInWithPhoneNumber, inMemoryPersistence, setPersistence },
      ] = await Promise.all([import('firebase/app'), import('firebase/auth')])
      if (!alive.current || !captcha.current) return
      const fingerprint = JSON.stringify(data.config)
          .split('')
          .reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0)
          .toString(36),
        name = `dukaan-phone-${fingerprint}`
      const app = getApps().find((app) => app.name === name) || initializeApp(data.config, name),
        auth = getAuth(app)
      authRef.current = auth
      await setPersistence(auth, inMemoryPersistence)
      verifier.current?.clear()
      verifier.current = new RecaptchaVerifier(auth, captcha.current, { size: 'invisible' })
      const result = await signInWithPhoneNumber(auth, normalized, verifier.current)
      if (alive.current) {
        setPhone(normalized)
        setConfirmation(result)
        setOtp('')
        setCooldown(60)
      }
    } catch (error) {
      if (alive.current) setError(phoneError(error))
      verifier.current?.clear()
      verifier.current = null
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  async function verify() {
    setBusy(true)
    setError('')
    try {
      if (!/^\d{6}$/.test(otp)) throw new Error('Enter the six-digit verification code.')
      const result = await confirmation!.confirm(otp)
      try {
        await onToken(await result.user.getIdToken(), normalizePhone(phone))
      } finally {
        const { signOut } = await import('firebase/auth')
        if (authRef.current) await signOut(authRef.current)
        if (alive.current) {
          setConfirmation(null)
          setOtp('')
        }
      }
    } catch (error) {
      if (alive.current) setError(phoneError(error))
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <label className="block text-sm font-semibold">
        Mobile number
        <input
          className="mt-2 w-full rounded-xl border border-zinc-200 bg-white px-4 py-3"
          value={phone}
          disabled={busy || Boolean(confirmation)}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="+91 98765 43210"
          autoComplete="tel"
          inputMode="tel"
        />
      </label>
      {confirmation && (
        <label className="block text-sm font-semibold">
          Verification code
          <input
            className="mt-2 w-full rounded-xl border border-zinc-200 bg-white px-4 py-3"
            value={otp}
            disabled={busy}
            onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
            placeholder="Six-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
          />
        </label>
      )}
      <div ref={captcha} />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void (confirmation ? verify() : send())}
        className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
      >
        {busy ? 'Please wait…' : confirmation ? label : 'Send verification code'}
      </button>
      {confirmation && (
        <div className="flex flex-wrap gap-4 text-xs">
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || cooldown > 0}
            className="font-bold text-emerald-700 disabled:text-zinc-400"
          >
            {cooldown ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirmation(null)
              setOtp('')
              setError('')
              verifier.current?.clear()
            }}
            className="text-zinc-500"
          >
            Use another number
          </button>
        </div>
      )}
      <p className="text-xs leading-5 text-zinc-500">
        Firebase sends the verification SMS and processes your phone number for authentication and
        abuse prevention.
      </p>
    </div>
  )
}
