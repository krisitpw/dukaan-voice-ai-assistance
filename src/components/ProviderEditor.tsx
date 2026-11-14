'use client'
import { useEffect, useState } from 'react'
import type { ProviderIntegration as PlatformIntegration } from '@/lib/provider-catalog'
import {
  providerCatalog,
  providerNames,
  capabilityLabels,
  modelIssue,
  isAIProvider,
  type AIProvider,
  type Capability,
} from '@/lib/provider-catalog'

const input =
  'mt-2 w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-3 text-sm font-normal text-zinc-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100'
type FieldStatus = { name: string; configured: boolean; source: string }
export function initialProviderSelection(
  integration?: PlatformIntegration | null,
  defaultProvider: AIProvider = 'deepgram',
) {
  const provider: AIProvider =
    integration && isAIProvider(integration.provider) ? integration.provider : defaultProvider
  const allowed = providerCatalog[provider].capabilities
  const capability = allowed.includes(integration?.capability as Capability)
    ? (integration!.capability as Capability)
    : allowed[0]
  const previousModel = integration?.model || ''
  const model = modelIssue(provider, capability, previousModel)
    ? providerCatalog[provider].defaults[capability] || ''
    : previousModel || providerCatalog[provider].defaults[capability] || ''
  return { provider, capability, model }
}
export default function ProviderEditor({
  integration,
  defaultProvider,
  onSaved,
}: {
  integration?: PlatformIntegration | null
  defaultProvider?: AIProvider
  onSaved: () => Promise<void>
}) {
  const initial = initialProviderSelection(integration, defaultProvider)
  const [provider, setProvider] = useState(initial.provider)
  const [capability, setCapability] = useState(initial.capability)
  const [model, setModel] = useState(initial.model)
  const [enabled, setEnabled] = useState(integration?.enabled ?? true)
  const [isDefault, setDefault] = useState(integration?.isDefault ?? false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fields, setFields] = useState<FieldStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [reload, setReload] = useState(0)
  const [show, setShow] = useState(false)
  const definition = providerCatalog[provider]
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFields([])
    setStatusError('')
    fetch(`/app-api/platform/provider-credentials?provider=${provider}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok)
          throw new Error(result.error?.message || 'Unable to check saved credentials.')
        return result
      })
      .then((result) => setFields(result.fields))
      .catch((error) => {
        if (!controller.signal.aborted) setStatusError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [provider, reload])
  function changeProvider(next: AIProvider) {
    const capability = providerCatalog[next].capabilities[0]
    setProvider(next)
    setCapability(capability)
    setModel(providerCatalog[next].defaults[capability] || '')
    setValues({})
    setShow(false)
    setError('')
  }
  const issue = modelIssue(provider, capability, model)
  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault()
        setError('')
        if (issue) {
          setError(issue)
          return
        }
        setBusy(true)
        try {
          const credentials = Object.fromEntries(
            Object.entries(values).filter(([, value]) => value.trim()),
          )
          const response = await fetch('/app-api/platform/integrations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(integration ? { id: integration.id } : {}),
              provider,
              capability,
              model: model.trim(),
              enabled,
              isDefault: enabled && isDefault,
              credentials,
            }),
          })
          const result = await response.json()
          if (!response.ok)
            throw new Error(result.error?.message || 'Could not save this provider.')
          setValues({})
          await onSaved()
        } catch (error) {
          setError(
            error instanceof Error ? error.message : 'Unable to save provider. Please retry.',
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-sm leading-6 text-zinc-500">
        Choose the service and add its credentials here. Saving a key does not run a connection
        test.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-bold text-zinc-600">
          Provider
          <select
            aria-label="Provider"
            className={input}
            value={provider}
            disabled={busy}
            onChange={(event) => changeProvider(event.target.value as AIProvider)}
          >
            {providerNames.map((name) => (
              <option key={name} value={name}>
                {providerCatalog[name].label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold text-zinc-600">
          Service
          <select
            aria-label="Service"
            className={input}
            value={capability}
            disabled={busy}
            onChange={(event) => {
              const capability = event.target.value as Capability
              setCapability(capability)
              setModel(definition.defaults[capability] || '')
              setError('')
            }}
          >
            {definition.capabilities.map((value) => (
              <option key={value} value={value}>
                {capabilityLabels[value]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {definition.defaults[capability] !== undefined && (
        <label className="block text-xs font-bold text-zinc-600">
          Model
          <input
            className={input}
            aria-label="Model"
            value={model}
            maxLength={120}
            required
            disabled={busy}
            onChange={(event) => setModel(event.target.value)}
            placeholder={definition.defaults[capability]}
            aria-invalid={Boolean(issue)}
          />
          <span className="mt-2 block text-xs font-normal text-zinc-500">
            Use a model supported by your {definition.label} account.
          </span>
        </label>
      )}
      {integration &&
        modelIssue(integration.provider, integration.capability, integration.model || '') && (
          <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800">
            The previous model did not match this provider. Review the suggested model before
            saving.
          </p>
        )}
      {provider === 'agora' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
          <b className="block">Repair Agora authentication</b>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Open the same project in Agora Console → Project Management. Copy its App ID and
              active Primary or Secondary App Certificate into the fields below. A temporary RTC
              token is not an App Certificate.
            </li>
            <li>
              Replace both saved project values when switching projects. Saved values take
              precedence over server environment values; leaving a field blank keeps its previous
              value.
            </li>
            <li>
              Alternatively, enter both REST customer fields from Console → RESTful API. These are
              account credentials, separate from the project App ID and certificate.
            </li>
            <li>
              Save provider, then run Test Agora account. Saving alone does not verify account
              access or RTC audio.
            </li>
          </ol>
          <a
            href="https://console.agora.io/"
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-block font-bold underline"
          >
            Open Agora Console
          </a>
        </div>
      )}
      <fieldset
        className="min-w-0 space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4"
        disabled={busy || loading || Boolean(statusError)}
      >
        <legend className="px-2 text-sm font-bold text-zinc-800">
          {definition.label} credentials
        </legend>
        <p className="text-xs leading-5 text-zinc-500">
          Saved keys are encrypted on the server and never shown again. Leave a field blank to keep
          its current value. Credentials are shared by this provider’s services.
        </p>
        {loading && (
          <p role="status" className="text-xs text-zinc-500">
            Checking credential status…
          </p>
        )}
        {definition.fields.map((field) => {
          const status = fields.find((value) => value.name === field.name)
          return (
            <label
              key={`${provider}-${field.name}`}
              className="block text-xs font-bold text-zinc-600"
            >
              {field.label}
              <input
                name={field.name}
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                maxLength={4096}
                className={input}
                value={values[field.name] || ''}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [field.name]: event.target.value }))
                }
                placeholder={
                  status?.configured
                    ? 'Leave blank to keep existing credential'
                    : `Enter ${field.label.toLowerCase()}`
                }
              />
              <span
                className={`mt-2 block text-xs font-normal ${status?.configured ? 'text-emerald-700' : 'text-zinc-500'}`}
              >
                {status?.configured
                  ? status.source === 'saved'
                    ? 'Saved securely · enter a new value to replace it'
                    : 'Configured in the server environment · optional replacement'
                  : 'No credential configured'}
              </span>
            </label>
          )
        })}
        <label className="flex items-center gap-2 text-xs text-zinc-600">
          <input
            type="checkbox"
            checked={show}
            onChange={(event) => setShow(event.target.checked)}
            className="accent-emerald-700"
          />
          Show values I enter
        </label>
      </fieldset>
      {statusError && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {statusError}
          <button
            type="button"
            onClick={() => setReload((value) => value + 1)}
            className="ml-2 font-bold underline"
          >
            Retry
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-5">
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={(event) => {
              setEnabled(event.target.checked)
              if (!event.target.checked) setDefault(false)
            }}
            className="accent-emerald-700"
          />
          Enable provider
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600">
          <input
            type="checkbox"
            checked={isDefault && enabled}
            disabled={busy || !enabled}
            onChange={(event) => setDefault(event.target.checked)}
            className="accent-emerald-700"
          />
          Use as default for this service
        </label>
      </div>
      {(error || issue) && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs leading-5 text-red-700">
          {error || issue}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || loading || Boolean(statusError) || Boolean(issue)}
        className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
      >
        {busy ? 'Saving securely…' : 'Save provider'}
      </button>
    </form>
  )
}
