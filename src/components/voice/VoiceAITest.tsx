'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../shop/ShopIcon'
import { Field, input, button, secondaryButton, shopAPI, ErrorBox, Modal } from '../shop/client'
import { browserRecorder } from './browser-recorder'
import { connectRTC, type RTCHandle, type RTCSession, type LiveTranscript } from './rtc-client'
import { playSpeechStream } from './stream-playback'
import DraftReview from './DraftReview'
import { isExplicitConfirmation, v3Voices, v4Voices } from '@/lib/voice/catalog'
import {
  agoraVoices,
  comparisonSentences,
  defaultAgoraEngine,
  defaultSarvamEngine,
  type VoiceEngine,
  type SarvamEngineSettings,
  type AgoraEngineSettings,
} from '@/lib/voice/engines'
import type { Draft } from '@/lib/voice/repository'
type Session = Partial<RTCSession> & {
  sessionId: string
  engine: VoiceEngine
  mode: 'test' | 'shop'
  expiresAt: string
}
type Engines = {
  sarvam: { settings: SarvamEngineSettings; issues: string[]; ttsIssues: string[] }
  agora: { settings: AgoraEngineSettings; issues: string[] }
}
type Message = { role: 'user' | 'assistant'; text: string }
const ms = (value: number | null) => (value === null ? '—' : `${Math.round(value)} ms`)
export default function VoiceAITest() {
  const [engines, setEngines] = useState<Engines | null>(null),
    [engine, setEngine] = useState<VoiceEngine>('sarvam'),
    [sarvam, setSarvam] = useState(defaultSarvamEngine),
    [agora, setAgora] = useState(defaultAgoraEngine)
  const [session, setSession] = useState<Session | null>(null),
    [mode, setMode] = useState<'test' | 'shop'>('test'),
    [language, setLanguage] = useState<'hi' | 'hinglish' | 'en'>('hi')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [status, setStatus] = useState('Ready'),
    [muted, setMuted] = useState(false),
    [recording, setRecording] = useState(false),
    [microphone, setMicrophone] = useState('Not requested'),
    [agent, setAgent] = useState(false),
    [audioReceived, setAudioReceived] = useState(false)
  const [messages, setMessages] = useState<Message[]>([]),
    [transcripts, setTranscripts] = useState<LiveTranscript[]>([]),
    [draft, setDraft] = useState<Draft | null>(null),
    [review, setReview] = useState(false),
    [text, setText] = useState('')
  const [startup, setStartup] = useState<number | null>(null),
    [firstTranscript, setFirstTranscript] = useState<number | null>(null),
    [firstAudio, setFirstAudio] = useState<number | null>(null),
    [responseTime, setResponseTime] = useState<number | null>(null),
    [seconds, setSeconds] = useState(0),
    [reconnects, setReconnects] = useState(0),
    [interrupts, setInterrupts] = useState(0)
  const [sentence, setSentence] = useState<string>(comparisonSentences[0]),
    [samples, setSamples] = useState<
      Array<{ voice: string; url: string; latency: number; text: string }>
    >([])
  const active = useRef<Session | null>(null),
    rtc = useRef<RTCHandle | null>(null),
    rtcAbort = useRef<AbortController | null>(null),
    recorder = useRef<Awaited<ReturnType<typeof browserRecorder>> | null>(null),
    micPending = useRef(false),
    audioAbort = useRef<AbortController | null>(null),
    turnAbort = useRef<AbortController | null>(null),
    playback = useRef<(() => void) | null>(null),
    playing = useRef(false),
    mutedRef = useRef(false),
    alive = useRef(true),
    epoch = useRef(0),
    began = useRef(0),
    seen = useRef(new Set<string>()),
    draftRef = useRef<Draft | null>(null),
    confirming = useRef(false),
    urls = useRef<string[]>([])
  draftRef.current = draft
  useEffect(() => {
    alive.current = true
    void refresh(true)
    return () => {
      alive.current = false
      epoch.current++
      recorder.current?.cancel()
      audioAbort.current?.abort()
      turnAbort.current?.abort()
      playback.current?.()
      rtcAbort.current?.abort()
      void rtc.current?.leave()
      urls.current.forEach(URL.revokeObjectURL)
      if (active.current)
        void fetch('/app-api/voice/session/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: active.current.sessionId }),
          keepalive: true,
        })
    }
  }, [])
  useEffect(() => {
    if (!session) return
    const tick = setInterval(() => {
      setSeconds(Math.floor((performance.now() - began.current) / 1000))
      if (Date.now() > Date.parse(session.expiresAt)) void end()
    }, 1000)
    const poll = setInterval(() => {
      void shopAPI(`/app-api/voice/session/status?sessionId=${session.sessionId}`)
        .then((result) => {
          if (active.current?.sessionId !== session.sessionId) return
          setDraft(result.draft || null)
          if (result.remoteFailure) setNotice(result.remoteFailure)
          if (
            result.expired ||
            result.status === 'stopped' ||
            ['STOPPED', 'FAILED'].includes(result.remoteStatus)
          )
            void end()
        })
        .catch((e) => setError(e.message))
    }, 5000)
    const renew = setInterval(() => {
      void rtc.current
        ?.renew()
        .catch(() => setError('Token renewal failed. End this session and reconnect.'))
    }, 8 * 60000)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
      clearInterval(renew)
    }
  }, [session?.sessionId])
  async function refresh(initial = false) {
    setError('')
    try {
      const result = await shopAPI('/app-api/voice/session/status')
      if (!alive.current) return
      setEngines(result.engines)
      if (initial) {
        setSarvam(result.engines.sarvam.settings)
        setAgora(result.engines.agora.settings)
        setLanguage(result.language || 'hi')
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    }
  }
  function append(role: Message['role'], content: string) {
    if (alive.current) setMessages((old) => [...old.slice(-29), { role, text: content }])
  }
  function pauseSamples() {
    document.querySelectorAll<HTMLAudioElement>('audio[controls]').forEach((audio) => audio.pause())
  }
  function interrupt() {
    const wasPlaying = playing.current
    audioAbort.current?.abort()
    playback.current?.()
    playing.current = false
    rtc.current?.stopPlayback()
    if (wasPlaying) setInterrupts((n) => n + 1)
  }
  async function speak(content: string, id: string, lifetime: number) {
    audioAbort.current?.abort()
    playback.current?.()
    const controller = new AbortController()
    audioAbort.current = controller
    const response = await fetch('/app-api/voice/conversation/audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: id, text: content }),
      signal: controller.signal,
    })
    if (!response.ok) {
      const result = await response.json()
      throw new Error(result.error?.message || 'Sarvam speech failed.')
    }
    if (lifetime !== epoch.current || !alive.current) {
      await response.body?.cancel()
      return
    }
    playback.current = await playSpeechStream(
      response,
      controller.signal,
      () => {
        if (lifetime === epoch.current) {
          playing.current = true
          setFirstAudio((old) => old ?? performance.now() - began.current)
          setAudioReceived(true)
        }
      },
      () => {
        playing.current = false
      },
    )
  }
  async function send(command: string) {
    const value = active.current
    if (!value || value.engine !== 'sarvam' || !command.trim()) return
    interrupt()
    setError('')
    append('user', command)
    if (draftRef.current && isExplicitConfirmation(command)) {
      await confirm(command)
      return
    }
    turnAbort.current?.abort()
    const controller = new AbortController()
    turnAbort.current = controller
    const lifetime = epoch.current,
      at = performance.now()
    setStatus('Sarvam is understanding')
    try {
      const response = await fetch('/app-api/voice/conversation/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: value.sessionId,
          turnId: crypto.randomUUID(),
          text: command,
        }),
        signal: controller.signal,
      })
      const result = await response.json()
      if (!response.ok)
        throw new Error(result.error?.message || 'The turn failed; draft preserved.')
      if (lifetime !== epoch.current || !alive.current) return
      append('assistant', result.response)
      setDraft(result.draft || null)
      setResponseTime(performance.now() - at)
      setStatus('Sarvam · ready for your next turn')
      void listen()
      try {
        await speak(result.response, value.sessionId, lifetime)
      } catch (e) {
        if ((e as Error).name !== 'AbortError' && lifetime === epoch.current)
          setNotice(`Text response ready. ${(e as Error).message}`)
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError' && lifetime === epoch.current) {
        setError((e as Error).message)
        setStatus('Turn failed · draft preserved')
      }
    }
  }
  async function listen() {
    if (
      !active.current ||
      active.current.engine !== 'sarvam' ||
      mutedRef.current ||
      recorder.current ||
      micPending.current
    )
      return
    micPending.current = true
    const lifetime = epoch.current
    try {
      let loudFrames = 0
      const handle = await browserRecorder(
        async (audio) => {
          recorder.current = null
          if (alive.current) setRecording(false)
          const value = active.current
          if (!value || lifetime !== epoch.current) return
          setStatus('Sarvam is transcribing')
          const data = new FormData()
          data.set('sessionId', value.sessionId)
          data.set('audio', audio, 'speech.webm')
          try {
            const response = await fetch('/app-api/voice/conversation/audio', {
              method: 'POST',
              body: data,
            })
            const result = await response.json()
            if (!response.ok) throw new Error(result.error?.message || 'Transcription failed.')
            if (lifetime !== epoch.current) return
            setFirstTranscript((old) => old ?? performance.now() - began.current)
            await send(result.transcript)
          } catch (e) {
            if (lifetime === epoch.current) {
              setError((e as Error).message)
              setStatus('Speech failed · tap Listen again to retry')
            }
          }
        },
        (rms) => {
          loudFrames = rms > 0.04 ? loudFrames + 1 : 0
          if (loudFrames >= 4 && playing.current && sarvam.interruption) interrupt()
        },
        (message) => {
          recorder.current = null
          if (alive.current) {
            setRecording(false)
            setNotice(message)
            setStatus('Waiting for speech · tap Listen again')
          }
        },
      )
      if (lifetime !== epoch.current || !alive.current) {
        handle.cancel()
        return
      }
      recorder.current = handle
      setMicrophone('Allowed · Sarvam recording')
      setRecording(true)
      return true
    } catch (e) {
      if (alive.current) {
        setError((e as Error).message)
        setMicrophone('Blocked or unavailable')
      }
      return false
    } finally {
      micPending.current = false
    }
  }
  async function start(selected: VoiceEngine = engine, comparison?: string) {
    if (busy || active.current || !engines) return
    if (engines[selected].issues.length) {
      setError(engines[selected].issues.join(' '))
      return
    }
    pauseSamples()
    setBusy(true)
    setError('')
    setNotice('')
    setMessages([])
    setTranscripts([])
    setDraft(null)
    setAgent(false)
    setAudioReceived(false)
    setStartup(null)
    setFirstTranscript(null)
    setFirstAudio(null)
    setResponseTime(null)
    setReconnects(0)
    setInterrupts(0)
    setSeconds(0)
    setMuted(false)
    mutedRef.current = false
    seen.current.clear()
    began.current = performance.now()
    const lifetime = ++epoch.current
    let created: Session | null = null
    try {
      created = await shopAPI('/app-api/voice/session/start', {
        engine: selected,
        requestId: crypto.randomUUID(),
        mode: comparison ? 'test' : mode,
        language,
        ...(comparison ? { testSentence: comparison } : {}),
        ...(selected === 'sarvam'
          ? {
              asrProvider: 'sarvam',
              asrModel: sarvam.asrModel,
              asrLanguage: sarvam.language,
              standaloneModel: sarvam.ttsModel,
              standaloneVoice: sarvam.voice,
            }
          : { agoraVoice: agora.voice }),
      })
      if (!created) return
      if (lifetime !== epoch.current || !alive.current) {
        await shopAPI('/app-api/voice/session/stop', { sessionId: created.sessionId })
        return
      }
      active.current = created
      setSession(created)
      setEngine(selected)
      if (selected === 'agora') {
        const connectionAbort = new AbortController()
        rtcAbort.current = connectionAbort
        const canUpdate = () =>
          alive.current && lifetime === epoch.current && !connectionAbort.signal.aborted
        const handle = await connectRTC(
          created as RTCSession,
          {
            state: (value) => {
              if (canUpdate()) setStatus(value)
            },
            agent: (value) => {
              if (canUpdate()) setAgent(value)
            },
            microphone: () => {
              if (canUpdate()) {
                setMicrophone('Allowed · published to Agora')
                setNotice('Microphone allowed · published to Agora only.')
              }
            },
            audio: () => {
              if (!canUpdate()) return
              setAudioReceived(true)
              setFirstAudio((old) => old ?? performance.now() - began.current)
            },
            interrupted: () => {
              if (canUpdate()) setInterrupts((n) => n + 1)
            },
            metrics: () => {},
            error: (message) => {
              if (canUpdate()) setError(message)
            },
            reconnecting: () => {
              if (canUpdate()) setReconnects((n) => n + 1)
            },
            renew: () =>
              shopAPI('/app-api/voice/session/refresh-token', { sessionId: created!.sessionId }),
            transcripts: (items) => {
              if (lifetime !== epoch.current) return
              setTranscripts(items)
              if (items.length)
                setFirstTranscript((old) => old ?? performance.now() - began.current)
              for (const item of items) {
                const key = `${item.uid}:${item.turn_id}`
                if (item.status !== 1 || seen.current.has(key)) continue
                seen.current.add(key)
                if (item.uid === created!.uid && isExplicitConfirmation(item.text))
                  void shopAPI(`/app-api/voice/session/status?sessionId=${created!.sessionId}`)
                    .then((result) => {
                      if (active.current?.sessionId === created!.sessionId && result.draft) {
                        setDraft(result.draft)
                        void confirm(item.text, undefined, result.draft)
                      }
                    })
                    .catch((e) => setError(e.message))
              }
            },
          },
          connectionAbort.signal,
        )
        if (lifetime !== epoch.current) {
          await handle.leave()
          return
        }
        rtc.current = handle
      } else {
        const allowed = await listen()
        setStatus(
          allowed
            ? 'Sarvam · listening'
            : 'Microphone unavailable · typed commands remain available',
        )
      }
      setStartup(performance.now() - began.current)
    } catch (e) {
      if (lifetime !== epoch.current || !alive.current) return
      setError((e as Error).message)
      setStatus('Could not start')
      if (created) {
        try {
          await shopAPI('/app-api/voice/session/stop', { sessionId: created.sessionId })
          active.current = null
          setSession(null)
        } catch {
          setNotice(
            'Remote stop is pending. Retry End session; the session also has a duration limit.',
          )
        }
      }
      await rtc.current?.leave()
      rtc.current = null
      if (created && active.current) setSession(created)
    } finally {
      if (alive.current && lifetime === epoch.current) setBusy(false)
    }
  }
  async function end(): Promise<boolean> {
    const value = active.current
    if (!value) return true
    recorder.current?.cancel()
    recorder.current = null
    setRecording(false)
    rtcAbort.current?.abort()
    audioAbort.current?.abort()
    turnAbort.current?.abort()
    playback.current?.()
    playing.current = false
    mutedRef.current = true
    try {
      await shopAPI('/app-api/voice/session/metrics', {
        sessionId: value.sessionId,
        startup,
        firstTranscript,
        firstAudio,
        responseTime,
        reconnects,
        interrupts,
      }).catch(() => {})
      await shopAPI('/app-api/voice/session/stop', { sessionId: value.sessionId })
    } catch (e) {
      setError((e as Error).message)
      setNotice(
        'Engine was not switched because its previous session could not be stopped. Retry End session.',
      )
      return false
    }
    epoch.current++
    await rtc.current?.leave()
    rtc.current = null
    active.current = null
    setSession(null)
    setDraft(null)
    setMicrophone('Stopped')
    setAgent(false)
    setStatus('Stopped')
    setBusy(false)
    return true
  }
  async function switchEngine(next: VoiceEngine) {
    pauseSamples()
    if (next === engine) return
    setBusy(true)
    try {
      if (await end()) {
        setEngine(next)
        setMessages([])
        setTranscripts([])
        setError('')
        setNotice('Previous session stopped. Start a new, independent conversation.')
      }
    } finally {
      setBusy(false)
    }
  }
  async function confirm(
    confirmation = 'हाँ',
    edits?: Record<string, unknown>,
    latest = draftRef.current,
  ) {
    const value = active.current
    if (!value || !latest || confirming.current) return
    if (value.mode === 'test') {
      setNotice('Test mode never saves shop records.')
      return
    }
    confirming.current = true
    try {
      const result = await shopAPI('/app-api/voice/conversation/confirm', {
        sessionId: value.sessionId,
        revision: latest.revision,
        confirmation,
        ...(edits ? { edits } : {}),
      })
      setDraft(null)
      setReview(false)
      const receipt = result.message || 'आपका बदलाव सेव हो गया है।'
      append('assistant', receipt)
      setNotice(result.replayed ? 'Already saved; no duplicate was created.' : receipt)
      if (value.engine === 'sarvam')
        void speak(receipt, value.sessionId, epoch.current).catch(() =>
          setNotice('Saved. The text receipt is ready; speech playback failed.'),
        )
    } catch (e) {
      setError((e as Error).message)
      if (edits) throw e
    } finally {
      confirming.current = false
    }
  }
  async function toggleMute() {
    const value = !muted
    setMuted(value)
    mutedRef.current = value
    await rtc.current?.mute(value)
    if (value) {
      recorder.current?.cancel()
      recorder.current = null
      setRecording(false)
    } else await listen()
  }
  async function sampleSarvam() {
    if (!engines || engines.sarvam.ttsIssues.length || active.current) return
    setBusy(true)
    setError('')
    const at = performance.now()
    try {
      const response = await fetch('/app-api/voice/test/sarvam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sentence,
          model: sarvam.ttsModel,
          voice: sarvam.voice,
          language: language === 'en' ? 'en-IN' : 'hi-IN',
          pace: sarvam.pace,
          sampleRate: sarvam.sampleRate,
        }),
      })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error?.message || 'Sarvam sample failed.')
      }
      const url = URL.createObjectURL(await response.blob())
      urls.current.push(url)
      setSamples((old) => [
        ...old.slice(-3),
        {
          voice: `${sarvam.ttsModel} · ${sarvam.voice}`,
          url,
          latency: performance.now() - at,
          text: sentence,
        },
      ])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const issues = engines?.[engine].issues || []
  return (
    <div className="app-shell">
      <div className="app">
        <header className="topbar">
          <div className="header-title">
            <a href="/" className="icon-btn" aria-label="Back to shop">
              <Icon name="back" />
            </a>
            <div>
              <h1>Voice AI Test</h1>
              <p>Two independent engines · one shop assistant</p>
            </div>
          </div>
          <span className="ai-badge">{mode === 'test' ? 'Test mode' : 'Shop assistant'}</span>
        </header>
        <main className="content space-y-5">
          <section className="rounded-3xl border border-green-100 bg-[#f0faf4] p-5">
            <h2 className="text-lg font-extrabold">Aap boliye. Dukaan AI sune.</h2>
            <p className="mt-2 text-xs leading-6 text-[var(--muted)]">
              Sarvam AI uses only Sarvam. Agora uses its own managed voice agent. Test mode never
              saves shop records.
            </p>
          </section>
          <ErrorBox error={error} retry={() => void refresh()} />
          {notice && (
            <p role="status" className="rounded-xl border bg-white p-4 text-xs leading-6">
              {notice}
            </p>
          )}
          {!engines ? (
            <p className="text-xs">
              Sign in through the shop app, then return here.{' '}
              <a href="/" className="font-bold text-green-700 underline">
                Open sign-in →
              </a>
            </p>
          ) : (
            <>
              <section className="rounded-2xl border bg-white p-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  {(['sarvam', 'agora'] as const).map((value) => (
                    <button
                      key={value}
                      disabled={busy}
                      onClick={() => void switchEngine(value)}
                      aria-pressed={engine === value}
                      className={`rounded-2xl border p-4 text-left ${engine === value ? 'border-green-600 bg-green-50' : 'border-zinc-200'}`}
                    >
                      <b>{value === 'sarvam' ? 'Sarvam AI' : 'Agora'}</b>
                      <small className="mt-1 block text-[var(--muted)]">
                        {value === 'sarvam'
                          ? 'Saaras → Sarvam LLM → Bulbul'
                          : 'Managed Deepgram → OpenAI → OpenAI TTS'}
                      </small>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-zinc-500">
                  Switching safely ends the previous session. Conversations and credentials are
                  never transferred.
                </p>
              </section>
              {issues.length > 0 && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs leading-6 text-amber-900">
                  <b>Complete {engine} setup</b>
                  <ul className="list-disc pl-5">
                    {issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                  <a
                    href="/superadmin"
                    target="_blank"
                    rel="noreferrer"
                    className="mr-4 font-bold underline"
                  >
                    Administrator setup
                  </a>
                  <button onClick={() => void refresh()} className="font-bold underline">
                    Refresh readiness
                  </button>
                </section>
              )}
              <fieldset
                disabled={busy || Boolean(session)}
                className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2"
              >
                <Field label="Conversation mode">
                  <select
                    className={input}
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="test">Voice test · no business writes</option>
                    <option value="shop">Shop assistant · review before saving</option>
                  </select>
                </Field>
                <Field label="Conversation language">
                  <select
                    className={input}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as typeof language)}
                  >
                    <option value="hi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                    <option value="en">English</option>
                  </select>
                </Field>
                {engine === 'sarvam' ? (
                  <>
                    <Field label="Sarvam ASR">
                      <select
                        className={input}
                        value={sarvam.asrModel}
                        onChange={(e) =>
                          setSarvam({
                            ...sarvam,
                            asrModel: e.target.value as typeof sarvam.asrModel,
                          })
                        }
                      >
                        <option>saaras:v4</option>
                        <option>saaras:v3</option>
                      </select>
                    </Field>
                    <Field label="Sarvam recognition language">
                      <select
                        className={input}
                        value={sarvam.language}
                        onChange={(e) =>
                          setSarvam({
                            ...sarvam,
                            language: e.target.value as typeof sarvam.language,
                          })
                        }
                      >
                        <option>hi-IN</option>
                        <option>en-IN</option>
                        <option value="unknown">Automatic detection</option>
                      </select>
                    </Field>
                    <Field label="Sarvam TTS model">
                      <select
                        className={input}
                        value={sarvam.ttsModel}
                        onChange={(e) =>
                          setSarvam({
                            ...sarvam,
                            ttsModel: e.target.value as typeof sarvam.ttsModel,
                            voice:
                              e.target.value === 'bulbul:v3' ? 'shubh' : 'shubh_enhi_companion',
                          })
                        }
                      >
                        <option>bulbul:v3</option>
                        <option>bulbul:v4-flash</option>
                      </select>
                    </Field>
                    <Field label="Sarvam Hindi voice">
                      <select
                        className={input}
                        value={sarvam.voice}
                        onChange={(e) => setSarvam({ ...sarvam, voice: e.target.value })}
                      >
                        {(sarvam.ttsModel === 'bulbul:v3' ? v3Voices : v4Voices).map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </Field>
                    <p className="text-xs text-zinc-500 sm:col-span-2">
                      LLM: {sarvam.llmModel}. Audio uses Sarvam HTTP streaming with buffered
                      playback where progressive MP3 is unavailable.
                    </p>
                  </>
                ) : (
                  <>
                    <Field label="Agora voice">
                      <select
                        className={input}
                        value={agora.voice}
                        onChange={(e) =>
                          setAgora({ ...agora, voice: e.target.value as typeof agora.voice })
                        }
                      >
                        {agoraVoices.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </Field>
                    <p className="text-xs leading-6 text-zinc-500">
                      {agora.asrModel} · {agora.llmModel} · {agora.ttsModel}. These managed stages
                      use Agora account credits and no Sarvam key.
                    </p>
                  </>
                )}
              </fieldset>
              <section className="space-y-4 rounded-2xl border bg-white p-5">
                <div className="flex flex-wrap gap-2">
                  <button
                    className={button}
                    disabled={busy || Boolean(session) || issues.length > 0}
                    onClick={() => void start()}
                  >
                    <Icon name="mic" size={18} />
                    {busy ? 'Please wait…' : 'Start conversation'}
                  </button>
                  <button
                    className={secondaryButton}
                    disabled={!session}
                    onClick={() => void end()}
                  >
                    End session
                  </button>
                  <button
                    className={secondaryButton}
                    disabled={!session || busy}
                    onClick={() => void toggleMute()}
                  >
                    {muted ? 'Unmute' : 'Mute'}
                  </button>
                  <button className={secondaryButton} disabled={!session} onClick={interrupt}>
                    Stop local audio
                  </button>
                  {engine === 'agora' && (
                    <button
                      className={secondaryButton}
                      disabled={!session}
                      onClick={() => rtc.current?.resumePlayback()}
                    >
                      Resume speaker
                    </button>
                  )}
                  {engine === 'sarvam' && (
                    <button
                      className={secondaryButton}
                      disabled={!session || muted}
                      onClick={() => (recording ? recorder.current?.stop() : void listen())}
                    >
                      {recording ? 'Finish speaking' : 'Listen again'}
                    </button>
                  )}
                </div>
                <p role="status" className="text-sm font-bold">
                  {status}
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  {[
                    ['Engine', session?.engine || engine],
                    ['Microphone', recording ? 'Recording' : microphone],
                    ['Agent joined', agent ? 'Observed' : 'Not observed'],
                    ['Audio received', audioReceived ? 'Observed' : 'Not observed'],
                    ['Startup', ms(startup)],
                    ['First transcript', ms(firstTranscript)],
                    ['First audio', ms(firstAudio)],
                    ['Last response', ms(responseTime)],
                    ['Duration', `${seconds}s`],
                    ['Interruptions', String(interrupts)],
                    ['Reconnects', String(reconnects)],
                  ].map(([label, value]) => (
                    <div className="rounded-xl bg-zinc-50 p-3" key={label}>
                      <small className="text-zinc-500">{label}</small>
                      <b className="mt-1 block">{value}</b>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] leading-5 text-zinc-500">
                  Timings are observed in this browser. Account access and agent status alone do not
                  prove audible playback. Stop local audio does not cancel the remote Agora turn.
                </p>
              </section>
              <section className="rounded-2xl border bg-white p-5">
                <h2 className="font-extrabold">Conversation</h2>
                <div aria-live="polite" className="mt-3 max-h-80 space-y-3 overflow-y-auto">
                  {messages.length === 0 && transcripts.length === 0 && (
                    <p className="text-xs text-zinc-500">
                      Your real transcripts and replies appear here.
                    </p>
                  )}
                  {messages.map((message, i) => (
                    <p
                      key={i}
                      className={`rounded-xl p-3 text-sm ${message.role === 'user' ? 'bg-zinc-50' : 'bg-green-50'}`}
                    >
                      <b className="mb-1 block text-[10px]">
                        {message.role === 'user'
                          ? 'You'
                          : engine === 'sarvam'
                            ? 'Sarvam AI'
                            : 'Agora'}
                      </b>
                      {message.text}
                    </p>
                  ))}
                  {transcripts.map((item) => (
                    <p
                      key={`${item.uid}:${item.turn_id}`}
                      className="rounded-xl bg-zinc-50 p-3 text-sm"
                    >
                      <b className="block text-[10px]">
                        {item.uid === session?.uid ? 'You' : 'Agora'} ·{' '}
                        {item.status === 1 ? 'final' : 'interim'}
                      </b>
                      {item.text}
                    </p>
                  ))}
                </div>
                {engine === 'sarvam' ? (
                  <form
                    className="mt-4 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const command = text
                      setText('')
                      void send(command)
                    }}
                  >
                    <input
                      className={input}
                      aria-label="Type a Sarvam command"
                      placeholder="आज की बिक्री बताइए"
                      disabled={!session}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      maxLength={2000}
                    />
                    <button className={button} disabled={!session || !text.trim()}>
                      Send
                    </button>
                  </form>
                ) : (
                  <p className="mt-3 text-xs text-zinc-500">
                    Speak through Agora RTC. Typed Sarvam interpretation is never used for this
                    engine.
                  </p>
                )}
                {draft && (
                  <div className="mt-4 rounded-xl border border-green-200 p-4">
                    <b>Draft ready for review</b>
                    <p className="mt-1 text-xs">
                      {session?.mode === 'test'
                        ? 'Test only · saving is disabled.'
                        : 'Review the actual items and amounts before confirming.'}
                    </p>
                    <button className={`${secondaryButton} mt-3`} onClick={() => setReview(true)}>
                      Review draft
                    </button>
                  </div>
                )}
              </section>
              <section className="rounded-2xl border bg-white p-5">
                <h2 className="font-extrabold">Hindi engine comparison</h2>
                <p className="mt-1 text-xs leading-6 text-zinc-500">
                  Use the same sentence to compare accent, rupees, clarity and response speed. Only
                  real provider audio is played.
                </p>
                <select
                  className={`${input} mt-3`}
                  aria-label="Comparison sentence"
                  disabled={Boolean(session)}
                  value={sentence}
                  onChange={(e) => setSentence(e.target.value)}
                >
                  {comparisonSentences.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-green-100 bg-green-50/50 p-4">
                    <h3 className="font-bold">Sarvam AI sample</h3>
                    <p className="my-2 text-xs">
                      {sarvam.ttsModel} · {sarvam.voice}
                    </p>
                    <button
                      className={button}
                      disabled={busy || Boolean(session) || engines.sarvam.ttsIssues.length > 0}
                      onClick={() => void sampleSarvam()}
                    >
                      Generate Sarvam audio
                    </button>
                    {samples.map((sample) => (
                      <div key={sample.url} className="mt-3">
                        <p className="text-[10px]">
                          {sample.voice} · {Math.round(sample.latency)} ms download · {sample.text}
                        </p>
                        <audio className="mt-2 w-full" controls src={sample.url} />
                      </div>
                    ))}
                  </div>
                  <div className="rounded-2xl border border-zinc-200 p-4">
                    <h3 className="font-bold">Agora sample</h3>
                    <p className="my-2 text-xs">
                      {agora.ttsModel} · {agora.voice}. The agent speaks this exact greeting in its
                      own RTC channel.
                    </p>
                    <button
                      className={secondaryButton}
                      disabled={busy || Boolean(session) || engines.agora.issues.length > 0}
                      onClick={() => {
                        setEngine('agora')
                        void start('agora', sentence)
                      }}
                    >
                      Join Agora and hear sample
                    </button>
                    <p className="mt-3 text-xs">
                      {session?.engine === 'agora'
                        ? audioReceived
                          ? 'Actual remote audio received. Use End session when finished.'
                          : 'Waiting for actual agent audio…'
                        : 'No Agora audio generated yet.'}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-[10px] text-zinc-500">
                  Provider testing can use account credits. Pause sample players before starting a
                  live microphone conversation.
                </p>
              </section>
            </>
          )}
          {review && draft && (
            <Modal title="Review voice draft" close={() => setReview(false)}>
              <DraftReview
                draft={draft}
                test={session?.mode === 'test'}
                onConfirm={(edits) => confirm('हाँ', edits)}
              />
            </Modal>
          )}
        </main>
      </div>
    </div>
  )
}
