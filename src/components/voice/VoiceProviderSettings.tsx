'use client'
import { useEffect, useRef, useState } from 'react'
import { Field, input, button, secondaryButton, shopAPI, ErrorBox } from '../shop/client'
import {
  defaultAgoraEngine,
  defaultSarvamEngine,
  comparisonSentences,
  type VoiceEngine,
} from '@/lib/voice/engines'
import { v3Voices, v4Voices } from '@/lib/voice/catalog'
export default function VoiceProviderSettings({
  onConfigureAgora,
  onConfigureSarvam,
  onConfigureMurf,
}: {
  onConfigureAgora?: () => void
  onConfigureSarvam?: () => void
  onConfigureMurf?: () => void
}) {
  const [tab, setTab] = useState('sarvam'),
    [sarvam, setSarvam] = useState(defaultSarvamEngine),
    [agora, setAgora] = useState(defaultAgoraEngine),
    [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [logs, setLogs] = useState<any>(null),
    [page, setPage] = useState(1),
    [sample, setSample] = useState('')
  const sampleURL = useRef('')
  useEffect(() => {
    shopAPI('/app-api/voice/engines')
      .then((result) => {
        setSarvam(result.engines.sarvam.settings)
        setAgora(result.engines.agora.settings)
        setLoaded(true)
      })
      .catch((e) => setError(e.message))
    return () => {
      if (sampleURL.current) URL.revokeObjectURL(sampleURL.current)
    }
  }, [])
  async function run(action: () => Promise<string>) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      setMessage(await action())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function loadLogs(next = page) {
    const result = await shopAPI(`/app-api/voice/engines/logs?page=${next}`)
    setLogs(result)
    setPage(next)
    return 'Conversation metadata refreshed.'
  }
  const engine: VoiceEngine = tab === 'agora' ? 'agora' : 'sarvam'
  const settings = engine === 'sarvam' ? sarvam : agora
  function common(name: string, value: unknown) {
    if (engine === 'sarvam') setSarvam((old) => ({ ...old, [name]: value }))
    else setAgora((old) => ({ ...old, [name]: value }))
  }
  const select = (
    label: string,
    value: string,
    options: readonly string[],
    change: (value: string) => void,
  ) => (
    <Field label={label}>
      <select className={input} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </Field>
  )
  return (
    <section className="mb-6 space-y-5 rounded-2xl border border-zinc-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-extrabold">AI Voice Engines</h2>
        <p className="mt-1 text-xs leading-6 text-zinc-500">
          Independent credentials, settings and sessions. Both engines use the same reviewed shop
          actions.
        </p>
      </div>
      <nav aria-label="Voice engine administration" className="flex flex-wrap gap-2">
        {[
          ['sarvam', 'Sarvam AI'],
          ['agora', 'Agora'],
          ['comparison', 'Engine comparison'],
          ['testing', 'Voice testing'],
          ['logs', 'Conversation logs'],
          ['performance', 'Usage and performance'],
        ].map(([value, label]) => (
          <button
            key={value}
            disabled={busy}
            className={`${tab === value ? button : secondaryButton} text-xs`}
            onClick={() => {
              setTab(value)
              setError('')
              setMessage('')
              if (value === 'logs' || value === 'performance') void run(() => loadLogs(1))
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <ErrorBox error={error} />
      {message && (
        <p role="status" className="rounded-xl bg-green-50 p-3 text-xs text-green-800">
          {message}
        </p>
      )}
      {['sarvam', 'agora'].includes(tab) && (
        <>
          <div className="rounded-xl bg-zinc-50 p-4 text-xs leading-6">
            <b>{engine === 'sarvam' ? 'Sarvam-only pipeline' : 'Agora ARES + Murf pipeline'}</b>
            <p>
              {engine === 'sarvam'
                ? 'Microphone → Saaras → Sarvam LLM → Bulbul → speaker. No Agora transport or keys.'
                : 'Microphone → Agora RTC agent → Agora ARES Hindi recognition → Agora-managed OpenAI LLM → Murf Falcon 2.1 Hindi speech → speaker. TTS runs inside the same Agora session with interruption support.'}
            </p>
            <button
              className={`${secondaryButton} mt-3`}
              onClick={engine === 'sarvam' ? onConfigureSarvam : onConfigureAgora}
            >
              {engine === 'sarvam' ? 'Manage Sarvam API key' : 'Manage Agora credentials'}
            </button>
          </div>
          <fieldset disabled={busy || !loaded} className="grid gap-4 sm:grid-cols-2">
            {engine === 'sarvam' ? (
              <>
                {select('Sarvam ASR model', sarvam.asrModel, ['saaras:v4', 'saaras:v3'], (value) =>
                  setSarvam({ ...sarvam, asrModel: value as typeof sarvam.asrModel }),
                )}
                {select(
                  'Sarvam LLM model',
                  sarvam.llmModel,
                  ['sarvam-105b-conversations', 'sarvam-105b'],
                  (value) => setSarvam({ ...sarvam, llmModel: value as typeof sarvam.llmModel }),
                )}
                {select(
                  'Sarvam TTS model',
                  sarvam.ttsModel,
                  ['bulbul:v3', 'bulbul:v4-flash'],
                  (value) =>
                    setSarvam({
                      ...sarvam,
                      ttsModel: value as typeof sarvam.ttsModel,
                      voice: value === 'bulbul:v3' ? 'shubh' : 'shubh_enhi_companion',
                    }),
                )}
                {select(
                  'Sarvam Hindi voice',
                  sarvam.voice,
                  sarvam.ttsModel === 'bulbul:v3' ? v3Voices : v4Voices,
                  (value) => setSarvam({ ...sarvam, voice: value }),
                )}
                {select(
                  'Recognition language',
                  sarvam.language,
                  ['hi-IN', 'en-IN', 'unknown'],
                  (value) => setSarvam({ ...sarvam, language: value as typeof sarvam.language }),
                )}
                {select('Audio sample rate', sarvam.sampleRate, ['16000', '24000'], (value) =>
                  setSarvam({ ...sarvam, sampleRate: value as typeof sarvam.sampleRate }),
                )}
                <Field label="Speaking pace">
                  <input
                    className={input}
                    type="number"
                    min="0.5"
                    max="2"
                    step="0.1"
                    value={sarvam.pace}
                    onChange={(e) => setSarvam({ ...sarvam, pace: Number(e.target.value) })}
                  />
                </Field>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={sarvam.streaming}
                    onChange={(e) => setSarvam({ ...sarvam, streaming: e.target.checked })}
                  />
                  Stream Sarvam MP3 responses
                </label>
              </>
            ) : (
              <>
                <p className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs leading-6 text-emerald-900">
                  <b>Agora ARES · built-in Hindi recognition</b><br />No Deepgram provider, account or API key is used. Agora manages this speech-recognition stage.
                </p>
                {select(
                  'Agora-managed LLM · OpenAI',
                  agora.llmModel,
                  ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-5-mini', 'gpt-5-nano'],
                  (value) => setAgora({ ...agora, llmModel: value as typeof agora.llmModel }),
                )}
                <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs leading-6 text-emerald-900">
                  <b className="block">Murf Falcon 2.1 · Hindi speech</b>
                  Voice, Hindi locale, rate, pitch, endpoint and encrypted API key are configured in AI Providers.
                  <button type="button" className={`${secondaryButton} mt-2`} onClick={onConfigureMurf}>
                    Configure Murf TTS
                  </button>
                </div>
                {select('Agora ASR language', agora.language, ['hi', 'en', 'multi'], (value) =>
                  setAgora({ ...agora, language: value as typeof agora.language }),
                )}
                <p className="text-xs leading-6 text-zinc-500">
                  RTC audio uses echo cancellation, noise suppression and automatic gain control.
                  App Certificate and optional paired Customer ID/Secret stay in the existing
                  encrypted credential form.
                </p>
              </>
            )}
            {(['silenceMs', 'maxSessionSeconds', 'idleSeconds'] as const).map((name) => (
              <Field
                key={name}
                label={
                  name === 'silenceMs'
                    ? 'Speech pause threshold (ms)'
                    : name === 'maxSessionSeconds'
                      ? 'Maximum session (seconds)'
                      : 'Idle timeout (seconds)'
                }
              >
                <input
                  className={input}
                  type="number"
                  value={settings[name]}
                  onChange={(e) => common(name, Number(e.target.value))}
                />
              </Field>
            ))}
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={settings.interruption}
                onChange={(e) => common('interruption', e.target.checked)}
              />
              Allow speech interruption
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              disabled={busy || !loaded}
              onClick={() =>
                void run(async () => {
                  const result = await shopAPI('/app-api/voice/engines', { engine, settings })
                  return result.message
                })
              }
            >
              Save {engine === 'sarvam' ? 'Sarvam' : 'Agora'} settings
            </button>
            {engine === 'agora' ? (
              <>
                <button
                  className={secondaryButton}
                  disabled={busy || !loaded}
                  onClick={() =>
                    void run(async () => {
                      const result = await shopAPI('/app-api/voice/engines', {
                        engine: 'agora',
                        settings: agora,
                        provision: true,
                      })
                      return result.message
                    })
                  }
                >
                  Provision Agora agent
                </button>
                <button
                  className={secondaryButton}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = await shopAPI('/app-api/voice/test/agora', {})
                      return result.message
                    })
                  }
                >
                  Test Agora account
                </button>
              </>
            ) : (
              <button
                className={secondaryButton}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const response = await fetch('/app-api/voice/test/sarvam', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        text: comparisonSentences[0],
                        model: sarvam.ttsModel,
                        voice: sarvam.voice,
                        language: 'hi-IN',
                        sampleRate: sarvam.sampleRate,
                        pace: sarvam.pace,
                      }),
                    })
                    if (!response.ok) {
                      const result = await response.json()
                      throw new Error(result.error?.message || 'Sarvam test failed.')
                    }
                    if (sampleURL.current) URL.revokeObjectURL(sampleURL.current)
                    sampleURL.current = URL.createObjectURL(await response.blob())
                    setSample(sampleURL.current)
                    return 'Actual Sarvam audio received. Listen below to assess pronunciation.'
                  })
                }
              >
                Test Sarvam Hindi TTS
              </button>
            )}
          </div>
          {sample && engine === 'sarvam' && <audio controls className="w-full" src={sample} />}
          <p className="text-[10px] leading-5 text-zinc-500">
            Saving settings does not verify audio. Credentials are encrypted and write-only. API
            tests may consume provider credits.
          </p>
        </>
      )}
      {['comparison', 'testing'].includes(tab) && (
        <div className="rounded-2xl border bg-green-50/40 p-5">
          <h3 className="font-bold">
            {tab === 'comparison'
              ? 'Listen to both independent engines'
              : 'Real microphone and speaker test'}
          </h3>
          <p className="my-3 text-xs leading-6 text-zinc-500">
            Sign into the shop app, choose Sarvam AI or Agora, and use the identical Hindi sample
            panels. No simulated audio or connection results are displayed. Test mode cannot save
            business records.
          </p>
          <a href="/voice-test" target="_blank" rel="noreferrer" className={button}>
            Open independent voice testing
          </a>
        </div>
      )}
      {logs && tab === 'logs' && (
        <>
          <p className="text-xs leading-6 text-zinc-500">{logs.notice}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {['Engine', 'Mode', 'Status', 'Started', 'Updated'].map((label) => (
                    <th className="p-2" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.sessions.map((row: any) => (
                  <tr key={row.id} className="border-t">
                    <td className="p-2">{row.engine || 'Legacy'}</td>
                    <td>{row.mode}</td>
                    <td>{row.status}</td>
                    <td>{new Date(row.createdAt).toLocaleString()}</td>
                    <td>{new Date(row.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              className={secondaryButton}
              disabled={busy || page === 1}
              onClick={() => void run(() => loadLogs(page - 1))}
            >
              Previous
            </button>
            <span>
              Page {page} · {logs.total} sessions
            </span>
            <button
              className={secondaryButton}
              disabled={busy || page * 25 >= logs.total}
              onClick={() => void run(() => loadLogs(page + 1))}
            >
              Next
            </button>
          </div>
        </>
      )}
      {logs && tab === 'performance' && (
        <>
          <p className="text-xs leading-6 text-zinc-500">
            Last 30 days. Units are service estimates, not provider invoices. Browser-observed
            first-audio and transcript timings are shown during each voice test.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {logs.usage.map((row: any, i: number) => (
              <div key={i} className="rounded-xl border p-4 text-xs">
                <b>
                  {row.provider} · {row.capability.toUpperCase()}
                </b>
                <p className="mt-2">
                  {row.requests} attempts · {row.success ? 'success' : 'failed'} ·{' '}
                  {Number(row.units).toFixed(1)} units
                  {row.averageLatencyMs != null && (
                    <span className="block">
                      Average service latency: {Math.round(Number(row.averageLatencyMs))} ms
                    </span>
                  )}
                  {row.errorCode && <span className="block text-red-700">{row.errorCode}</span>}
                </p>
              </div>
            ))}
          </div>
          {logs.usage.length === 0 && (
            <p className="text-xs text-zinc-500">No voice service usage recorded yet.</p>
          )}
        </>
      )}
    </section>
  )
}
