'use client'
import { useEffect, useState } from 'react'
import type { ProviderIntegration } from '@/lib/provider-catalog'
import { integrationCredentialFields } from '@/lib/integration-catalog'
const input =
  'mt-2 w-full min-w-0 rounded-xl border border-zinc-200 bg-white p-3 text-sm font-normal outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100'
export default function ServiceIntegrationEditor({
  provider,
  integration,
  onSaved,
}: {
  provider: 'whatsapp' | 'firebase'
  integration?: ProviderIntegration | null
  onSaved: () => Promise<void>
}) {
  const [values, setValues] = useState<Record<string, string>>({}),
    [fields, setFields] = useState<Array<{ name: string; configured: boolean }>>([]),
    [enabled, setEnabled] = useState(integration?.enabled ?? false),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [reload, setReload] = useState(0),
    [callback, setCallback] = useState(''),
    [copied, setCopied] = useState(false)
  useEffect(() => {
    setCallback(`${window.location.origin}/app-api/whatsapp/webhook`)
    const abort = new AbortController()
    setLoading(true)
    setError('')
    fetch(`/app-api/platform/provider-credentials?provider=${provider}`, {
      cache: 'no-store',
      signal: abort.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message)
        setFields(data.fields)
      })
      .catch((error) => {
        if (!abort.signal.aborted) setError(error.message)
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [provider, reload])
  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const response = await fetch('/app-api/platform/integrations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(integration ? { id: integration.id } : {}),
              provider,
              capability: provider === 'firebase' ? 'auth' : 'whatsapp',
              model: '',
              enabled,
              isDefault: enabled,
              credentials: Object.fromEntries(
                Object.entries(values).filter(([, value]) => value.trim()),
              ),
            }),
          })
          const result = await response.json()
          if (!response.ok) throw new Error(result.error?.message || 'Unable to save integration.')
          setValues({})
          await onSaved()
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Unable to save.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-sm leading-6 text-zinc-500">
        {provider === 'whatsapp'
          ? 'Connect your platform WhatsApp Business number. Messaging credentials and webhook credentials have separate purposes.'
          : 'Enable phone OTP sign-in with a Firebase project. Both JSON files must belong to that same project.'}
      </p>
      {loading && (
        <p role="status" className="text-xs text-zinc-500">
          Checking saved configuration…
        </p>
      )}
      {integrationCredentialFields(provider).map((field) => (
        <label key={field.name} className="block text-xs font-bold text-zinc-700">
          {field.label}
          <span className="ml-1 font-normal text-zinc-400">
            {field.required ? 'Required' : 'Optional for messaging'}
          </span>
          {field.kind === 'json' ? (
            <textarea
              className={`${input} font-mono text-xs`}
              rows={5}
              spellCheck={false}
              autoComplete="off"
              maxLength={65536}
              value={values[field.name] || ''}
              disabled={busy || loading}
              placeholder={
                fields.find((value) => value.name === field.name)?.configured
                  ? 'Configured · leave blank to keep the saved JSON'
                  : 'Paste JSON here'
              }
              onChange={(event) =>
                setValues((current) => ({ ...current, [field.name]: event.target.value }))
              }
            />
          ) : (
            <input
              className={input}
              type={field.kind === 'secret' ? 'password' : 'text'}
              autoComplete="new-password"
              spellCheck={false}
              maxLength={4096}
              value={values[field.name] || ''}
              disabled={busy || loading}
              placeholder={
                fields.find((value) => value.name === field.name)?.configured
                  ? 'Configured · leave blank to keep existing value'
                  : field.label
              }
              onChange={(event) =>
                setValues((current) => ({ ...current, [field.name]: event.target.value }))
              }
            />
          )}
          <span className="mt-2 block text-xs font-normal leading-5 text-zinc-500">
            {field.help}{' '}
            {fields.find((value) => value.name === field.name)?.configured
              ? 'Saved value is available.'
              : ''}
          </span>
        </label>
      ))}
      {provider === 'whatsapp' ? (
        <section className="space-y-2 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-xs leading-5 text-emerald-900">
          <b>Webhook callback URL</b>
          <p className="break-all font-mono">{callback}</p>
          <button
            type="button"
            className="font-bold underline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(callback)
                setCopied(true)
              } catch {
                setError('Copy the callback URL shown above.')
              }
            }}
          >
            {copied ? 'Copied' : 'Copy URL'}
          </button>
          <p>
            Use a publicly reachable HTTPS URL in Meta. Localhost cannot receive delivery callbacks.
            Both the verify token and Meta app secret are required for webhooks.
          </p>
          <p>
            Free-form messages require customer consent and an open customer-service window. Outside
            that window, use an approved Meta template.
          </p>
        </section>
      ) : (
        <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
          <b>Complete Firebase Console setup</b>
          <p>
            Enable Authentication → Sign-in method → Phone, configure the SMS region policy and
            authorize your hosted app domain. Real phone authentication needs an authorized hosted
            domain; localhost is not supported as a hosted phone-auth domain.
          </p>
          <p>
            Use Firebase’s configured test phone numbers for development. An Admin connection test
            does not prove SMS delivery.
          </p>
          <a
            href="https://firebase.google.com/docs/auth/web/phone-auth"
            target="_blank"
            rel="noreferrer"
            className="font-bold underline"
          >
            Firebase phone authentication guide
          </a>
        </section>
      )}
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="accent-emerald-700"
          checked={enabled}
          disabled={busy || loading}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {provider === 'firebase' ? 'Enable phone OTP sign-in' : 'Enable WhatsApp messaging'}
      </label>
      <p className="text-xs leading-5 text-zinc-500">
        Leave blank fields unchanged. Saved values are encrypted and write-only. No model selection
        is needed.
      </p>
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {error}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setReload((value) => value + 1)}
          >
            Retry status check
          </button>
        </div>
      )}
      <button
        type="submit"
        disabled={busy || loading}
        className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
      >
        {busy ? 'Saving securely…' : 'Save integration'}
      </button>
    </form>
  )
}
