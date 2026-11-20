'use client'

export default function SessionRecoveryNotice({
  busy,
  onReconnect,
  onClose,
}: {
  busy: boolean
  onReconnect: () => void
  onClose: () => void
}) {
  return (
    <section
      role="status"
      data-session-recovery
      className="w-full max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
    >
      <p className="mb-2">पिछली बातचीत अभी खुली है। उससे फिर जुड़ें या उसे बंद करके नई बातचीत शुरू करें।</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="min-h-10 rounded-lg bg-green-700 px-3 font-bold text-white disabled:opacity-50"
          disabled={busy}
          onClick={onReconnect}
        >
          फिर जुड़ें
        </button>
        <button
          type="button"
          className="min-h-10 rounded-lg border border-amber-300 bg-white px-3 font-bold disabled:opacity-50"
          disabled={busy}
          onClick={onClose}
        >
          पिछली बातचीत बंद करें
        </button>
      </div>
    </section>
  )
}
