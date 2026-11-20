import type { LiveTranscript as TranscriptItem } from './rtc-client'
import { Icon } from '../shop/ShopIcon'

export default function LiveTranscript({
  items,
  localUid,
  listening,
  compact = false,
  paused = false,
  inputMode = 'live',
}: {
  items: TranscriptItem[]
  localUid?: string
  listening: boolean
  compact?: boolean
  paused?: boolean
  inputMode?: 'live' | 'dictation'
}) {
  const recent = items.slice(-6)
  const latestCommand = [...items]
    .reverse()
    .find((item) => item.uid === localUid && item.status === 1)

  return (
    <section className="live-transcript" aria-live="polite" aria-relevant="additions text">
      <div className="live-transcript-heading">
        <span className="flex items-center gap-1.5">
          <Icon name={inputMode === 'dictation' ? 'edit' : 'mic'} size={15} />
          {compact ? 'आपकी बात' : 'Live Speech to Text'}
        </span>
        <span className={`transcript-activity ${listening ? 'is-active' : ''}`}>
          <span>
            {inputMode === 'dictation'
              ? 'Submitted text'
              : compact
                ? paused
                  ? 'माइक बंद'
                  : listening
                    ? 'सुन रहा हूँ…'
                    : 'तैयार'
                : listening
                  ? 'Listening…'
                  : 'Ready'}
          </span>
          {inputMode !== 'dictation' && (
            <span className="transcript-wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </span>
      </div>
      {compact ? (
        <p className="my-3 min-h-10 text-sm leading-relaxed text-slate-700">
          {recent.at(-1)?.text || <span className="text-slate-400">आपकी बात यहाँ दिखाई देगी…</span>}
        </p>
      ) : recent.length ? (
        <div className="live-transcript-lines">
          {recent.map((item, index) => {
            const isUser = item.uid === localUid
            return (
              <p
                className={`live-transcript-line ${isUser ? 'from-shopkeeper' : 'from-assistant'} ${item.status === 1 ? 'is-final' : 'is-interim'}`}
                key={`${item.uid}:${item.turn_id}:${index}`}
              >
                <b>{isUser ? 'You' : 'Dukaan AI'}</b>
                <span>{item.text}</span>
                {item.status !== 1 && <small>Listening…</small>}
              </p>
            )
          })}
        </div>
      ) : (
        <p className="live-transcript-empty">Tap the microphone and speak naturally.</p>
      )}
      {!compact && latestCommand && (
        <p className="last-recognized-command">
          <b>Last recognized command</b>
          <span>{latestCommand.text}</span>
        </p>
      )}
      {compact && inputMode !== 'dictation' && (
        <div
          className={`flex h-6 items-center justify-center gap-[3px] ${listening ? 'text-green-500' : 'text-green-200'}`}
          aria-hidden="true"
        >
          {[
            4, 7, 11, 6, 13, 9, 16, 11, 7, 15, 20, 13, 8, 14, 10, 6, 11, 18, 13, 7, 10, 5, 8, 4,
          ].map((height, index) => (
            <svg
              key={index}
              width="3"
              height={height}
              viewBox={`0 0 3 ${height}`}
              className={listening ? 'motion-safe:animate-pulse' : ''}
            >
              <rect width="3" height={height} rx="1.5" fill="currentColor" />
            </svg>
          ))}
        </div>
      )}
    </section>
  )
}
