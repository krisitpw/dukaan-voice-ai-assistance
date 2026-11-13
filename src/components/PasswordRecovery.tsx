'use client'
import { useEffect, useState } from 'react'
export default function PasswordRecovery() {
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState('')
  const [value, setValue] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { const token = new URLSearchParams(window.location.search).get('resetToken'); if (token) { setToken(token); setOpen(true) } }, [])
  return <div className="mt-4 border-t border-zinc-100 pt-4">
    <button type="button" className="text-sm font-bold text-emerald-700" onClick={() => setOpen(!open)}>{token ? 'Set a new password' : 'Forgot your password?'}</button>
    {open && <form className="mt-4 space-y-3" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true)
      try {
        const response = await fetch('/app-api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(token ? { action: 'reset', token, password: value } : { action: 'request', email: value }) })
        const data = await response.json()
        setMessage(response.ok ? data.message : data.error?.message)
        if (response.ok && token) { window.history.replaceState({}, '', '/'); setToken(''); setValue('') }
      } catch { setMessage('Could not reach the server.') }
      finally { setBusy(false) }
    }}>
      <input aria-label={token ? 'New password' : 'Account email'} className="w-full rounded-xl border border-zinc-200 px-4 py-3" type={token ? 'password' : 'email'} placeholder={token ? 'New password (12+ characters)' : 'Account email address'} minLength={token ? 12 : undefined} value={value} onChange={(event) => setValue(event.target.value)} required />
      <button disabled={busy} className="rounded-xl bg-zinc-900 px-4 py-3 text-sm font-bold text-white">{busy ? 'Please wait…' : token ? 'Reset password' : 'Send reset link'}</button>
      {message && <p role="status" className="text-sm text-zinc-600">{message}</p>}
    </form>}
  </div>
}
