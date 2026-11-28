/** Client-only control handoff: the existing bottom navigation operates the live screen. */
export type VoiceNavControls = {
  disabled: boolean
  active: boolean
  muted: boolean
  label: string
  primary: () => void
  mute: () => void
  end: () => void
  muteDisabled: boolean
  endDisabled: boolean
  muting: boolean
  phase: VoiceControlPhase
  status: string
  loading: boolean
}

export type VoiceControlPhase =
  | 'idle'
  | 'starting'
  | 'connecting'
  | 'waiting'
  | 'listening'
  | 'muted'
  | 'processing'
  | 'working'
  | 'speaking'
  | 'reconnecting'
  | 'failed'
  | 'stopping'

/** Display-only projection of observed lifecycle state; never creates a session. */
export function voiceControlState(state: {
  active: boolean
  busy: boolean
  stopping: boolean
  failed: boolean
  connected: boolean
  microphone: boolean
  agent: boolean
  muted: boolean
  speaking: boolean
  processing: boolean
  toolExecuting: boolean
  reconnecting: boolean
}) {
  const phase: VoiceControlPhase = state.stopping
    ? 'stopping'
    : state.reconnecting && state.active
      ? 'reconnecting'
      : state.failed
        ? 'failed'
        : !state.active
          ? state.busy
            ? 'starting'
            : 'idle'
          : !state.connected || !state.microphone
            ? 'connecting'
            : !state.agent
              ? 'waiting'
              : state.speaking
                ? 'speaking'
                : state.toolExecuting
                  ? 'working'
                  : state.processing
                    ? 'processing'
                    : state.muted
                      ? 'muted'
                      : 'listening'
  const labels: Record<VoiceControlPhase, string> = {
    idle: 'Ready',
    starting: 'Starting...',
    connecting: 'Connecting...',
    waiting: 'Connecting assistant...',
    listening: 'Listening',
    muted: 'Microphone muted',
    processing: 'Processing...',
    working: 'Working...',
    speaking: 'Speaking',
    reconnecting: 'Reconnecting...',
    failed: 'Voice needs attention',
    stopping: 'Stopping...',
  }
  return {
    phase,
    status: labels[phase],
    loading: [
      'starting',
      'connecting',
      'waiting',
      'processing',
      'working',
      'reconnecting',
      'stopping',
    ].includes(phase),
  }
}
