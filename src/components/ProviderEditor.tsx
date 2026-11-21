'use client'
import { useEffect, useRef, useState } from 'react'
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
import { matchingMurfVoice, defaultMurfSettings, murfWebSocketEndpoints } from '@/lib/murf-contract'

const input =
  'mt-2 w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-3 text-sm font-normal text-zinc-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100'
type FieldStatus = { name: string; configured: boolean; source: string }
type MurfVoiceOption = { voiceId: string; displayName: string; locales: string[] }
export function initialProviderSelection(
  integration?: PlatformIntegration | null,
  defaultProvider: AIProvider = 'murf',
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
  const [enabled, setEnabled] = useState(
    integration?.enabled ?? !['murf', 'deepgram'].includes(initial.provider),
  )
  const [isDefault, setDefault] = useState(integration?.isDefault ?? false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fields, setFields] = useState<FieldStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [reload, setReload] = useState(0)
  const [show, setShow] = useState(false)
  const [murf, setMurf] = useState({
    voiceId: integration?.voiceId || defaultMurfSettings.voiceId,
    locale: integration?.locale || defaultMurfSettings.locale,
    baseUrl: integration?.baseUrl || defaultMurfSettings.baseUrl,
    rate: integration?.rate ?? defaultMurfSettings.rate,
    pitch: integration?.pitch ?? defaultMurfSettings.pitch,
    sampleRate: integration?.sampleRate ?? defaultMurfSettings.sampleRate,
  })
  const [murfVoices, setMurfVoices] = useState<MurfVoiceOption[]>([])
  const [voiceLoading, setVoiceLoading] = useState(false)
  const [previewing, setPreviewing] = useState<number | null>(null)
  const previewAudio = useRef<HTMLAudioElement | null>(null)
  const previewUrl = useRef('')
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
    setEnabled(!['murf', 'deepgram'].includes(next))
    setMurf({
      voiceId: defaultMurfSettings.voiceId,
      locale: defaultMurfSettings.locale,
      baseUrl: defaultMurfSettings.baseUrl,
      rate: defaultMurfSettings.rate,
      pitch: defaultMurfSettings.pitch,
      sampleRate: defaultMurfSettings.sampleRate,
    })
    setMurfVoices([])
    setValues({})
    setShow(false)
    setError('')
  }
  async function loadHindiVoices() {
    setVoiceLoading(true)
    setError('')
    try {
      const response = await fetch('/app-api/platform/murf/voices', { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error?.message || 'Could not load Murf voices.')
      setMurfVoices(result.voices)
      const current = matchingMurfVoice(result.voices as MurfVoiceOption[], murf.voiceId)
      if (current && !current.locales.includes(murf.locale))
        setError(
          'The saved locale is not supported by this voice. Choose a supported locale before saving.',
        )
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not load Murf voices.')
    } finally {
      setVoiceLoading(false)
    }
  }
  async function previewHindiVoice(sample: number) {
    if (!integration) return
    setPreviewing(sample)
    setError('')
    try {
      const response = await fetch('/app-api/platform/murf/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: integration.id, sample }),
      })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error?.message || 'Murf voice preview failed.')
      }
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = URL.createObjectURL(await response.blob())
      previewAudio.current?.pause()
      previewAudio.current = new Audio(previewUrl.current)
      previewAudio.current.onended = () => {
        if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
        previewUrl.current = ''
      }
      await previewAudio.current.play()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Murf voice preview failed.')
    } finally {
      setPreviewing(null)
    }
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
              ...(provider === 'murf' && capability === 'tts'
                ? {
                    voiceId: murf.voiceId,
                    locale: murf.locale,
                    baseUrl: murf.baseUrl,
                    rate: Number(murf.rate),
                    pitch: Number(murf.pitch),
                    sampleRate: Number(murf.sampleRate),
                  }
                : {}),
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
      {provider === 'murf' && capability === 'tts' ? (
        <label className="block text-xs font-bold text-zinc-600">
          Murf Falcon model
          <select
            className={input}
            aria-label="Model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            <option value="FALCON">FALCON (Falcon 2.1 streaming)</option>
          </select>
        </label>
      ) : (
        definition.defaults[capability] !== undefined && (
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
        )
      )}
      {provider === 'murf' && capability === 'tts' && (
        <fieldset
          className="grid gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 sm:grid-cols-2"
          disabled={busy}
        >
          <legend className="px-2 text-sm font-bold text-zinc-800">Murf Hindi voice</legend>
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-5 text-zinc-600">
              Agora streams speech from Murf Falcon 2.1. Namrita is the initial voice; load the
              current catalogue to confirm Hindi locale support.
            </p>
            <button
              type="button"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold"
              disabled={voiceLoading}
              onClick={() => void loadHindiVoices()}
            >
              {voiceLoading ? 'Loading Hindi voices…' : 'Load supported Hindi voices'}
            </button>
          </div>
          <label className="block text-xs font-bold text-zinc-600">
            Voice ID
            <select
              className={input}
              value={murf.voiceId}
              onChange={(event) => setMurf({ ...murf, voiceId: event.target.value })}
            >
              {murfVoices.length > 0 &&
                !murfVoices.some((voice) => voice.voiceId === murf.voiceId) && (
                  <option value={murf.voiceId}>{murf.voiceId} · saved voice</option>
                )}
              {murfVoices.length ? (
                murfVoices.map((voice) => (
                  <option key={voice.voiceId} value={voice.voiceId}>
                    {voice.displayName} · {voice.voiceId}
                  </option>
                ))
              ) : (
                <option value={murf.voiceId}>{murf.voiceId} · load catalogue to verify</option>
              )}
            </select>
          </label>
          <label className="block text-xs font-bold text-zinc-600">
            Locale
            <select
              className={input}
              value={murf.locale}
              onChange={(event) => setMurf({ ...murf, locale: event.target.value })}
            >
              {(matchingMurfVoice(murfVoices, murf.voiceId)?.locales.length
                ? matchingMurfVoice(murfVoices, murf.voiceId)!.locales
                : ['hi-IN']
              ).map((locale) => (
                <option key={locale}>{locale}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-bold text-zinc-600">
            Murf WebSocket endpoint
            <select
              className={input}
              value={murf.baseUrl}
              onChange={(event) => setMurf({ ...murf, baseUrl: event.target.value })}
            >
              {murfWebSocketEndpoints.map((endpoint) => (
                <option key={endpoint} value={endpoint}>
                  {endpoint}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ['Speech rate', 'rate'],
              ['Pitch', 'pitch'],
            ] as const
          ).map(([label, key]) => (
            <label className="block text-xs font-bold text-zinc-600" key={key}>
              {label} ({murf[key]})
              <input
                className={input}
                type="range"
                min="-50"
                max="50"
                step="1"
                value={murf[key]}
                onChange={(event) => setMurf({ ...murf, [key]: Number(event.target.value) })}
              />
            </label>
          ))}
          <label className="block text-xs font-bold text-zinc-600">
            Sample rate
            <select
              className={input}
              value={murf.sampleRate}
              onChange={(event) => setMurf({ ...murf, sampleRate: Number(event.target.value) })}
            >
              {[8000, 16000, 24000, 44100, 48000].map((rate) => (
                <option key={rate} value={rate}>
                  {rate} Hz
                </option>
              ))}
            </select>
          </label>
          {integration?.provider === 'murf' && integration.capability === 'tts' && (
            <div className="sm:col-span-2 space-y-3 rounded-xl bg-white p-3">
              <p className="text-xs text-zinc-600">
                Status: <b>{integration.lastStatus || 'untested'}</b> · Last tested:{' '}
                {integration.lastTestedAt
                  ? new Date(integration.lastTestedAt).toLocaleString('en-IN')
                  : 'Not yet'}
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  'नमस्ते! मैं दुकान दोस्त एआई हूँ, आपका स्मार्ट दुकान सहायक। बताइए, आज किस ग्राहक का बिल बनाना है?',
                  'रमेश के लिए बिल बना रहा हूँ। दो किलो चीनी पचास रुपये प्रति किलो के हिसाब से कुल सौ रुपये हुए। क्या मैं बिल सेव कर दूँ?',
                  'हो गया! रमेश का बिल सफलतापूर्वक बन गया है। कुल राशि एक सौ रुपये है।',
                ].map((_, sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold"
                    disabled={busy || previewing !== null}
                    onClick={() => void previewHindiVoice(sample)}
                  >
                    {previewing === sample ? 'Generating…' : `Preview Hindi voice ${sample + 1}`}
                  </button>
                ))}
              </div>
            </div>
          )}
        </fieldset>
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
