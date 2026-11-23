import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgoraVoiceAI, AgoraVoiceAIEvents, TranscriptHelperMode } from 'agora-agent-client-toolkit'
import {
  normalizeTranscripts,
  conversationPanels,
  type Transcript,
} from '../src/lib/voice/transcripts'
import LiveTranscript from '../src/components/voice/LiveTranscript'
import AIResponse from '../src/components/voice/AIResponse'
import type { RTCSession } from '../src/components/voice/rtc-client'

test('real Agora toolkit wire messages populate the shop speech and reply panels', async () => {
  const rtc = new EventEmitter()
  const ai = await AgoraVoiceAI.init({
    rtcEngine: rtc,
    renderMode: TranscriptHelperMode.TEXT,
    enableLog: false,
  })
  const localUid = 'u_synthetic-shopkeeper',
    agentUid = 'a_synthetic-assistant'
  let rawUserUid = '',
    items: Transcript[] = []
  ai.on(AgoraVoiceAIEvents.TRANSCRIPT_UPDATED, (history) => {
    rawUserUid = history.find((item) => item.metadata?.object === 'user.transcription')?.uid || ''
    items = normalizeTranscripts(history, localUid, agentUid)
  })
  const emit = (message: Record<string, unknown>) =>
    rtc.emit('stream-message', agentUid, new TextEncoder().encode(JSON.stringify(message)))
  try {
    ai.subscribeMessage('synthetic-transcript-regression')
    emit({ object: 'user.transcription', text: 'दो किलो', turn_id: 1, stream_id: 1, final: false })
    assert.equal(
      rawUserUid,
      '0',
      'The installed toolkit uses its own local-user marker, not the RTC account UID',
    )
    assert.equal(items[0]?.uid, localUid)
    assert.equal(
      items[0]?.status,
      0,
      'Interim speech may display but must not execute a shop command',
    )

    emit({
      object: 'user.transcription',
      text: 'दो किलो चीनी का बिल बनाओ',
      turn_id: 1,
      stream_id: 1,
      final: true,
    })
    emit({
      object: 'assistant.transcription',
      text: 'चीनी का बिल',
      turn_id: 1,
      stream_id: 2,
      turn_status: 0,
    })
    let panels = conversationPanels(items, localUid)
    assert.equal(panels.users.length, 1)
    assert.equal(panels.users[0].status, 1)
    assert.equal(panels.response, 'चीनी का बिल', 'Show the reply while it is still arriving')
    emit({
      object: 'assistant.transcription',
      text: 'चीनी का बिल तैयार कर रहा हूँ।',
      turn_id: 1,
      stream_id: 2,
      turn_status: 1,
    })
    panels = conversationPanels(items, localUid)
    assert.equal(
      items.length,
      2,
      'Full-history updates replace previous text instead of duplicating turns',
    )
    assert.match(
      renderToStaticMarkup(
        <LiveTranscript compact listening items={panels.users} localUid={localUid} />,
      ),
      /दो किलो चीनी का बिल बनाओ/,
    )
    assert.match(
      renderToStaticMarkup(<AIResponse simple language="hi" response={panels.response} />),
      /चीनी का बिल तैयार कर रहा हूँ/,
    )
  } finally {
    ai.unsubscribe()
    ai.destroy()
  }
})

test('unrelated participants and an assistant using UID zero cannot impersonate the shopkeeper', () => {
  const items = normalizeTranscripts(
    [
      {
        uid: '0',
        turn_id: 1,
        text: 'not user speech',
        status: 1,
        metadata: { object: 'assistant.transcription' },
      },
      {
        uid: 'stranger',
        turn_id: 2,
        text: 'unrelated',
        status: 1,
        metadata: { object: 'user.transcription' },
      },
    ],
    'shopkeeper',
    'agent',
  )
  assert.equal(items.length, 0)
})

