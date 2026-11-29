'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../shop/ShopIcon'
import { Field, input, button, secondaryButton, shopAPI, ErrorBox, Modal } from '../shop/client'
import { browserRecorder } from './browser-recorder'
import {
  connectRTC,
  type RTCHandle,
  type RTCSession,
  type LiveTranscript as TranscriptItem,
} from './rtc-client'
import { playSpeechStream } from './stream-playback'
import DraftReview from './DraftReview'
import InvoiceDeliveryReview from './InvoiceDeliveryReview'
import AIAvatar, { type AvatarState } from './AIAvatar'
import LiveTranscript from './LiveTranscript'
import { voiceControlState, type VoiceNavControls } from './voice-controls'
import VoiceBillPanel from './VoiceBillPanel'
import ShopAccount from '../ShopAccount'
import SessionRecoveryNotice from './SessionRecoveryNotice'
import { BillEditor } from '../shop/InvoiceModules'
import type { BillEditorValues } from '../shop/InvoiceModules'
import { money } from '@/lib/shop-utils'
import { calculateBillAmounts } from '@/lib/bill-calculations'
import { isExplicitConfirmation, v3Voices, v4Voices } from '@/lib/voice/catalog'
import {
  comparisonSentences,
  defaultAgoraEngine,
  defaultSarvamEngine,
  type VoiceEngine,
  type SarvamEngineSettings,
  type AgoraEngineSettings,
} from '@/lib/voice/engines'
import type { Draft } from '@/lib/voice/repository'
import { conversationPanels } from '@/lib/voice/transcripts'
import { incompleteDraftMessage } from '@/lib/voice/draft-feedback'
import { createVoiceCommandQueue } from '@/lib/voice/command-queue'
import {
  createConversationGate,
  conversationStatus,
  billingWorkflowState,
} from '@/lib/voice/client-state'
import { createVoiceSaveIntent } from '@/lib/voice/draft-autosave'
import { voiceScreens, type VoiceScreen, type VoiceNavigation } from '@/lib/voice/navigation'
type Session = Partial<RTCSession> & {
  turnVersion?: number
  sessionId: string
  engine: VoiceEngine
  mode: 'test' | 'shop'
  expiresAt: string
  localToolFallback?: boolean
  draft?: Draft | null
  lastResponse?: string | null
  language?: 'hi' | 'hinglish' | 'en'
  settings?: SarvamEngineSettings | AgoraEngineSettings
}
type Engines = {
  sarvam: { settings: SarvamEngineSettings; issues: string[]; ttsIssues: string[] }
  agora: { settings: AgoraEngineSettings; issues: string[] }
}
type Message = { role: 'user' | 'assistant'; text: string }
const ms = (value: number | null) => (value === null ? '—' : `${Math.round(value)} ms`)
function isExplicitCancellation(value: string) {
  return /^(?:cancel(?: the)?(?: current)? bill|cancel billing task|cancel session|stop this bill|बिल कैंसल(?: कर दो| कर दीजिए)?|बिल रद्द(?: कर दो| कर दीजिए)?|रद्द कर दो|रद्द कर दीजिए)$/i.test(
    value
      .normalize('NFKC')
      .trim()
      .replace(/[.!?।]+$/g, ''),
  )
}
export default function VoiceAITest({
  embedded = false,
  onBill,
  onNavigateToBills,
  visible = true,
  onNavigate,
  onRecordsChanged,
  onControlsChange,
}: {
  embedded?: boolean
  onBill?: (id: string) => void
  onNavigateToBills?: () => void
  visible?: boolean
  onNavigate?: (screen: VoiceScreen, id?: string) => void
  onRecordsChanged?: () => void
  onControlsChange?: (controls: VoiceNavControls | null) => void
}) {
  const [engines, setEngines] = useState<Engines | null>(null),
    [engine, setEngine] = useState<VoiceEngine>(embedded ? 'agora' : 'sarvam'),
    [sarvam, setSarvam] = useState(defaultSarvamEngine),
    [agora, setAgora] = useState(defaultAgoraEngine)
  const [session, setSession] = useState<Session | null>(null),
    [mode, setMode] = useState<'test' | 'shop'>(embedded ? 'shop' : 'test'),
    [language, setLanguage] = useState<'hi' | 'hinglish' | 'en'>('hi')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [status, setStatus] = useState('Ready'),
    [muted, setMuted] = useState(false),
    [muting, setMuting] = useState(false),
    [recording, setRecording] = useState(false),
    [microphone, setMicrophone] = useState('Not requested'),
    [agent, setAgent] = useState(false),
    [audioReceived, setAudioReceived] = useState(false),
    [speaking, setSpeaking] = useState(false),
    [completed, setCompleted] = useState(false)
  const [usageLimited, setUsageLimited] = useState(false),
    [manualBill, setManualBill] = useState(false),
    [planOpen, setPlanOpen] = useState(false)
  const [deliveryBillId, setDeliveryBillId] = useState<string | null>(null)
  const [clientConnected, setClientConnected] = useState(false)
  const [assistantReply, setAssistantReply] = useState('')
  const [recoverSessionId, setRecoverSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([]),
    [transcripts, setTranscripts] = useState<TranscriptItem[]>([]),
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
    commandQueue = useRef(createVoiceCommandQueue()),
    rtc = useRef<RTCHandle | null>(null),
    rtcAbort = useRef<AbortController | null>(null),
    reconnectingClient = useRef(false),
    recorder = useRef<Awaited<ReturnType<typeof browserRecorder>> | null>(null),
    micPending = useRef(false),
    audioAbort = useRef<AbortController | null>(null),
    turnAbort = useRef<AbortController | null>(null),
    playback = useRef<(() => void) | null>(null),
    playing = useRef(false),
    mutedRef = useRef(false),
    mutePending = useRef(false),
    alive = useRef(true),
    epoch = useRef(0),
    began = useRef(0),
    seen = useRef(new Set<string>()),
    lastSessionId = useRef<string | null>(null),
    lastLocalUid = useRef<string | undefined>(undefined),
    draftRef = useRef<Draft | null>(null),
    confirming = useRef(false),
    ending = useRef<Promise<boolean> | null>(null),
    dismissedRevision = useRef<number | null>(null),
    lastNavigation = useRef(''),
    lastPresentedDraft = useRef(0),
    lastServerResponse = useRef(''),
    lastAgentText = useRef(''),
    listenRetry = useRef<ReturnType<typeof setTimeout> | null>(null),
    urls = useRef<string[]>([])
  const stateGate = useRef(createConversationGate()),
    voiceSaveIntent = useRef(createVoiceSaveIntent()),
    voiceSaveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null),
    typedDraftPending = useRef(false),
    draftFlush = useRef<(() => Promise<unknown>) | null>(null),
    pendingConfirmation = useRef<{ sessionId: string; revision: number } | null>(null),
    lastAutomaticSave = useRef(''),
    lastDeliveryRequest = useRef('')
  const [processing, setProcessing] = useState(false),
    [savingDraft, setSavingDraft] = useState(false),
    [saveStatus, setSaveStatus] = useState(''),
    [toolExecuting, setToolExecuting] = useState(false),
    [transportReconnecting, setTransportReconnecting] = useState(false)
  const registerDraftFlush = useCallback((flush: (() => Promise<unknown>) | null) => {
    draftFlush.current = flush
  }, [])
  draftRef.current = draft
  useEffect(() => {
    alive.current = true
    void refresh(true)
    return () => {
      alive.current = false
      epoch.current++
      if (listenRetry.current) clearTimeout(listenRetry.current)
      if (voiceSaveTimeout.current) clearTimeout(voiceSaveTimeout.current)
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
          body: JSON.stringify({ sessionId: active.current.sessionId, preserveDraft: true }),
          keepalive: true,
        })
    }
  }, [])
  useEffect(() => {
    if (!session) return
    const tick = setInterval(() => {
      setSeconds(Math.floor((performance.now() - began.current) / 1000))
      if (Date.now() > Date.parse(session.expiresAt)) void end(false)
    }, 1000)
    const statusAbort = new AbortController()
    let polling = false,
      lastPoll = 0,
      checkingRemote = false,
      pollingError = ''
    const poll = setInterval(() => {
      if (polling || (document.hidden && Date.now() - lastPoll < 15000)) return
      polling = true
      lastPoll = Date.now()
      void shopAPI(
        `/app-api/voice/session/status?sessionId=${session.sessionId}&remote=0`,
        undefined,
        'GET',
        statusAbort.signal,
      )
        .then((result) => {
          if (active.current?.sessionId !== session.sessionId) return
          if (!presentResult(result)) return
          if (pollingError) {
            const previousError = pollingError
            setError((current) => (current === previousError ? '' : current))
            pollingError = ''
          }
          if (
            embedded &&
            result.draft?.resource === 'bills' &&
            dismissedRevision.current !== result.draft.revision
          ) {
            if (!embedded) setReview(true)
            setStatus(
              result.draft.missing?.length
                ? 'Filling the bill · clarification needed'
                : 'Bill ready · waiting for confirmation',
            )
          }
          if (result.remoteFailure) setNotice(result.remoteFailure)
          if (
            result.expired ||
            result.status === 'stopped' ||
            ['STOPPED', 'FAILED'].includes(result.remoteStatus)
          )
            void end(false)
        })
        .catch((e) => {
          if (e.name !== 'AbortError' && active.current?.sessionId === session.sessionId) {
            pollingError = e.message
            setError(e.message)
          }
        })
        .finally(() => {
          polling = false
        })
    }, 1500)
    // A slow provider health request must not hold up local draft delivery.
    const heartbeat = setInterval(() => {
      if (session.engine !== 'agora' || checkingRemote) return
      checkingRemote = true
      void shopAPI(
        `/app-api/voice/session/status?sessionId=${session.sessionId}&remote=1`,
        undefined,
        'GET',
        statusAbort.signal,
      )
        .then((result) => {
          if (active.current?.sessionId !== session.sessionId) return
          if (result.remoteFailure) setNotice(result.remoteFailure)
          if (result.expired || result.status === 'stopped') void end(false)
        })
        .catch((failure) => {
          if (failure.name !== 'AbortError' && active.current?.sessionId === session.sessionId)
            setNotice(
              'Provider status check failed. Your current draft is preserved; check the connection.',
            )
        })
        .finally(() => {
          checkingRemote = false
        })
    }, 30000)
    const renew = setInterval(() => {
      void rtc.current
        ?.renew()
        .catch(() => setError('Token renewal failed. End this session and reconnect.'))
    }, 8 * 60000)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
      clearInterval(heartbeat)
      statusAbort.abort()
      clearInterval(renew)
    }
  }, [session?.sessionId])
  function presentResult(result: {
    turnVersion?: number
    toolExecuting?: boolean
    deliveryReview?: { requestId: string; billId: string } | null
    confirmationRequested?: boolean
    lastConfirmed?: {
      resource: string
      recordId: string
      message: string
      revision?: number
      automatic?: boolean
    } | null
    deliveryBillId?: string
    navigation?: VoiceNavigation | 'bills' | null
    draft?: Draft | null
    response?: string
    lastResponse?: string | null
  }) {
    if (!stateGate.current(result)) return false
    setToolExecuting(result.toolExecuting === true)
    if ('draft' in result) {
      draftRef.current = result.draft || null
      setDraft(result.draft || null)
    }
    setProcessing(result.toolExecuting === true)
    const confirmed =
      active.current &&
      voiceSaveIntent.current.take(
        active.current.sessionId,
        result,
        typedDraftPending.current || confirming.current,
      )
    if (confirmed) void confirm('हाँ', undefined, confirmed)
    const saved = result.lastConfirmed
    const savedKey = saved
      ? `${active.current?.sessionId || lastSessionId.current}:${saved.recordId}:${saved.revision}`
      : ''
    if (saved?.automatic && !confirming.current && savedKey !== lastAutomaticSave.current) {
      lastAutomaticSave.current = savedKey
      setSaveStatus('')
      setNotice(saved.message)
      onRecordsChanged?.()
      if (saved.resource === 'bills') onBill?.(saved.recordId)
      if (
        active.current?.engine === 'agora' &&
        active.current.localToolFallback &&
        !mutedRef.current
      )
        void speakAgoraReceipt(active.current.sessionId, saved.message).catch(() => {})
    }
    if (
      saved &&
      !confirming.current &&
      pendingConfirmation.current?.sessionId ===
        (active.current?.sessionId || lastSessionId.current) &&
      pendingConfirmation.current?.revision === saved.revision
    ) {
      pendingConfirmation.current = null
      setError('')
      setSaveStatus('')
      lastServerResponse.current = result.lastResponse || lastServerResponse.current
      append('assistant', saved.message)
      onRecordsChanged?.()
      if (saved.resource === 'bills') onBill?.(saved.recordId)
    }
    const delivery = result.deliveryReview
    if (delivery && delivery.requestId !== lastDeliveryRequest.current) {
      lastDeliveryRequest.current = delivery.requestId
      setDeliveryBillId(delivery.billId)
    }
    if (
      result.confirmationRequested &&
      result.draft &&
      dismissedRevision.current !== result.draft.revision
    )
      setReview(true)
    if (!embedded) return true
    const navigation = result.navigation
    const key = typeof navigation === 'string' ? navigation : navigation?.requestId
    if (navigation && key && key !== lastNavigation.current) {
      lastNavigation.current = key
      if (navigation === 'bills') onNavigateToBills?.()
      else if (voiceScreens.includes(navigation.screen))
        onNavigate?.(navigation.screen, navigation.id)
    }
    if (result.draft && result.draft.revision !== lastPresentedDraft.current) {
      lastPresentedDraft.current = result.draft.revision
      onNavigate?.('voice')
    }
    if (result.lastResponse && result.lastResponse !== lastServerResponse.current) {
      lastServerResponse.current = result.lastResponse
      setAssistantReply(result.lastResponse)
    }
    return true
  }
  async function refresh(initial = false) {
    setError('')
    setUsageLimited(false)
    try {
      const result = await shopAPI('/app-api/voice/session/status')
      if (!alive.current) return
      setEngines(result.engines)
      if (!active.current) {
        setRecoverSessionId(result.activeSession?.sessionId || null)
        if (!result.activeSession && result.recoverableDraft && !typedDraftPending.current) {
          setMode('shop')
          lastSessionId.current = result.recoverableDraft.sessionId
          draftRef.current = result.recoverableDraft.draft
          setDraft(result.recoverableDraft.draft)
          setNotice('आपका अधूरा ड्राफ्ट सुरक्षित है। Voice चालू करके वहीं से जारी रखें।')
        }
      }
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
    if (alive.current && role === 'assistant') setAssistantReply(content)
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
    if (mutedRef.current) return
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
    if (lifetime !== epoch.current || !alive.current || mutedRef.current) {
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
      if (!presentResult(result)) return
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
  async function sendLocalAgoraCommand(command: string, sessionId: string) {
    const current = active.current
    if (!current || current.sessionId !== sessionId) return
    const lifetime = epoch.current
    setError('')
    append('user', command)
    setStatus('Understanding your command locally')
    try {
      const result = await shopAPI('/app-api/voice/conversation/turn', {
        sessionId,
        turnId: crypto.randomUUID(),
        text: command,
      })
      if (lifetime !== epoch.current || !alive.current || active.current?.sessionId !== sessionId)
        return
      append('assistant', result.response)
      if (!presentResult(result)) return
      lastServerResponse.current = result.response
      if (result.draft?.resource === 'bills') {
        if (!embedded) setReview(true)
        setStatus(
          result.draft.missing?.length
            ? 'Filling the bill · clarification needed'
            : 'Bill ready · waiting for confirmation',
        )
      } else setStatus('Local voice mode ready · listening')
      if (!mutedRef.current)
        void speakAgoraReceipt(sessionId, result.response).catch(() => {
          if (active.current?.sessionId === sessionId)
            setNotice('The response is ready above. Audio playback is unavailable.')
        })
      setNotice('Local voice mode is ready. Shop actions use your authenticated local application.')
    } catch (e) {
      if (lifetime === epoch.current && alive.current) {
        setError((e as Error).message)
        setStatus('Local command failed · draft preserved')
      }
    }
  }
  async function retryVoice() {
    if (busy || reconnectingClient.current) return
    const current = active.current
    if (!current || current.engine !== 'agora' || clientConnected) {
      await refresh()
      return
    }
    reconnectingClient.current = true
    try {
      // Replace only browser transport; preserve the server session, draft and usage reservation.
      epoch.current++
      rtcAbort.current?.abort()
      await rtc.current?.leave()
      rtc.current = null
      active.current = null
      setSession(null)
      setClientConnected(false)
      setRecoverSessionId(current.sessionId)
      await start('agora', undefined, current.sessionId)
    } catch {
      setError('Reconnect failed. Your draft is safe; try again when the network is available.')
    } finally {
      reconnectingClient.current = false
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
            if (
              message.startsWith('No speech detected') &&
              active.current?.engine === 'sarvam' &&
              !mutedRef.current
            ) {
              if (listenRetry.current) clearTimeout(listenRetry.current)
              listenRetry.current = setTimeout(() => {
                if (alive.current) void listen()
              }, 500)
            }
          }
        },
      )
      if (lifetime !== epoch.current || !alive.current || mutedRef.current || !active.current) {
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
  const startPending = useRef(false)
  async function start(selected: VoiceEngine = engine, comparison?: string, resumeId?: string) {
    if (startPending.current || busy || active.current || !engines) return
    if (embedded && draftRef.current && !lastSessionId.current && !session && !resumeId) {
      setError('Finish or cancel the saved bill draft before starting another voice task.')
      return
    }
    if (!resumeId && engines[selected].issues.length) {
      setError(engines[selected].issues.join(' '))
      return
    }
    startPending.current = true
    pauseSamples()
    setBusy(true)
    try {
      await draftFlush.current?.()
    } catch (failure) {
      setError((failure as Error).message)
      startPending.current = false
      setBusy(false)
      return
    }
    stateGate.current = createConversationGate()
    lastAutomaticSave.current = ''
    voiceSaveIntent.current.clear()
    typedDraftPending.current = false
    lastDeliveryRequest.current = ''
    setProcessing(false)
    setTransportReconnecting(false)
    setMicrophone('Not requested')
    setCompleted(false)
    setStatus('Session starting')
    setError('')
    setUsageLimited(false)
    setNotice('')
    setMessages([])
    setAssistantReply('')
    lastNavigation.current = ''
    lastPresentedDraft.current = 0
    lastServerResponse.current = ''
    lastAgentText.current = ''
    setTranscripts([])
    if (!resumeId) setDraft(null)
    setClientConnected(false)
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
    commandQueue.current = createVoiceCommandQueue()
    began.current = performance.now()
    const lifetime = ++epoch.current
    let created: Session | null = null
    try {
      created = resumeId
        ? await shopAPI('/app-api/voice/session/resume', {
            sessionId: resumeId,
            mode: embedded ? 'shop' : mode,
            engine: embedded ? 'agora' : selected,
          })
        : await shopAPI('/app-api/voice/session/start', {
            autoSaveOrdinaryBills: !comparison && mode === 'shop',
            engine: selected,
            requestId: crypto.randomUUID(),
            mode: comparison ? 'test' : mode,
            language,
            ...(!comparison && draftRef.current && lastSessionId.current
              ? { restoreDraftFrom: lastSessionId.current }
              : {}),
            ...(comparison ? { testSentence: comparison } : {}),
            ...(selected === 'sarvam'
              ? {
                  asrProvider: 'sarvam',
                  asrModel: sarvam.asrModel,
                  asrLanguage: sarvam.language,
                  standaloneModel: sarvam.ttsModel,
                  standaloneVoice: sarvam.voice,
                }
              : {}),
          })
      if (!created) return
      selected = created.engine
      setRecoverSessionId(null)
      setMode(created.mode)
      if (created.language) setLanguage(created.language)
      if (created.settings) {
        if (created.engine === 'sarvam') setSarvam(created.settings as SarvamEngineSettings)
        else setAgora(created.settings as AgoraEngineSettings)
      }
      if (resumeId || created.draft) {
        if (created.lastResponse) append('assistant', created.lastResponse)
        presentResult(created)
      }
      lastSessionId.current = created.sessionId
      lastLocalUid.current = created.uid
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
              if (canUpdate()) {
                setClientConnected(value === 'CONNECTED')
                setTransportReconnecting(value === 'RECONNECTING')
                setStatus(
                  value === 'CONNECTED' ? 'RTC joined · waiting for microphone and agent' : value,
                )
              }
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
            speaking: (value) => {
              if (canUpdate()) setSpeaking(value)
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
              const latest = [...items]
                .reverse()
                .find(
                  (item) => String(item.uid) === String(created!.agentUid) && item.text.trim(),
                )?.text
              if (
                latest &&
                latest !== lastAgentText.current &&
                (!created!.localToolFallback || !lastServerResponse.current)
              ) {
                lastAgentText.current = latest
                setAssistantReply(latest)
              }
              if (items.length)
                setFirstTranscript((old) => old ?? performance.now() - began.current)
              for (const item of items) {
                const key = `${item.uid}:${item.turn_id}`
                if (item.status !== 1 || seen.current.has(key)) continue
                seen.current.add(key)
                if (String(item.uid) !== String(created!.uid) || mutedRef.current) continue
                void commandQueue
                  .current(async () => {
                    if (!canUpdate() || active.current?.sessionId !== created!.sessionId) return
                    setStatus('Understanding your command')
                    if (
                      embedded &&
                      isExplicitCancellation(item.text) &&
                      draftRef.current?.resource === 'bills'
                    ) {
                      await cancelBillingTask()
                      return
                    }
                    const explicitConfirmation = isExplicitConfirmation(item.text)
                    if (explicitConfirmation) {
                      if (created!.localToolFallback && draftRef.current) {
                        await confirm(item.text, undefined, draftRef.current)
                      } else {
                        voiceSaveIntent.current.request(
                          created!.sessionId,
                          draftRef.current?.resource,
                        )
                        if (voiceSaveTimeout.current) clearTimeout(voiceSaveTimeout.current)
                        voiceSaveTimeout.current = setTimeout(() => {
                          if (
                            active.current?.sessionId === created!.sessionId &&
                            voiceSaveIntent.current.pending()
                          ) {
                            voiceSaveIntent.current.clear()
                            setSaveStatus(
                              'सेव का निर्देश पूरा नहीं हो पाया। ड्राफ्ट सुरक्षित है; सेव बटन दबाएँ या दोबारा “सेव” कहें।',
                            )
                          }
                        }, 30000)
                        setSaveStatus('सेव करने का निर्देश मिला। नवीनतम ड्राफ्ट जाँच रहे हैं…')
                        const latest = await shopAPI(
                          `/app-api/voice/session/status?sessionId=${created!.sessionId}&remote=0`,
                        )
                        if (canUpdate()) presentResult(latest)
                      }
                      return
                    }
                    voiceSaveIntent.current.clear()
                    setSaveStatus('')
                    setProcessing(true)
                    if (created!.localToolFallback) {
                      await sendLocalAgoraCommand(item.text, created!.sessionId)
                      return
                    }
                    await shopAPI(
                      `/app-api/voice/session/status?sessionId=${created!.sessionId}&remote=0`,
                    )
                      .then((result) => {
                        if (active.current?.sessionId !== created!.sessionId) return
                        if (!presentResult(result)) return
                        if (result.draft) {
                          if (embedded && result.draft.resource === 'bills') {
                            setStatus(
                              result.draft.missing?.length
                                ? 'Filling the bill · clarification needed'
                                : 'Waiting for confirmation',
                            )
                            if (!embedded && dismissedRevision.current !== result.draft.revision)
                              setReview(true)
                          }
                        }
                      })
                      .catch((e) => setError(e.message))
                  })
                  .catch((failure) => {
                    if (canUpdate()) setError((failure as Error).message)
                  })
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
      if (created.localToolFallback)
        setNotice(
          'Local voice mode is ready. Shop actions will use your authenticated local application.',
        )
      setStartup(performance.now() - began.current)
    } catch (e) {
      if (lifetime !== epoch.current || !alive.current) return
      const failure = e as Error & {
        code?: string
        details?: {
          stage?: string
          requestId?: string
          httpStatus?: number
          agoraCode?: string
          sessionId?: string
        }
      }
      const diagnostic = failure.details
      if (failure.code === 'SESSION_ACTIVE' && diagnostic?.sessionId) {
        setRecoverSessionId(diagnostic.sessionId)
        setError('')
        setStatus('Previous conversation found')
        return
      }
      if (['SESSION_CLOSED', 'SESSION_EXPIRED', 'SESSION_NOT_FOUND'].includes(failure.code || ''))
        setRecoverSessionId(null)
      setUsageLimited(failure.code === 'USAGE_LIMIT')
      setError(
        `${failure.message}${!embedded && diagnostic?.stage ? ` (stage: ${diagnostic.stage}${diagnostic.httpStatus ? ` · HTTP ${diagnostic.httpStatus}` : ''}${diagnostic.requestId ? ` · request ${diagnostic.requestId}` : ''})` : ''}`,
      )
      setStatus(diagnostic?.stage ? `Could not start · ${diagnostic.stage}` : 'Could not start')
      if (created && resumeId) {
        active.current = null
        setSession(null)
        setRecoverSessionId(created.sessionId)
      } else if (created) {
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
      startPending.current = false
      if (alive.current && lifetime === epoch.current) setBusy(false)
    }
  }
  async function closePreviousSession() {
    const id = recoverSessionId
    if (!id || busy || active.current) return
    setBusy(true)
    setError('')
    try {
      const previous = await shopAPI(
        `/app-api/voice/session/status?sessionId=${encodeURIComponent(id)}`,
      )
      if (['starting', 'STARTING'].includes(previous.status))
        throw new Error('पिछली बातचीत अभी शुरू हो रही है। कुछ सेकंड बाद फिर कोशिश करें।')
      await shopAPI('/app-api/voice/session/stop', { sessionId: id, preserveDraft: true })
      if (!alive.current) return
      lastSessionId.current = id
      draftRef.current = previous.draft || null
      setDraft(previous.draft || null)
      setRecoverSessionId(null)
      setStatus('Ready')
      setNotice('पिछली बातचीत बंद कर दी गई है।')
    } catch (failure) {
      if (alive.current) setError((failure as Error).message)
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  async function speakAgoraReceipt(sessionId: string, text: string) {
    if (
      active.current?.sessionId !== sessionId ||
      active.current.engine !== 'agora' ||
      mutedRef.current
    )
      return
    if (!rtc.current)
      throw new Error('Agora audio is disconnected. The saved result remains visible.')
    await rtc.current.speak(text)
  }
  async function cancelBillingTask() {
    await cancelDraftTask()
  }
  async function cancelDraftTask() {
    const pending = draftRef.current
    const id = active.current?.sessionId || lastSessionId.current
    if (!pending || !id || confirming.current) return
    try {
      const result = await shopAPI(
        '/app-api/voice/conversation/draft',
        { sessionId: id, revision: pending.revision },
        'DELETE',
      )
      presentResult(result)
      setReview(false)
      append('assistant', result.message)
      setStatus('अगला काम बताइए।')
    } catch (failure) {
      setError((failure as Error).message)
    }
  }
  async function end(clearDraft = false): Promise<boolean> {
    if (ending.current) return ending.current
    const operation = (async () => {
      const value = active.current
      if (!value) return true
      setBusy(true)
      voiceSaveIntent.current.clear()
      if (voiceSaveTimeout.current) clearTimeout(voiceSaveTimeout.current)
      setSaveStatus('')
      if (listenRetry.current) clearTimeout(listenRetry.current)
      recorder.current?.cancel()
      recorder.current = null
      setRecording(false)
      rtcAbort.current?.abort()
      audioAbort.current?.abort()
      turnAbort.current?.abort()
      playback.current?.()
      playing.current = false
      setSpeaking(false)
      mutedRef.current = true
      await rtc.current?.leave()
      rtc.current = null
      let stopError: Error | null = null
      try {
        await draftFlush
          .current?.()
          .catch(() =>
            setNotice('ड्राफ्ट के कुछ बदलाव अभी सुरक्षित नहीं हुए। लिखे बदलाव जाँचें और दोबारा सेव करें।'),
          )
        await shopAPI('/app-api/voice/session/metrics', {
          sessionId: value.sessionId,
          startup,
          firstTranscript,
          firstAudio,
          responseTime,
          reconnects,
          interrupts,
        }).catch(() => {})
        await shopAPI('/app-api/voice/session/stop', {
          sessionId: value.sessionId,
          preserveDraft: !clearDraft,
        })
      } catch (error) {
        stopError = error as Error
      }
      epoch.current++
      setMicrophone('Stopped')
      setClientConnected(false)
      setAgent(false)
      setSpeaking(false)
      if (stopError) {
        setError(stopError.message)
        setNotice('Microphone disconnected. Agora stop is pending; retry End session.')
        setStatus('Disconnected · Agora stop pending')
        setBusy(false)
        return false
      }
      active.current = null
      setSession(null)
      if (clearDraft) {
        draftRef.current = null
        setDraft(null)
      }
      if (clearDraft) setReview(false)
      setMuted(false)
      setProcessing(false)
      setToolExecuting(false)
      setTransportReconnecting(false)
      setError('')
      setStatus('Disconnected')
      setBusy(false)
      return true
    })()
    ending.current = operation
    try {
      return await operation
    } finally {
      ending.current = null
      if (alive.current) setBusy(false)
    }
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
  async function persistDraftEdit(
    edits: Record<string, unknown>,
    revision: number,
  ): Promise<Draft> {
    const id = active.current?.sessionId || lastSessionId.current
    if (!id) throw new Error('ड्राफ्ट उपलब्ध नहीं है। पेज फिर खोलें।')
    const result = await shopAPI(
      '/app-api/voice/conversation/draft',
      { sessionId: id, revision, edits },
      'PATCH',
      AbortSignal.timeout(10000),
    )
    if ((active.current?.sessionId || lastSessionId.current) !== id || !presentResult(result))
      throw new Error('नया ड्राफ्ट आ गया है। आपके लिखे बदलाव सुरक्षित हैं; समीक्षा करें।')
    return result.draft
  }
  const markDraftPending = (pending: boolean) => {
    typedDraftPending.current = pending
    if (pending) {
      voiceSaveIntent.current.clear()
      setSaveStatus('')
    }
  }
  async function confirmReviewed(edits: Record<string, unknown> | undefined, revision?: number) {
    const latest = draftRef.current
    if (latest) await confirm('हाँ', edits, { ...latest, revision: revision || latest.revision })
  }
  async function confirm(
    confirmation = 'हाँ',
    edits?: Record<string, unknown>,
    latest = draftRef.current,
  ) {
    const value =
      active.current ||
      (lastSessionId.current && latest
        ? ({ sessionId: lastSessionId.current, engine, mode, expiresAt: '' } as Session)
        : null)
    if (!value || !latest) {
      if (edits) throw new Error('बातचीत बंद है। ड्राफ्ट रद्द करके नई बातचीत शुरू करें।')
      return
    }
    if (confirming.current) return
    if (latest.missing.length && edits === undefined) {
      const message = incompleteDraftMessage(latest)
      setError(message)
      append('assistant', message)
      if (value.engine === 'agora' && value.localToolFallback && !mutedRef.current) {
        void speakAgoraReceipt(value.sessionId, message).catch(() =>
          setNotice('बिल की बाकी जानकारी ऊपर दी गई है। आवाज़ का जवाब नहीं चल पाया।'),
        )
      }
      return
    }
    if (value.mode === 'test') {
      setNotice('Test mode never saves shop records.')
      return
    }
    confirming.current = true
    setSavingDraft(true)
    try {
      const current = await shopAPI(
        `/app-api/voice/session/status?sessionId=${value.sessionId}&remote=0`,
        undefined,
        'GET',
        AbortSignal.timeout(8000),
      )
      presentResult(current)
      if (current.toolExecuting)
        throw new Error('पिछला निर्देश पूरा हो रहा है। ड्राफ्ट सुरक्षित है; थोड़ी देर बाद फिर सेव करें।')
      if (
        (!current.draft || current.draft.revision !== latest.revision) &&
        current.lastConfirmed?.revision !== latest.revision
      )
        throw new Error('ड्राफ्ट बदल गया है। नवीनतम जानकारी जाँचकर फिर सेव करें।')
      pendingConfirmation.current = { sessionId: value.sessionId, revision: latest.revision }
      const result = await shopAPI(
        '/app-api/voice/conversation/confirm',
        {
          sessionId: value.sessionId,
          revision: latest.revision,
          confirmation,
          ...(edits ? { edits } : {}),
        },
        'POST',
        AbortSignal.timeout(15000),
      )
      presentResult(result)
      setReview(false)
      setError('')
      typedDraftPending.current = false
      voiceSaveIntent.current.clear()
      setSaveStatus('')
      pendingConfirmation.current = null
      const receipt = result.message || 'आपका बदलाव सेव हो गया है।'
      onRecordsChanged?.()
      append('assistant', receipt)
      setNotice(result.replayed ? 'Already saved; no duplicate was created.' : receipt)
      if (result.resource === 'bills' && typeof result.recordId === 'string') {
        if (embedded) {
          onBill?.(result.recordId)
          setStatus('बिल सेव हो गया। अगला काम बताइए।')
          if (value.engine === 'agora' && !mutedRef.current) {
            void speakAgoraReceipt(value.sessionId, receipt).catch(() =>
              setNotice('बिल सेव हो गया। आवाज़ का जवाब नहीं चल पाया।'),
            )
          } else if (value.engine === 'sarvam')
            void speak(receipt, value.sessionId, epoch.current).catch(() => {})
          return
        }
        const total = Number.isFinite(Number(result.total))
          ? Number(result.total)
          : calculateBillAmounts(
              (latest.data.items || []) as BillEditorValues['items'],
              Number(latest.data.discount || 0),
            ).total
        const customerName = String(result.customerName || latest.data.customerName || 'आपका')
        const finalReceipt = `हो गया! ${customerName} का बिल सफलतापूर्वक बन गया है। कुल राशि ${money(Math.max(0, total))} है।`
        append('assistant', finalReceipt)
        if (value.engine === 'agora') {
          onBill?.(result.recordId)
          void speakAgoraReceipt(value.sessionId, finalReceipt).catch(() =>
            setNotice('Saved. Agora speech is unavailable; the receipt remains visible.'),
          )
        } else {
          onBill?.(result.recordId)
          void speak(receipt, value.sessionId, epoch.current).catch(() =>
            setNotice('Saved. The text receipt is ready; speech playback failed.'),
          )
        }
        return
      }
      if (value.engine === 'agora')
        void speakAgoraReceipt(value.sessionId, receipt).catch(() =>
          setNotice('Saved. Agora speech is unavailable; the receipt remains visible.'),
        )
      if (value.engine === 'sarvam')
        void speak(receipt, value.sessionId, epoch.current).catch(() =>
          setNotice('Saved. The text receipt is ready; speech playback failed.'),
        )
    } catch (e) {
      setSaveStatus('')
      if (edits) throw e
      setError((e as Error).message)
    } finally {
      confirming.current = false
      setSavingDraft(false)
      if (active.current?.engine === 'sarvam' && !mutedRef.current) void listen()
    }
  }
  async function toggleMute() {
    if (!active.current || mutePending.current) return
    mutePending.current = true
    setMuting(true)
    const value = !mutedRef.current
    const sessionId = active.current.sessionId
    try {
      await rtc.current?.mute(value)
      if (active.current?.sessionId !== sessionId) return
      setMuted(value)
      mutedRef.current = value
      if (value) {
        interrupt()
        if (listenRetry.current) clearTimeout(listenRetry.current)
        recorder.current?.cancel()
        recorder.current = null
        setRecording(false)
      } else {
        rtc.current?.resumePlayback()
        if (active.current?.engine === 'sarvam') await listen()
      }
    } catch {
      setError('माइक की स्थिति नहीं बदल पाई। फिर कोशिश करें।')
    } finally {
      mutePending.current = false
      if (alive.current) setMuting(false)
    }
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
      while (urls.current.length > 4) URL.revokeObjectURL(urls.current.shift()!)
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
  const liveReady =
    session?.engine === 'sarvam'
      ? recording
      : Boolean(clientConnected && agent && microphone.startsWith('Allowed'))
  const liveStatus =
    busy && !session
      ? 'Session starting'
      : session?.engine === 'agora'
        ? conversationStatus({
            failed: Boolean(error),
            starting: false,
            reconnecting: transportReconnecting,
            connected: clientConnected,
            microphone: microphone.startsWith('Allowed'),
            agent,
            muted,
            speaking,
            processing,
            toolExecuting,
            draft,
          })
        : status
  const avatarState: AvatarState = error
    ? 'error'
    : session && muted
      ? 'idle'
      : completed
        ? 'completed'
        : speaking
          ? 'speaking'
          : busy
            ? 'thinking'
            : session && liveReady
              ? 'listening'
              : 'idle'
  const localUid = session?.uid || lastLocalUid.current
  const panelContent = conversationPanels(transcripts, localUid, messages)
  const shopkeeperTranscripts = panelContent.users
  const latestAgentTranscript = [...transcripts]
    .reverse()
    .find((item) => item.uid !== localUid && item.status === 1)?.text
  const latestAssistantMessage = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant')?.text
  const navState = voiceControlState({
    active: Boolean(session),
    busy,
    stopping: Boolean(ending.current),
    failed: Boolean(error) && !busy && !liveReady && !transportReconnecting,
    connected: session?.engine === 'sarvam' ? Boolean(session) : clientConnected,
    microphone:
      session?.engine === 'sarvam' ? recording || muted : microphone.startsWith('Allowed'),
    agent: session?.engine === 'sarvam' ? Boolean(session) : agent,
    muted,
    speaking,
    processing,
    toolExecuting,
    reconnecting: transportReconnecting,
  })
  const controlActions = useRef({ primary: () => {}, mute: () => {}, end: () => {} })
  controlActions.current = {
    primary: () => {
      if (active.current && navState.phase === 'failed') void retryVoice()
      else if (active.current) void toggleMute()
      else void start(engine, undefined, recoverSessionId || undefined)
    },
    mute: () => {
      void toggleMute()
    },
    end: () => {
      void end(false).catch((failure) => setError((failure as Error).message))
    },
  }
  useEffect(() => {
    if (!embedded || !onControlsChange) return
    onControlsChange({
      ...navState,
      disabled:
        busy ||
        muting ||
        (!session && (!engines || (!recoverSessionId && (issues.length > 0 || usageLimited)))),
      active: Boolean(session),
      muted,
      muting,
      muteDisabled: !session || busy || muting || (!clientConnected && session.engine === 'agora'),
      endDisabled: !session || busy || muting,
      label:
        navState.phase === 'failed'
          ? 'Retry voice assistant'
          : session
            ? muted
              ? 'Unmute conversation'
              : 'Mute conversation'
            : error
              ? 'Retry voice assistant'
              : 'Start voice assistant',
      primary: () => controlActions.current.primary(),
      mute: () => controlActions.current.mute(),
      end: () => controlActions.current.end(),
    })
  }, [
    embedded,
    onControlsChange,
    busy,
    muting,
    session,
    muted,
    engines,
    recoverSessionId,
    issues.length,
    usageLimited,
    error,
    clientConnected,
    navState.phase,
    navState.status,
    navState.loading,
  ])
  useEffect(() => () => onControlsChange?.(null), [onControlsChange])
  const displayedReply =
    assistantReply || panelContent.response || latestAgentTranscript || latestAssistantMessage
  const billState = billingWorkflowState({
    failed: Boolean(error),
    saving: confirming.current,
    validating: toolExecuting,
    processing,
    draft,
    saved: Boolean(lastAutomaticSave.current),
    listening: liveReady && !muted,
  })
  if (embedded && !visible) return null
  if (embedded) {
    const displayedDraft = draft
    return (
      <main className="voice-reference-screen" data-billing-state={billState}>
        <h1 className="sr-only">Live AI Voice</h1>
        <div className="voice-reference-grid">
          <section className="voice-assistant-column" aria-label="Dukaan AI voice assistant">
            <div className="voice-avatar-stage">
              <AIAvatar state={avatarState} />
              <h2
                aria-live="polite"
                aria-atomic="true"
                className={displayedReply ? 'text-base! font-medium! leading-relaxed!' : undefined}
              >
                {displayedReply ||
                  (language === 'hi'
                    ? 'नमस्ते! आज किसका बिल बनाना है?'
                    : language === 'hinglish'
                      ? 'Namaste! Aaj kiska bill banana hai?'
                      : 'Hello! Who are we making a bill for today?')}
              </h2>
            </div>
            <LiveTranscript
              items={shopkeeperTranscripts}
              localUid={localUid}
              listening={liveReady && !muted}
              paused={muted}
              compact
            />
          </section>
          {displayedDraft &&
          (displayedDraft.resource !== 'bills' ||
            ['update', 'cancel_bill'].includes(displayedDraft.operation || '')) ? (
            <aside className="voice-bill-panel" aria-label="Review shop changes">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-bold">
                  {
                    {
                      customers: 'ग्राहक की जानकारी',
                      products: 'सामान की जानकारी',
                      expenses: 'खर्च दर्ज करें',
                      payments: 'भुगतान दर्ज करें',
                      'inventory-movements': 'स्टॉक में बदलाव',
                      bills: 'बिल की जानकारी बदलें',
                    }[displayedDraft.resource]
                  }
                </h2>
                <button
                  type="button"
                  className="min-h-10 px-2 text-xs text-red-600"
                  onClick={() => void cancelDraftTask()}
                >
                  ड्राफ्ट रद्द करें
                </button>
              </div>
              <p className="mb-4 text-xs text-slate-600">{displayedDraft.summary}</p>
              <DraftReview
                draft={displayedDraft}
                test={mode === 'test'}
                disabled={savingDraft || (!session && !lastSessionId.current)}
                onDraftSave={persistDraftEdit}
                onDraftPending={markDraftPending}
                onDraftFlushReady={registerDraftFlush}
                onConfirm={confirmReviewed}
              />
            </aside>
          ) : (
            <VoiceBillPanel
              draft={displayedDraft}
              sessionId={session?.sessionId}
              active={Boolean(session)}
              busy={busy || savingDraft}
              canSave={!savingDraft && Boolean(session || (draft && lastSessionId.current))}
              onCancel={() => void cancelDraftTask()}
              onDraftSave={persistDraftEdit}
              onDraftPending={markDraftPending}
              onDraftFlushReady={registerDraftFlush}
              onSave={(values, revision) =>
                confirmReviewed(values as unknown as Record<string, unknown> | undefined, revision)
              }
            />
          )}
          <section
            className="col-span-full flex min-w-0 flex-col items-center gap-3"
            aria-label="Voice controls"
          >
            {saveStatus && (
              <p
                role="status"
                className="max-w-xl rounded-xl border border-green-100 bg-white p-3 text-sm text-slate-700"
              >
                {saveStatus}
              </p>
            )}
            {!session && recoverSessionId && (
              <SessionRecoveryNotice
                busy={busy}
                onReconnect={() => void start(engine, undefined, recoverSessionId)}
                onClose={() => void closePreviousSession()}
              />
            )}
            {error && (
              <div className="voice-error-message max-w-xl" role="alert">
                <span>
                  {usageLimited && <b className="mb-1 block">Subscription allowance reached</b>}
                  {error}
                </span>
                <button
                  type="button"
                  onClick={usageLimited ? () => setPlanOpen(true) : () => void retryVoice()}
                >
                  {usageLimited ? 'View plan' : 'Retry'}
                </button>
              </div>
            )}
            {issues.length > 0 && (
              <div className="voice-setup-message">
                <span>Voice assistant setup needs attention.</span>
                <a href="/superadmin" target="_blank" rel="noreferrer">
                  Ask administrator
                </a>
                <button type="button" onClick={() => void refresh()}>
                  Refresh
                </button>
              </div>
            )}
            <div className="flex justify-center">
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full border border-white bg-white text-slate-600 shadow-md disabled:opacity-40"
                aria-label="Type a bill manually"
                title={
                  session || draft ? 'Finish the current voice task first' : 'Type a bill manually'
                }
                onClick={() => setManualBill(true)}
                disabled={busy || Boolean(session) || Boolean(draft)}
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <rect x="2" y="5" width="20" height="14" rx="3" />
                  <path d="M5 9h2m3 0h1m3 0h1m3 0h1M5 12h2m3 0h1m3 0h1m3 0h1M7 15h10" />
                </svg>
              </button>
            </div>
            {!session && (
              <p className="text-center text-xs text-slate-500">
                Use the Voice button in the bottom bar to start.
              </p>
            )}
            <div className="text-center text-xs text-slate-500" role="status">
              {busy
                ? liveStatus
                : session
                  ? muted
                    ? 'Microphone paused'
                    : liveStatus
                  : completed
                    ? 'Bill completed'
                    : engines
                      ? 'Ready'
                      : 'Connecting to your shop…'}
            </div>
          </section>
        </div>
        {deliveryBillId && (
          <InvoiceDeliveryReview
            key={deliveryBillId}
            billId={deliveryBillId}
            onClose={() => setDeliveryBillId(null)}
          />
        )}
        {manualBill && (
          <Modal title="बिल बनाना" close={() => setManualBill(false)}>
            <BillEditor
              onSaved={(id) => {
                setManualBill(false)
                onBill?.(id)
              }}
            />
          </Modal>
        )}
        {planOpen && (
          <Modal
            title="Your plan and usage"
            close={() => {
              setPlanOpen(false)
              void refresh()
            }}
          >
            <ShopAccount />
          </Modal>
        )}
      </main>
    )
  }
  return (
    <div className={embedded ? 'voice-live-embedded' : 'app-shell'} data-billing-state={billState}>
      <div className={embedded ? 'voice-live-inner' : 'app'}>
        {!embedded && (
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
        )}
        <main className={embedded ? 'content voice-live-content space-y-4' : 'content space-y-5'}>
          {deliveryBillId && (
            <InvoiceDeliveryReview
              key={deliveryBillId}
              billId={deliveryBillId}
              onClose={() => setDeliveryBillId(null)}
            />
          )}
          {embedded && (
            <section className="voice-assistant-card" aria-label="Dukaan AI voice assistant">
              <AIAvatar state={avatarState} />
              <div className="voice-assistant-copy">
                <span>{session ? 'YOUR SHOP ASSISTANT' : 'DUKAAN DOST AI'}</span>
                <h2>
                  {speaking
                    ? 'Dukaan AI aapko jawab de raha hai'
                    : completed
                      ? 'Bill save ho gaya.'
                      : session
                        ? 'Aap boliye. Main sun raha hoon.'
                        : 'Aap boliye. Dukaan AI sune.'}
                </h2>
                <p>Hindi · Hinglish · English</p>
              </div>
            </section>
          )}
          {!embedded && (
            <section className="rounded-3xl border border-green-100 bg-[#f0faf4] p-5">
              <h2 className="text-lg font-extrabold">Aap boliye. Dukaan AI sune.</h2>
              <p className="mt-2 text-xs leading-6 text-[var(--muted)]">
                Sarvam and Agora use independent voice pipelines. Test mode never saves shop
                records.
              </p>
            </section>
          )}
          {!embedded && <ErrorBox error={error} retry={() => void retryVoice()} />}
          {!embedded && !session && recoverSessionId && (
            <SessionRecoveryNotice
              busy={busy}
              onReconnect={() => void start(engine, undefined, recoverSessionId)}
              onClose={() => void closePreviousSession()}
            />
          )}
          {notice && !embedded && (
            <p role="status" className="rounded-xl border bg-white p-4 text-xs leading-6">
              {notice}
            </p>
          )}
          {saveStatus && !embedded && (
            <p role="status" className="rounded-xl border bg-white p-4 text-sm leading-6">
              {saveStatus}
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
              {!embedded && (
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
                            : 'Agora ARES → managed LLM → configured TTS'}
                        </small>
                      </button>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-zinc-500">
                    Switching safely ends the previous session. Conversations and credentials are
                    never transferred.
                  </p>
                </section>
              )}
              {issues.length > 0 && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs leading-6 text-amber-900">
                  <b>
                    {embedded ? 'Voice assistant is not ready yet' : `Complete ${engine} setup`}
                  </b>
                  {!embedded && (
                    <ul className="list-disc pl-5">
                      {issues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  )}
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
              {!embedded && (
                <fieldset
                  disabled={busy || Boolean(session)}
                  className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2"
                >
                  {!embedded && (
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
                  )}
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
                      <p className="text-xs leading-6 text-zinc-500">
                        Agora ARES · {agora.llmModel} · Murf {agora.ttsModel}. Speech recognition
                        and the LLM use Agora-managed services; Hindi speech uses your Murf
                        integration.
                      </p>
                    </>
                  )}
                </fieldset>
              )}
              {embedded && (
                <section className="voice-workspace-controls" aria-label="Voice controls">
                  <div className="voice-primary-controls">
                    <button
                      type="button"
                      className={`voice-microphone ${session ? 'is-active' : ''}`}
                      disabled={busy || (!session && issues.length > 0)}
                      onClick={session ? () => void toggleMute() : () => void start()}
                      aria-label={
                        session
                          ? muted
                            ? 'Resume microphone'
                            : 'Mute microphone'
                          : 'Start voice assistant'
                      }
                    >
                      <Icon name="mic" size={25} />
                    </button>
                    <span>
                      {busy
                        ? 'Connecting…'
                        : session
                          ? muted
                            ? 'Microphone paused'
                            : 'Tap to mute'
                          : 'Tap to speak'}
                    </span>
                    {session && (
                      <button
                        type="button"
                        className="voice-end-button"
                        onClick={() =>
                          void (draft?.resource === 'bills' ? cancelBillingTask() : end())
                        }
                        disabled={busy}
                      >
                        {draft?.resource === 'bills' ? 'Cancel bill' : 'End'}
                      </button>
                    )}
                  </div>
                  <LiveTranscript
                    items={transcripts}
                    localUid={session?.uid || lastLocalUid.current}
                    listening={Boolean(session && !muted)}
                  />
                  <div className="voice-language-row">
                    <label htmlFor="shop-voice-language">Language</label>
                    <select
                      id="shop-voice-language"
                      value={language}
                      disabled={Boolean(session) || busy}
                      onChange={(event) =>
                        setLanguage(event.target.value as 'hi' | 'hinglish' | 'en')
                      }
                    >
                      <option value="hi">Hindi</option>
                      <option value="hinglish">Hinglish</option>
                      <option value="en">English</option>
                    </select>
                  </div>
                  <p
                    className={`voice-session-status ${avatarState === 'error' ? 'has-error' : ''}`}
                    role="status"
                  >
                    {error || status}
                  </p>
                </section>
              )}
              {!embedded && (
                <section className="space-y-4 rounded-2xl border bg-white p-5">
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={button}
                      disabled={busy || Boolean(session) || issues.length > 0}
                      onClick={() => void start()}
                    >
                      <Icon name="mic" size={18} />
                      {busy
                        ? 'Please wait…'
                        : embedded
                          ? 'Start Hindi voice assistant'
                          : 'Start conversation'}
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
                    {liveStatus}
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
                    Timings are observed in this browser. Account access and agent status alone do
                    not prove audible playback. Stop local audio does not cancel the remote Agora
                    turn.
                  </p>
                </section>
              )}
              {!embedded && (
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
              )}
              {!embedded && (
                <section className="rounded-2xl border bg-white p-5">
                  <h2 className="font-extrabold">Hindi engine comparison</h2>
                  <p className="mt-1 text-xs leading-6 text-zinc-500">
                    Use the same sentence to compare accent, rupees, clarity and response speed.
                    Only real provider audio is played.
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
                            {sample.voice} · {Math.round(sample.latency)} ms download ·{' '}
                            {sample.text}
                          </p>
                          <audio className="mt-2 w-full" controls src={sample.url} />
                        </div>
                      ))}
                    </div>
                    <div className="rounded-2xl border border-zinc-200 p-4">
                      <h3 className="font-bold">Agora sample</h3>
                      <p className="my-2 text-xs">
                        Agora ARES + Murf {agora.ttsModel}. The agent speaks this greeting in its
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
              )}
            </>
          )}
          {review && draft && (
            <Modal
              title={embedded && draft.resource === 'bills' ? 'Create bill' : 'Review voice draft'}
              close={() => {
                dismissedRevision.current = draft.revision
                setReview(false)
              }}
            >
              {embedded && draft.resource === 'bills' ? (
                <div className="space-y-4">
                  <p className="rounded-xl bg-emerald-50 p-3 text-xs leading-5" role="status">
                    {draft.summary}
                  </p>
                  <BillEditor
                    key={`${session?.sessionId || 'voice'}:${draft.revision}`}
                    initialItems={
                      draft.data.items as Parameters<typeof BillEditor>[0]['initialItems']
                    }
                    initialCustomer={String(draft.data.customerName || '')}
                    initialCustomerId={
                      draft.data.customer
                        ? String(
                            typeof draft.data.customer === 'object'
                              ? (draft.data.customer as { id?: string }).id || ''
                              : draft.data.customer,
                          )
                        : ''
                    }
                    initialCustomerDetails={
                      draft.data.customerDetails as BillEditorValues['customerDetails']
                    }
                    initialDiscount={Number(draft.data.discount || 0)}
                    initialPaymentMethod={String(draft.data.paymentMethod || 'cash')}
                    initialPaymentStatus={String(draft.data.paymentStatus || 'due')}
                    onVoiceSubmit={async (values: BillEditorValues) => {
                      if (active.current) await confirm('हाँ', values, draft)
                      else {
                        const result = await shopAPI('/app-api/data/bills', values)
                        if (lastSessionId.current)
                          await shopAPI('/app-api/voice/session/stop', {
                            sessionId: lastSessionId.current,
                            preserveDraft: false,
                          }).catch(() => {})
                        onBill?.(result.doc.id)
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="w-full rounded-xl border border-red-200 px-4 py-3 text-sm font-bold text-red-700"
                    disabled={busy}
                    onClick={() => void cancelBillingTask()}
                  >
                    Cancel billing task
                  </button>
                </div>
              ) : (
                <DraftReview
                  draft={draft}
                  test={session?.mode === 'test'}
                  onDraftSave={persistDraftEdit}
                  onDraftPending={markDraftPending}
                  onDraftFlushReady={registerDraftFlush}
                  onConfirm={confirmReviewed}
                />
              )}
            </Modal>
          )}
        </main>
      </div>
    </div>
  )
}
