export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'completed' | 'error'

const stateLabels: Record<AvatarState, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  completed: 'Done',
  error: 'Needs attention',
}

export default function AIAvatar({ state }: { state: AvatarState }) {
  return (
    <div className={`ai-avatar ai-avatar-${state}`} aria-label={`Dukaan AI: ${stateLabels[state]}`}>
      <span className="ai-avatar-ring" aria-hidden="true" />
      <span className="ai-avatar-waves" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="ai-avatar-waves" data-side="left" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <img
        className="ai-avatar-art object-cover"
        src="/images/dukaan-assistant.webp"
        width={192}
        height={192}
        decoding="async"
        alt="Dukaan AI assistant avatar"
      />
      <span className="sr-only" role="status">
        {stateLabels[state]}
      </span>
    </div>
  )
}
