'use client'
import { useEffect, useRef, useState } from 'react'
import type { Product, Customer, Bill } from '@/payload-types'
import { Icon } from './ShopIcon'
import { commandExamples } from '@/lib/basic-commands'
import { voiceLanguages } from '@/lib/speech-language'
import { productKey } from '@/lib/voice-products'
import { RecordingSilenceGate } from '@/lib/voice-recording'
import type { VoiceIntent } from '@/lib/voice-contract'
import { money, periodRange, quantityInUnit } from '@/lib/shop-utils'
import { shopAPI, useAll, input, button, ErrorBox, Modal } from './client'
import { BillEditor, type BillDraftItem } from './InvoiceModules'
import { RecordEditor, StockAdjustment, PaymentForm } from './BusinessModules'
type Service = { ready: boolean; provider?: string; issue?: string; basicAvailable?: boolean }
function VoicePayment({
  customer,
  amount,
  onSaved,
}: {
  customer: Customer
  amount?: number
  onSaved: () => void
}) {
  const [bills, setBills] = useState<Bill[]>([]),
    [error, setError] = useState('')
  useEffect(() => {
    shopAPI(`/app-api/customers/${customer.id}/ledger`)
      .then((result) => setBills(result.bills))
      .catch((error) => setError(error.message))
  }, [customer.id])
  return (
    <>
      <ErrorBox error={error} />
      <PaymentForm customer={customer} bills={bills} initialAmount={amount} onSaved={onSaved} />
    </>
  )
}
export default function VoiceModule({
  header,
  onBill,
}: {
  header: React.ReactNode
  onBill: (id: string) => void
}) {
  const [state, setState] = useState<'idle' | 'requesting' | 'listening' | 'processing' | 'done'>(
      'idle',
    ),
    [stage, setStage] = useState(''),
    [basic, setBasic] = useState(false),
    [review, setReview] = useState(false),
    [text, setText] = useState(''),
    [transcript, setTranscript] = useState(''),
    [intent, setIntent] = useState<VoiceIntent | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [seconds, setSeconds] = useState(0),
    [services, setServices] = useState<Record<string, Service> | null>(null),
    [reply, setReply] = useState(''),
    [stocks, setStocks] = useState<Product[]>([]),
    [selected, setSelected] = useState(''),
    [version, setVersion] = useState(0)
  const [preference, setPreference] = useState('hinglish')
  const { recognition: language, playback: playbackLanguage } = voiceLanguages(preference)
  const products = useAll('products'),
    customers = useAll('customers'),
    stop = useRef<(() => void) | null>(null),
    alive = useRef(true),
    abort = useRef<AbortController | null>(null),
    playing = useRef<HTMLAudioElement | null>(null)
  const playbackURL = useRef<string | null>(null)
  function releasePlayback() {
    playing.current?.pause()
    if (playing.current) {
      playing.current.onended = null
      playing.current.onerror = null
      playing.current.removeAttribute('src')
      playing.current.load()
    }
    playing.current = null
    if (playbackURL.current) URL.revokeObjectURL(playbackURL.current)
    playbackURL.current = null
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      stop.current?.()
      abort.current?.abort()
      releasePlayback()
      window.speechSynthesis?.cancel()
    }
  }, [])
  useEffect(() => {
    let active = true
    shopAPI('/app-api/ai/status')
      .then((result) => {
        if (active) {
          setServices(result.services)
          setPreference(result.language || 'hinglish')
        }
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
    return () => {
      active = false
    }
  }, [version])
  async function timed(path: string, init: RequestInit = {}) {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const timer = setTimeout(() => controller.abort(), 45000)
    try {
      const response = await fetch(path, { ...init, signal: controller.signal, cache: 'no-store' })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error?.message || 'Voice service failed.')
      }
      return response
    } finally {
      clearTimeout(timer)
    }
  }
  async function speak(message: string) {
    if (localStorage.getItem('dukaan-spoken-replies') === 'false') return
    setNotice('')
    releasePlayback()
    try {
      if (services?.tts?.ready) {
        const response = await timed('/app-api/ai/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message, language: playbackLanguage }),
        })
        const fallback = response.headers.get('X-Dukaan-Voice-Fallback')
        if (fallback && alive.current) {
          const provider = fallback.split('->')[1]
          const labels: Record<string, string> = {
            sarvam: 'Sarvam AI',
            openai: 'OpenAI',
            google: 'Google Text-to-Speech',
          }
          setNotice(
            `Murf was unavailable, so this reply used the configured ${labels[provider] || 'fallback'} voice.`,
          )
        }
        const url = URL.createObjectURL(await response.blob()),
          audio = new Audio(url)
        playing.current = audio
        playbackURL.current = url
        audio.onended = releasePlayback
        audio.onerror = releasePlayback
        await audio.play()
      } else if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(message)
        utterance.lang = /[\u0900-\u097f]/.test(message) ? 'hi-IN' : 'en-IN'
        window.speechSynthesis.speak(utterance)
      }
    } catch {
      releasePlayback()
      if (alive.current)
        setError(
          'The text response is ready, but spoken playback failed. Check your sound or retry Play response.',
        )
    }
  }
  async function understand(command: string) {
    if (!command.trim()) {
      setState('idle')
      setError('I didn’t hear any words. Please try again.')
      return
    }
    if (!services?.llm?.ready && !services?.llm?.basicAvailable) {
      setError(
        services?.llm?.issue ||
          'AI understanding is not configured. Contact your platform administrator.',
      )
      return
    }
    releasePlayback()
    window.speechSynthesis?.cancel()
    setStocks([])
    setState('processing')
    setStage('Understanding your command…')
    setError('')
    setReply('')
    setIntent(null)
    setTranscript(command)
    try {
      const response = await timed('/app-api/ai/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: command }),
        }),
        data = await response.json()
      if (!alive.current) return
      setBasic(data.mode === 'basic')
      const value = data.intent as VoiceIntent
      setIntent(value)
      setReview(value.requiresConfirmation)
      let message = 'Your draft is ready. Review the details before confirming.'
      if (value.intent === 'query_report') {
        const range = periodRange(value.reportPeriod)
        if (value.previousDay) {
          const midnight = new Date(periodRange('Day').from).getTime()
          range.from = new Date(midnight - 86400000).toISOString()
          range.to = new Date(midnight - 1).toISOString()
        }
        const report = await shopAPI(
          `/app-api/reports/summary?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
        )
        message = `${value.previousDay ? 'Yesterday’s' : value.reportPeriod === 'Day' ? 'Today’s' : `This ${value.reportPeriod.toLowerCase()}’s`} sales are ${money(report.sales)} across ${report.billCount} bills. Recorded expenses are ${money(report.expenses)}.`
      }
      if (value.intent === 'query_stock') {
        const name = value.items[0]?.name || ''
        if (!name) message = 'Please name the product, or search it in Stock.'
        else {
          const local = products.records.filter(
            (product) =>
              product.active &&
              (productKey(product.name).includes(productKey(name)) ||
                productKey(product.sku) === productKey(name)),
          )
          const result = local.length
            ? { docs: local }
            : await shopAPI(`/app-api/data/products?search=${encodeURIComponent(name)}&limit=100`)
          setStocks(result.docs)
          message = result.docs.length
            ? result.docs
                .map((product: Product) => `${product.name}: ${product.stock} ${product.unit}`)
                .join('. ')
            : 'No matching product was found.'
        }
      }
      if (value.intent === 'unknown')
        message =
          value.notes || 'Try asking about sales, stock, a bill, expense or customer payment.'
      const name = value.customer?.name?.trim().toLowerCase(),
        matches = customers.records.filter(
          (customer) => customer.name.trim().toLowerCase() === name,
        )
      const stockMatches =
        value.intent === 'adjust_stock'
          ? products.records.filter(
              (product) =>
                product.active &&
                productKey(product.name) === productKey(value.items[0]?.name || ''),
            )
          : []
      setSelected(
        value.intent === 'adjust_stock'
          ? stockMatches.length === 1
            ? stockMatches[0].id
            : ''
          : matches.length === 1
            ? matches[0].id
            : '',
      )
      setReply(message)
      setState('done')
      void speak(message)
    } catch (error) {
      if (alive.current) {
        setError(
          (error as Error).name === 'AbortError'
            ? 'The voice service timed out. Please retry.'
            : error instanceof Error
              ? error.message
              : 'Voice request failed.',
        )
        setState('idle')
      }
    }
  }
  async function processAudio(audio: Blob) {
    setState('processing')
    setStage('Transcribing your recording…')
    setError('')
    try {
      if (!audio.size) throw new Error('No audio was recorded. Check your microphone.')
      const data = new FormData()
      data.set('audio', audio, 'command')
      data.set('language', language)
      const response = await timed('/app-api/ai/transcribe', { method: 'POST', body: data }),
        result = await response.json()
      if (typeof result.transcript !== 'string' || !result.transcript.trim())
        throw new Error(
          'No words were detected. Please try again a little closer to the microphone.',
        )
      if (alive.current) await understand(result.transcript)
    } catch (error) {
      if (alive.current) {
        setError(
          (error as Error).name === 'AbortError'
            ? 'Speech recognition timed out. Please retry.'
            : error instanceof Error
              ? error.message
              : 'Speech recognition failed.',
        )
        setState('idle')
      }
    }
  }
  async function start() {
    if (state === 'listening') {
      stop.current?.()
      return
    }
    if (state === 'requesting' || state === 'processing') return
    playing.current?.pause()
    window.speechSynthesis?.cancel()
    setError('')
    setIntent(null)
    setReply('')
    if (!services?.stt?.ready || (!services.llm?.ready && !services.llm?.basicAvailable)) {
      setError(
        services?.stt?.issue ||
          services?.llm?.issue ||
          'Voice services are not ready. Retry the service check.',
      )
      return
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
        throw new Error(
          'Microphone recording needs a supported browser on HTTPS or localhost. You can type a command below.',
        )
      setState('requesting')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((type) =>
          MediaRecorder.isTypeSupported(type),
        ),
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream),
        chunks: Blob[] = []
      let stopped = false,
        frame = 0,
        context: AudioContext | undefined,
        lastSecond = -1
      let limitTimer: ReturnType<typeof setTimeout>
      const began = performance.now(),
        gate = new RecordingSilenceGate(began)
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      const finish = (silent = false) => {
        if (stopped) return
        stopped = true
        cancelAnimationFrame(frame)
        clearTimeout(limitTimer)
        stop.current = null
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop())
          void context?.close()
          if (!alive.current) return
          if (silent) {
            setError('No speech was detected. Check the microphone and try again.')
            setState('idle')
          } else void processAudio(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
        }
        if (recorder.state !== 'inactive') recorder.stop()
      }
      stop.current = () => finish()
      recorder.onerror = () => {
        finish(true)
      }
      limitTimer = setTimeout(() => finish(), 45000)
      recorder.start(250)
      setState('listening')
      setSeconds(0)
      setTranscript('')
      try {
        context = new AudioContext()
        await context.resume()
        const analyser = context.createAnalyser()
        analyser.fftSize = 2048
        context.createMediaStreamSource(stream).connect(analyser)
        const buffer = new Float32Array(analyser.fftSize)
        const tick = () => {
          if (stopped) return
          analyser.getFloatTimeDomainData(buffer)
          const rms = Math.sqrt(
              buffer.reduce((sum, value) => sum + value * value, 0) / buffer.length,
            ),
            now = performance.now(),
            elapsed = Math.floor((now - began) / 1000)
          if (elapsed !== lastSecond && alive.current) {
            lastSecond = elapsed
            setSeconds(elapsed)
          }
          const decision = gate.observe(rms, now)
          if (decision === 'finish') {
            finish()
            return
          }
          if (decision === 'no_speech') {
            finish(true)
            return
          }
          frame = requestAnimationFrame(tick)
        }
        frame = requestAnimationFrame(tick)
      } catch {
        const timer = setTimeout(() => finish(), 30000)
        recorder.addEventListener('stop', () => clearTimeout(timer), { once: true })
      }
    } catch (error) {
      setState('idle')
      setError(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone permission is blocked. Allow the microphone in your browser’s site settings, then try again.'
          : error instanceof DOMException && error.name === 'NotFoundError'
            ? 'No microphone was found. Connect one, or type your command below.'
            : error instanceof Error
              ? error.message
              : 'Microphone access was denied.',
      )
    }
  }
  const normalized = productKey,
    draft: BillDraftItem[] =
      intent?.items.map((item) => {
        const matches = products.records.filter(
            (product) =>
              normalized(product.name) === normalized(item.name) ||
              normalized(product.sku) === normalized(item.name),
          ),
          matched = matches.length === 1 && matches[0].active ? matches[0] : null,
          converted = matched ? quantityInUnit(item.quantity, item.unit, matched.unit) : null,
          product = converted !== null ? matched : null
        return {
          product: product?.id,
          name: product?.name || item.name,
          quantity: product ? converted! : (item.quantity ?? ''),
          unit: product?.unit || item.unit,
          unitPrice:
            product && item.unit !== product.unit
              ? product.salePrice
              : (item.unitPrice ?? product?.salePrice ?? ''),
        }
      }) || []
  return (
    <div className="voice-page">
      {header}
      <main className="content">
        <a
          href="/voice-test"
          className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-green-100 bg-white px-4 py-3 text-xs text-[var(--green-dark)]"
        >
          <span>
            <b>Real-time Hindi voice</b>
            <small className="mt-1 block text-[10px] text-[var(--muted)]">
              Sarvam AI or Agora · independent voice engines and shop drafts
            </small>
          </span>
          <Icon name="arrow" size={18} />
        </a>
        <section className="voice-content" aria-busy={state === 'processing'}>
          <span className="ai-badge">
            <Icon name="spark" size={13} /> Voice assistant
          </span>
          <h2 aria-live="polite">
            {state === 'listening'
              ? 'Sun raha hoon…'
              : state === 'requesting'
                ? 'Getting your microphone…'
                : state === 'processing'
                  ? 'Ek pal…'
                  : state === 'done'
                    ? 'Aur kya madad karoon?'
                    : 'Aaj kya karna hai?'}
          </h2>
          <p>
            {state === 'listening'
              ? 'Aap bolte rahiye'
              : state === 'processing'
                ? stage
                : 'Aap boliye, Dukaan AI sun raha hai'}
          </p>
          <div className={`waveform ${state}`} aria-hidden="true">
            {Array.from({ length: 27 }, (_, index) => (
              <i key={index} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => void start()}
            disabled={state === 'processing' || state === 'requesting' || !services}
            className={`main-mic ${state} disabled:opacity-50`}
            aria-label={state === 'listening' ? 'Stop recording' : 'Start recording'}
          >
            <span>
              <Icon
                name={
                  state === 'listening'
                    ? 'pause'
                    : state === 'processing' || state === 'requesting'
                      ? 'spark'
                      : 'mic'
                }
                size={30}
              />
            </span>
          </button>
          <small className="mic-hint">
            {state === 'listening'
              ? `${seconds}s · tap to stop`
              : state === 'processing'
                ? 'Working on it…'
                : 'Tap to speak'}
          </small>
          <p className="!text-[10px]">Hindi · Hinglish · English</p>
        </section>
        <div className="mx-auto max-w-[520px] space-y-4 pb-3">
          {services && !services.stt?.ready && (
            <ErrorBox
              error={services.stt?.issue || 'Speech recognition is unavailable.'}
              retry={() => setVersion((value) => value + 1)}
            />
          )}
          <ErrorBox error={error} />
          {notice && (
            <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
              {notice}
            </p>
          )}
          {!transcript && state === 'idle' && (
            <div className="try-card !mt-0 !max-w-none">
              <small>TRY SAYING</small>
              <div className="grid gap-x-2 sm:grid-cols-2">
                {commandExamples.map((example) => (
                  <button
                    key={example.text}
                    type="button"
                    disabled={!services || state !== 'idle'}
                    onClick={() => {
                      setText(example.text)
                      void understand(example.text)
                    }}
                  >
                    <span>“{example.label}”</span>
                    <Icon name="arrow" size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void understand(text)
            }}
          >
            <label
              htmlFor="voice-command"
              className="mb-2 block text-[10px] font-bold text-[var(--muted)]"
            >
              Or type your command
            </label>
            <div className="flex items-center gap-2 rounded-2xl border bg-white p-1.5 shadow-sm focus-within:border-green-400 focus-within:ring-4 focus-within:ring-green-50">
              <input
                id="voice-command"
                className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none"
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={2000}
                placeholder="Ask about your shop…"
                disabled={state === 'processing' || state === 'listening' || state === 'requesting'}
              />
              <button
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--green)] text-white transition hover:bg-[var(--green-dark)] disabled:opacity-40"
                aria-label="Send command"
                disabled={
                  !services ||
                  !text.trim() ||
                  state === 'processing' ||
                  state === 'listening' ||
                  state === 'requesting'
                }
              >
                <Icon name="arrow" size={19} />
              </button>
            </div>
          </form>
          {services && (
            <details className="text-[10px] text-[var(--muted)]">
              <summary className="cursor-pointer text-center">
                {services.llm?.ready ? 'AI assistant connected' : 'Shop commands ready'} · Service
                details
              </summary>
              <div className="mt-3 rounded-xl bg-[#f1f6f3] p-3 leading-5">
                {services.llm?.ready
                  ? 'Your connected AI model interprets shop commands.'
                  : 'Shop commands support greetings, sales, stock, bills, expenses and customer payments. Open-ended conversation needs an AI model connected by your administrator.'}{' '}
                Recording stops after a pause, or at 45 seconds.
                <button
                  type="button"
                  className="ml-1 font-bold text-[var(--green-dark)] underline"
                  onClick={() => setVersion((value) => value + 1)}
                >
                  Refresh status
                </button>
              </div>
            </details>
          )}
          {transcript && (
            <section className="rounded-2xl border bg-white p-4 text-xs leading-6">
              <small className="font-bold text-zinc-400">YOU SAID</small>
              <p className="mt-2">{transcript}</p>
            </section>
          )}
          {reply && (
            <section
              role="status"
              className="rounded-2xl border border-green-100 bg-[#f1faf4] p-4 text-[13px] leading-6"
            >
              {basic && (
                <p className="mb-2 text-xs font-bold text-emerald-700">
                  Dukaan assistant · shop commands
                </p>
              )}
              <p>{reply}</p>
              <button
                className="mt-2 text-xs font-bold text-emerald-700"
                onClick={() => void speak(reply)}
              >
                Play response
              </button>
              {intent?.requiresConfirmation && (
                <button
                  className="ml-4 rounded-xl bg-[var(--green)] px-3 py-2 text-xs font-bold text-white"
                  onClick={() => setReview(true)}
                >
                  Review draft <span aria-hidden="true">→</span>
                </button>
              )}
            </section>
          )}
          {state === 'done' && review && intent?.intent === 'create_bill' && (
            <Modal title="Review and confirm bill" close={() => setReview(false)}>
              <BillEditor
                key={transcript}
                initialItems={draft}
                initialCustomer={intent.customer.name || undefined}
                onSaved={onBill}
              />
            </Modal>
          )}
          {state === 'done' && review && intent?.intent === 'add_expense' && (
            <Modal title="Review expense" close={() => setReview(false)}>
              <RecordEditor
                resource="expenses"
                initial={{
                  description: intent.notes || 'Voice expense',
                  amount: intent.amount ?? '',
                }}
                onSaved={() => {
                  setReply('Expense saved.')
                  setIntent(null)
                  void speak('Expense saved.')
                }}
              />
            </Modal>
          )}
          {state === 'done' && review && intent?.intent === 'record_payment' && (
            <Modal title="Review payment" close={() => setReview(false)}>
              <label className="text-sm font-bold">
                Choose customer
                <select
                  className={input}
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Select customer</option>
                  {customers.records.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <VoicePayment
                  customer={customers.records.find((customer) => customer.id === selected)!}
                  amount={intent.amount ?? undefined}
                  onSaved={() => {
                    setReply('Payment saved.')
                    setIntent(null)
                  }}
                />
              )}
            </Modal>
          )}
          {state === 'done' && review && intent?.intent === 'adjust_stock' && (
            <Modal title="Review stock change" close={() => setReview(false)}>
              <label className="text-sm font-bold">
                Choose product
                <select
                  className={input}
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Select product</option>
                  {products.records.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </select>
              </label>
              {selected && products.records.find((product) => product.id === selected) && (
                <StockAdjustment
                  key={selected}
                  product={products.records.find((product) => product.id === selected)!}
                  initialQuantity={(() => {
                    const item = intent.items[0],
                      product = products.records.find((product) => product.id === selected)
                    const value =
                      item && product
                        ? quantityInUnit(item.quantity, item.unit, product.unit)
                        : null
                    return typeof value === 'number' ? value : undefined
                  })()}
                  onSaved={() => {
                    setReply('Stock adjustment saved.')
                    products.refresh()
                    setIntent(null)
                  }}
                />
              )}
            </Modal>
          )}
          {intent?.intent === 'query_stock' &&
            stocks.map((product) => (
              <p key={product.id} className="rounded-xl border bg-white p-3 text-sm">
                {product.name}:{' '}
                <b>
                  {product.stock} {product.unit}
                </b>
              </p>
            ))}
          <ErrorBox error={products.error || customers.error} />
        </div>
      </main>
    </div>
  )
}
