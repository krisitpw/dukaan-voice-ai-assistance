import type { IAgoraRTCClient, IMicrophoneAudioTrack, IRemoteAudioTrack } from 'agora-rtc-sdk-ng'
import type { RTMClient } from 'agora-rtm'
import { normalizeTranscripts } from '@/lib/voice/transcripts'
export type RTCSession = {
  sessionId: string
  appId: string
  channel: string
  uid: string
  agentUid: string
  token: string
  expiresAt: string
}
export type LiveTranscript = { uid: string; turn_id: number; text: string; status: number }
export type RTCCallbacks = {
  state: (value: string) => void
  agent: (joined: boolean) => void
  microphone: () => void
  transcripts: (value: LiveTranscript[]) => void
  audio: () => void
  speaking: (value: boolean) => void
  interrupted: () => void
  metrics: (value: unknown) => void
  error: (message: string) => void
  reconnecting: () => void
  renew: () => Promise<RTCSession>
}
export type RTCHandle = {
  leave: () => Promise<void>
  mute: (muted: boolean) => Promise<void>
  stopPlayback: () => void
  speak: (text: string) => Promise<void>
  resumePlayback: () => void
  renew: () => Promise<void>
}
export async function connectRTC(
  session: RTCSession,
  events: RTCCallbacks,
  signal?: AbortSignal,
): Promise<RTCHandle> {
  const { default: AgoraRTC } = await import('agora-rtc-sdk-ng')
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  // Apply public logging controls before loading the secondary SDKs.
  AgoraRTC.setLogLevel(4)
  AgoraRTC.disableLogUpload()
  const [{ default: AgoraRTM }, kit] = await Promise.all([
    import('agora-rtm'),
    import('agora-agent-client-toolkit'),
  ])
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const client: IAgoraRTCClient = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' }),
    rtm: RTMClient = new AgoraRTM.RTM(session.appId, session.uid, {
      logLevel: 'none',
      logUpload: false,
    })
  let mic: IMicrophoneAudioTrack | undefined,
    remote: IRemoteAudioTrack | undefined,
    closed = false,
    destroyed = false,
    timer: ReturnType<typeof setInterval> | undefined,
    audioSeen = false,
    rtcState = 'CONNECTING',
    signalingReady = false,
    isMuted = false,
    renewing: Promise<void> | null = null
  const autoplayFailed = () => {
    if (!closed)
      events.error(
        'Audio playback was blocked by the browser. Mute and unmute the conversation to resume sound.',
      )
  }
  const toolkit = await kit.AgoraVoiceAI.init({
    rtcEngine: client,
    rtmEngine: rtm,
    renderMode: kit.TranscriptHelperMode.TEXT,
    enableLog: false,
    enableAgoraMetrics: false,
  })
  const renew = async () => {
    if (closed) return
    if (renewing) return renewing
    renewing = (async () => {
      const next = await events.renew()
      if (closed) return
      await Promise.all([client.renewToken(next.token), rtm.renewToken(next.token)])
    })()
    try {
      await renewing
    } finally {
      renewing = null
    }
  }
  const abort = () => {
    void leave()
  }
  const leave = async () => {
    closed = true
    signal?.removeEventListener('abort', abort)
    if (timer) clearInterval(timer)
    const track = mic
    mic = undefined
    track?.stop()
    track?.close()
    remote?.stop()
    remote = undefined
    if (!destroyed) {
      destroyed = true
      AgoraRTC.off('autoplay-failed', autoplayFailed)
      try {
        await toolkit.unsubscribe()
      } catch {}
      toolkit.destroy()
      rtm.removeAllListeners()
      client.removeAllListeners()
    }
    // Repeat logout/leave after any in-flight login/join settles. A cancelled
    // startup must not later publish a microphone or retain a connection.
    await Promise.allSettled([
      client.leave(),
      (async () => {
        try {
          await rtm.unsubscribe(session.channel)
        } catch {
          /* Login/subscription may still be pending during cancellation. */
        }
        await rtm.logout()
      })(),
    ])
  }
  const assertOpen = () => {
    if (closed || signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  signal?.addEventListener('abort', abort, { once: true })
  const publishConnection = () => {
    if (!closed)
      events.state(rtcState === 'CONNECTED' && !signalingReady ? 'RECONNECTING' : rtcState)
  }
  rtm.addEventListener('linkState', (event) => {
    if (closed || event.serviceType !== 'MESSAGE') return
    signalingReady = event.currentState === 'CONNECTED'
    publishConnection()
    if (event.currentState === 'FAILED' || event.currentState === 'SUSPENDED')
      events.error(
        'Voice messaging connection was lost. Your bill is safe. Reconnect the conversation.',
      )
    else if (event.currentState === 'DISCONNECTED') events.reconnecting()
  })
  client.on('connection-state-change', (state, _previous, reason) => {
    if (closed) return
    rtcState = state
    publishConnection()
    if (state === 'RECONNECTING') events.reconnecting()
    if (state === 'DISCONNECTED' && reason && reason !== 'LEAVE') {
      events.agent(false)
      events.error('Voice connection was lost. Your bill is safe. Check the network and reconnect.')
    }
  })
  client.on(
    'token-privilege-will-expire',
    () =>
      void renew().catch(() =>
        events.error('Token renewal failed. End and reconnect the conversation.'),
      ),
  )
  client.on(
    'token-privilege-did-expire',
    () => void renew().catch(() => events.error('RTC token expired. End and reconnect.')),
  )
  client.on('user-joined', (user) => {
    if (!closed && String(user.uid) === session.agentUid) events.agent(true)
  })
  client.on('user-left', (user) => {
    if (!closed && String(user.uid) === session.agentUid) events.agent(false)
  })
  client.on('user-published', async (user, type) => {
    if (closed || String(user.uid) !== session.agentUid || type !== 'audio') return
    try {
      await client.subscribe(user, type)
      if (closed) return
      remote = user.audioTrack
      remote?.setVolume(isMuted ? 0 : 100)
      remote?.play()
      events.agent(true)
    } catch {
      events.error('Agent audio subscription failed. Check speaker permission and reconnect.')
    }
  })
  toolkit.on(
    kit.AgoraVoiceAIEvents.TRANSCRIPT_UPDATED,
    (items) =>
      !closed && events.transcripts(normalizeTranscripts(items, session.uid, session.agentUid)),
  )
  toolkit.on(kit.AgoraVoiceAIEvents.AGENT_INTERRUPTED, () => {
    if (closed) return
    events.speaking(false)
    events.interrupted()
  })
  toolkit.on(kit.AgoraVoiceAIEvents.AGENT_SPEAKING_CHANGED, (_uid, speaking) => {
    if (closed || String(_uid) !== session.agentUid) return
    if (speaking) remote?.setVolume(isMuted ? 0 : 100)
    events.speaking(speaking)
  })
  toolkit.on(
    kit.AgoraVoiceAIEvents.AGENT_ERROR,
    () =>
      !closed &&
      events.error(
        'The agent reported a provider error. Inspect the configured models, credentials and quota.',
      ),
  )
  toolkit.on(
    kit.AgoraVoiceAIEvents.AGENT_METRICS,
    (_uid, metrics) => !closed && events.metrics(metrics),
  )
  try {
    assertOpen()
    AgoraRTC.on('autoplay-failed', autoplayFailed)
    await rtm.login({ token: session.token })
    assertOpen()
    await toolkit.subscribeMessage(session.channel)
    assertOpen()
    // The toolkit binds listeners but does not subscribe the RTM SDK itself.
    // Without this subscription, channel transcripts/activity never arrive.
    await rtm.subscribe(session.channel, { withMessage: true, withPresence: true })
    assertOpen()
    signalingReady = true
    // The server token uses the UID account form; RTC and RTM identities must match.
    await client.join(session.appId, session.channel, session.token, session.uid)
    assertOpen()
    mic = await AgoraRTC.createMicrophoneAudioTrack({
      AEC: true,
      ANS: true,
      AGC: true,
      encoderConfig: 'speech_standard',
    })
    assertOpen()
    await client.publish(mic)
    assertOpen()
    events.microphone()
    timer = setInterval(() => {
      if (closed) return
      if (!audioSeen && remote) {
        const stats = remote.getStats()
        if (stats.receiveBitrate > 0) {
          audioSeen = true
          events.audio()
        }
      }
    }, 500)
    return {
      leave,
      mute: async (value) => {
        await mic?.setMuted(value)
        isMuted = value
        remote?.setVolume(value ? 0 : 100)
        if (!value) remote?.play()
      },
      stopPlayback: () => remote?.setVolume(0),
      speak: async (text) => {
        assertOpen()
        if (isMuted) return
        remote?.setVolume(100)
        await toolkit.speak(session.agentUid, {
          text,
          priority: kit.ChatMessagePriority.INTERRUPTED,
          interruptable: true,
        })
      },
      resumePlayback: () => {
        remote?.setVolume(isMuted ? 0 : 100)
        remote?.play()
      },
      renew,
    }
  } catch (error) {
    await leave()
    throw error
  }
}