test('RTC startup subscribes Signaling before publishing and delivers real toolkit events to the UI', async (t) => {
  const calls: string[] = []
  const session: RTCSession = {
    sessionId: 'synthetic-session',
    appId: 'synthetic-app',
    channel: 'synthetic-channel',
    uid: 'u_shopkeeper',
    agentUid: 'a_agent',
    token: 'synthetic-not-a-real-token',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }
  const states: string[] = [],
    failures: string[] = []
  let received: Transcript[] = []
  let signaling!: FakeSignaling
  let waitForMicrophone: (() => Promise<void>) | undefined
  class FakeSignaling extends EventEmitter {
    subscribed = false
    constructor(_appId: string, _uid: string, config: { logLevel: string; logUpload: boolean }) {
      super()
      assert.equal(config.logLevel, 'none')
      assert.equal(config.logUpload, false)
      calls.push('rtm-create')
      signaling = this
    }
    addEventListener(event: string, handler: (...args: any[]) => void) {
      this.on(event, handler)
    }
    removeEventListener(event: string, handler: (...args: any[]) => void) {
      this.off(event, handler)
    }
    async login() {
      calls.push('login')
    }
    async subscribe(channel: string) {
      assert.equal(channel, session.channel)
      this.subscribed = true
      calls.push('subscribe')
    }
    async unsubscribe(channel: string) {
      assert.equal(channel, session.channel)
      this.subscribed = false
      calls.push('unsubscribe')
    }
    async logout() {
      calls.push('logout')
    }
    async publish(agentId: string, payload: string, options: Record<string, unknown>) {
      assert.equal(agentId, session.agentUid)
      assert.equal(options.customType, 'assistant.transcription')
      const message = JSON.parse(payload)
      assert.equal(message.message, 'Backend confirmed: bill saved')
      assert.equal(message.priority, 'INTERRUPT')
      calls.push('agent-speak')
    }
    async renewToken() {}
    deliver(message: Record<string, unknown>) {
      assert(this.subscribed, 'No channel messages can arrive until RTM subscribe completes')
      this.emit('message', {
        channelName: session.channel,
        publisher: session.agentUid,
        messageType: 'STRING',
        message: JSON.stringify(message),
      })
    }
  }
  const client = Object.assign(new EventEmitter(), {
    async join() {
      assert(signaling.subscribed)
      calls.push('join')
      client.emit('connection-state-change', 'CONNECTED', 'CONNECTING')
    },
    async publish() {
      calls.push('publish')
      signaling.deliver({
        object: 'user.transcription',
        text: 'दो किलो चीनी',
        turn_id: 1,
        stream_id: 1,
        final: true,
      })
      signaling.deliver({
        object: 'assistant.transcription',
        text: 'बिल तैयार कर रहा हूँ।',
        turn_id: 1,
        stream_id: 2,
        turn_status: 1,
      })
    },
    async leave() {
      calls.push('leave')
    },
    async renewToken() {},
  })
  t.mock.module('agora-rtc-sdk-ng', {
    defaultExport: {
      setLogLevel(level: number) {
        assert.equal(level, 4)
        calls.push('configure-logs')
      },
      disableLogUpload() {
        calls.push('disable-logs')
      },
      on() {},
      off() {},
      createClient: () => client,
      createMicrophoneAudioTrack: async () => {
        await waitForMicrophone?.()
        return {
          stop() {
            calls.push('mic-stop')
          },
          close() {
            calls.push('mic-close')
          },
          async setMuted(value: boolean) {
            calls.push('mic-muted:' + value)
          },
        }
      },
    },
  })
  t.mock.module('agora-rtm', { defaultExport: { RTM: FakeSignaling } })
  const { connectRTC } = await import('../src/components/voice/rtc-client')
  const handle = await connectRTC(session, {
    state(value) {
      states.push(value)
    },
    agent() {},
    microphone() {},
    audio() {},
    speaking() {},
    interrupted() {},
    metrics() {},
    reconnecting() {},
    error(message) {
      failures.push(message)
    },
    renew: async () => session,
    transcripts(items) {
      received = items
    },
  })
  try {
    assert(calls.indexOf('subscribe') < calls.indexOf('publish'))
    assert(calls.indexOf('disable-logs') < calls.indexOf('rtm-create'))
    assert.equal(states.at(-1), 'CONNECTED')
    assert.deepEqual(failures, [])
    signaling.emit('linkState', { serviceType: 'MESSAGE', currentState: 'DISCONNECTED' })
    assert.equal(states.at(-1), 'RECONNECTING')
    signaling.emit('linkState', { serviceType: 'MESSAGE', currentState: 'CONNECTED' })
    assert.equal(states.at(-1), 'CONNECTED')
    client.emit('connection-state-change', 'DISCONNECTED', 'CONNECTED', 'NETWORK_ERROR')
    assert.match(failures.at(-1)!, /bill is safe/)
    client.emit('connection-state-change', 'CONNECTED', 'RECONNECTING')
    assert.equal(states.at(-1), 'CONNECTED')
    await handle.speak('Backend confirmed: bill saved')
    assert(calls.includes('agent-speak'))
    await handle.mute(true)
    await handle.mute(false)
    assert.deepEqual(
      calls.filter((call) => call.startsWith('mic-muted:')),
      ['mic-muted:true', 'mic-muted:false'],
    )
    const panels = conversationPanels(received, session.uid)
    assert.equal(panels.users[0]?.text, 'दो किलो चीनी')
    assert.equal(panels.response, 'बिल तैयार कर रहा हूँ।')
  } finally {
    await handle.leave()
  }
  assert(calls.includes('mic-close'))
  assert(calls.indexOf('unsubscribe') < calls.indexOf('logout'))
  // Reconnect cancelled while browser microphone permission is still pending.
  let enter!: () => void, release!: () => void
  const entered = new Promise<void>((resolve) => {
      enter = resolve
    }),
    released = new Promise<void>((resolve) => {
      release = resolve
    })
  waitForMicrophone = async () => {
    enter()
    await released
  }
  const abort = new AbortController()
  const published = calls.filter((call) => call === 'publish').length
  const closed = calls.filter((call) => call === 'mic-close').length
  const reconnect = connectRTC(
    session,
    {
      state() {},
      agent() {},
      microphone() {},
      audio() {},
      speaking() {},
      interrupted() {},
      metrics() {},
      reconnecting() {},
      error() {},
      transcripts() {},
      renew: async () => session,
    },
    abort.signal,
  )
  await entered
  abort.abort()
  release()
  await assert.rejects(reconnect, (error: any) => error.name === 'AbortError')
  assert.equal(calls.filter((call) => call === 'publish').length, published)
  assert.equal(calls.filter((call) => call === 'mic-close').length, closed + 1)
  assert.equal(client.listenerCount('connection-state-change'), 0)
  assert.equal(signaling.listenerCount('linkState'), 0)
})
