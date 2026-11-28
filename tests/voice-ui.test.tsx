import test from 'node:test'
import assert from 'node:assert/strict'
import { Children, type ReactElement } from 'react'
import { BottomNav } from '../src/components/DukaanApp'
import { renderToStaticMarkup } from 'react-dom/server'
import VoiceAITest from '../src/components/voice/VoiceAITest'
import AIAvatar from '../src/components/voice/AIAvatar'
import LiveTranscript from '../src/components/voice/LiveTranscript'
import VoiceBillPanel from '../src/components/voice/VoiceBillPanel'
import { requireVoiceAllowance } from '../src/lib/voice/allowance'
import { ApiError } from '../src/lib/api-error'
import DraftReview from '../src/components/voice/DraftReview'
import SessionRecoveryNotice from '../src/components/voice/SessionRecoveryNotice'
import { BillEditor } from '../src/components/shop/InvoiceModules'
import VoiceProviderSettings from '../src/components/voice/VoiceProviderSettings'
import {
  defaultSarvamEngine,
  defaultAgoraEngine,
  sarvamEngineSchema,
  agoraEngineSchema,
  sarvamSnapshot,
  agoraSnapshot,
} from '../src/lib/voice/engines'
test('independent voice testing starts read-only and requires actual shop authentication', () => {
  const html = renderToStaticMarkup(<VoiceAITest />)
  assert.match(html, /Voice AI Test/)
  assert.match(html, /Test mode/)
  assert.match(html, /Sign in through the shop app/)
  assert.match(html, /Sarvam and Agora use independent voice pipelines/)
})
test('shop voice mode keeps provider diagnostics out of the minimal assistant screen', () => {
  const html = renderToStaticMarkup(<VoiceAITest embedded />)
  assert.match(html, /Dukaan AI assistant avatar/)
  assert.match(html, /नमस्ते! आज किसका बिल बनाना है/)
  assert.match(html, /बिल बनाना/)
  assert.doesNotMatch(html, /Agora ARES|Deepgram|Murf FALCON|Audio received/)
  assert.doesNotMatch(html, /No default STT service is enabled/)
  assert.doesNotMatch(
    html,
    /Conversation language|Tap the microphone|Pause microphone|Resume microphone|आवाज़ से बिल बनाएँ/,
  )
  assert.match(html, /Type a bill manually/)
  assert.match(html, /Voice button in the bottom bar/)
  assert.match(html, /dukaan-assistant.webp/)
  assert.match(html, /आपकी बात/)
  assert.doesNotMatch(
    html,
    /दुकान साथी का जवाब|voice-ai-response|voice-control-dock|voice-microphone/,
  )
  assert.doesNotMatch(html, /Live conversation controls|Mute conversation/)
  assert.doesNotMatch(html, /Live Speech to Text|AI Response/)
  assert.doesNotMatch(html, /Close conversation/)
})
test('an existing session offers reconnect and close instead of an unresolvable retry', () => {
  const html = renderToStaticMarkup(
    <SessionRecoveryNotice busy={false} onReconnect={() => {}} onClose={() => {}} />,
  )
  assert.match(html, /फिर जुड़ें/)
  assert.match(html, /पिछली बातचीत बंद करें/)
  assert.doesNotMatch(html, /Retry|\sdisabled=""/)
  const busy = renderToStaticMarkup(
    <SessionRecoveryNotice busy onReconnect={() => {}} onClose={() => {}} />,
  )
  assert.equal((busy.match(/disabled=""/g) || []).length, 2)
})
test('all shop draft types have review forms without changing existing billing controls', () => {
  for (const resource of [
    'customers',
    'products',
    'expenses',
    'payments',
    'inventory-movements',
  ] as const) {
    const html = renderToStaticMarkup(
      <DraftReview
        draft={{ resource, revision: 1, data: {}, missing: [], summary: '' }}
        test={false}
        onConfirm={async () => {}}
      />,
    )
    assert.match(html, /Confirm and save/)
    if (resource === 'customers') assert.match(html, /मोबाइल नंबर/)
    if (resource === 'products') assert.match(html, /बिक्री की कीमत/)
  }
  const paidBill = renderToStaticMarkup(
    <DraftReview
      draft={{
        resource: 'bills',
        operation: 'update',
        recordId: 'existing',
        revision: 1,
        data: { customerName: 'Ramesh', notes: '' },
        missing: [],
        summary: '',
      }}
      test={false}
      onConfirm={async () => {}}
    />,
  )
  assert.match(paidBill, /ग्राहक का नाम/)
  assert.doesNotMatch(paidBill, /Remove item/)
})
test('compact shop transcript shows the latest speech without repeating command history', () => {
  const paused = renderToStaticMarkup(
    <LiveTranscript compact paused listening={false} items={[]} />,
  )
  assert.match(paused, /माइक बंद/)
  assert.doesNotMatch(paused, /सुन रहा हूँ/)
  const html = renderToStaticMarkup(
    <LiveTranscript
      compact
      listening
      localUid="shopper"
      items={[
        { uid: 'shopper', turn_id: 1, text: 'पुरानी बात', status: 1 },
        { uid: 'shopper', turn_id: 2, text: 'दो किलो चीनी और एक किलो आटा', status: 0 },
      ]}
    />,
  )
  assert.match(html, /दो किलो चीनी और एक किलो आटा/)
  assert.doesNotMatch(html, /पुरानी बात|Last recognized command|Tap the microphone/)
})
test('reference bill preview uses real draft totals and keeps edit and save controls', () => {
  const html = renderToStaticMarkup(
    <VoiceBillPanel
      active
      busy={false}
      onCancel={() => {}}
      onSave={async () => {}}
      draft={{
        resource: 'bills',
        revision: 1,
        summary: '',
        missing: [],
        data: {
          customerName: 'रमेश',
          discount: 10,
          items: [
            { name: 'चीनी', quantity: 2, unit: 'kg', unitPrice: 50 },
            { name: 'आटा', quantity: 1, unit: 'kg', unitPrice: 40 },
          ],
        },
      }}
    />,
  )
  assert.match(html, /रमेश/)
  assert.match(html, /₹140/)
  assert.match(html, /₹130/)
  assert.match(html, /Edit bill customer/)
  assert.match(html, /Edit bill discount/)
  assert.match(html, /आइटम जोड़ें/)
  assert.match(html, /बिल सेव करें/)
})
test('voice allowance errors distinguish shop voice time from AI request limits', () => {
  const plan = { name: 'Shop trial', voiceMinutes: 30, aiRequests: 100 }
  const until = '2026-12-01T00:00:00Z'
  const check = (voiceMinutes: number, aiRequests: number, resource: string) => {
    assert.throws(
      () => requireVoiceAllowance(plan, { voiceMinutes, aiRequests }, until, true),
      (error) => {
        assert(error instanceof ApiError)
        assert.equal(error.code, 'USAGE_LIMIT')
        assert.equal(error.status, 403)
        assert.equal((error.details as { resource: string }).resource, resource)
        assert.match(error.message, /Shop trial/)
        return true
      },
    )
  }
  check(30, 0, 'voice_minutes')
  check(0, 100, 'ai_requests')
  check(31, 105, 'voice_minutes')
  assert.equal(requireVoiceAllowance(plan, { voiceMinutes: 0, aiRequests: 0 }, until, true), 1800)
  assert.equal(
    requireVoiceAllowance(plan, { voiceMinutes: 0, aiRequests: 100 }, until, false),
    1800,
  )
  assert.throws(
    () => requireVoiceAllowance(plan, { voiceMinutes: 29.9, aiRequests: 0 }, until, true),
    /starting a session requires 10 seconds/,
  )
  assert.equal(requireVoiceAllowance(plan, { voiceMinutes: 29.8, aiRequests: 0 }, until, true), 12)
  assert.equal(
    requireVoiceAllowance(plan, { voiceMinutes: 30 - 10 / 60, aiRequests: 0 }, until, true),
    10,
  )
})
test('shop voice avatar and transcript expose real listening and speaking states', () => {
  const avatar = renderToStaticMarkup(<AIAvatar state="speaking" />)
  assert.match(avatar, /ai-avatar-speaking/)
  assert.match(avatar, /Speaking/)
  const transcript = renderToStaticMarkup(
    <LiveTranscript
      localUid="shopper"
      listening
      items={[
        { uid: 'shopper', turn_id: 1, text: 'दो किलो चीनी', status: 0 },
        { uid: 'shopper', turn_id: 2, text: 'दो किलो चीनी और एक आटा', status: 1 },
        { uid: 'agent', turn_id: 1, text: 'चीनी का बिल तैयार कर रहा हूँ।', status: 1 },
      ]}
    />,
  )
  assert.match(transcript, /दो किलो चीनी/)
  assert.match(transcript, /दो किलो चीनी और एक आटा/)
  assert.match(transcript, /चीनी का बिल तैयार कर रहा हूँ/)
  assert.match(transcript, /Listening…/)
  assert.match(transcript, /Last recognized command/)
})
test('voice billing reuses the existing bill editor and shows the computed draft total', () => {
  const html = renderToStaticMarkup(
    <BillEditor
      initialCustomer="Ramesh"
      initialItems={[
        { name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 },
        { name: 'Flour', quantity: 1, unit: 'kg', unitPrice: 40 },
      ]}
      onVoiceSubmit={async () => {}}
    />,
  )
  assert.match(html, /Sugar/)
  assert.match(html, /Flour/)
  assert.match(html, /Grand total/)
  assert.match(html, /₹140/)
})
test('admin separates engine settings, comparison, logs and performance', () => {
  const html = renderToStaticMarkup(<VoiceProviderSettings />)
  for (const label of [
    'AI Voice Engines',
    'Sarvam AI',
    'Agora',
    'Engine comparison',
    'Voice testing',
    'Conversation logs',
    'Usage and performance',
  ])
    assert(html.includes(label))
  assert.match(html, /Sarvam-only pipeline/)
})
test('strict engine configurations cannot accept copied provider credentials or crossed provider stages', () => {
  for (const schema of [sarvamEngineSchema, agoraEngineSchema])
    assert.throws(() => schema.parse({ apiKey: 'synthetic-must-not-be-stored-in-settings' }))
  assert.throws(() =>
    sarvamEngineSchema.parse({ ...defaultSarvamEngine, ttsModel: 'bulbul:v3', voice: 'alloy' }),
  )
  assert.throws(() => agoraEngineSchema.parse({ ...defaultAgoraEngine, voice: 'shubh' }))
  assert.throws(() => agoraEngineSchema.parse({ ...defaultAgoraEngine, llmProvider: 'sarvam' }))
  const sarvam = sarvamSnapshot(defaultSarvamEngine),
    agora = agoraSnapshot(defaultAgoraEngine)
  assert.equal(sarvam.asrProvider, 'sarvam')
  assert.equal(sarvam.llmProvider, 'sarvam')
  assert.equal(sarvam.ttsProvider, 'sarvam')
  assert.equal(sarvam.transport, 'browser')
  assert.equal(agora.asrProvider, 'ares')
  assert.equal(agora.llmProvider, 'openai')
  assert.equal(agora.ttsProvider, 'murf')
  assert.equal(agora.transport, 'agora')
  const murfAgora = agoraEngineSchema.parse({
    ...defaultAgoraEngine,
    ttsProvider: 'murf',
    ttsModel: 'FALCON',
  })
  assert.equal(murfAgora.ttsProvider, 'murf')
  assert.equal(murfAgora.ttsModel, 'FALCON')
  assert.equal(murfAgora.asrProvider, 'ares')
  assert.throws(() => agoraEngineSchema.parse({ ...murfAgora, ttsModel: 'tts-1' }))
  assert.throws(() => agoraEngineSchema.parse({ ...murfAgora, asrProvider: 'deepgram' }))
  assert.throws(() => agoraEngineSchema.parse({ ...murfAgora, ttsProvider: 'openai' }))
})

test('shop voice exposes live controls without the retired dictation mode or form', () => {
  const html = renderToStaticMarkup(<VoiceAITest embedded />)
  assert.match(html, /Live AI Voice|Live conversation controls/)
  assert.match(html, /Dukaan AI assistant avatar|aria-label="Create bill"/)
  assert.doesNotMatch(
    html,
    /Wispr|Voice Dictation|dictation-command|Process command|Submitted text|Voice input mode/,
  )
  assert.doesNotMatch(html, /Mute conversation|Close conversation/)
})

test('an empty live bill explains what to say instead of showing the raw schema error', () => {
  const html = renderToStaticMarkup(
    <VoiceBillPanel
      draft={{
        resource: 'bills',
        revision: 1,
        data: { items: [] },
        missing: ['items: Too small: expected array to have >=1 items'],
        summary: '',
      }}
      active
      busy={false}
      onCancel={() => {}}
      onSave={async () => {}}
    />,
  )
  assert.match(html, /कम से कम एक सामान और उसकी मात्रा बताइए/)
  assert.doesNotMatch(html, /Too small|expected array/)
})

test('the existing bottom Voice button starts or mutes voice only when the Voice screen is selected', () => {
  let primary = 0,
    navigations: string[] = []
  const controls = {
    active: false,
    muted: false,
    disabled: false,
    mute: () => {},
    end: () => {},
    muteDisabled: false,
    endDisabled: false,
    muting: false,
    phase: 'idle' as const,
    status: 'Ready',
    loading: false,
    label: 'Start voice assistant',
    primary: () => {
      primary++
    },
  }
  const current = BottomNav({
    screen: 'voice',
    go: (s) => navigations.push(s),
    voiceControls: controls,
  })
  const findVoice = (node: ReactElement) =>
    (
      Children.toArray((node.props as { children: unknown }).children as any) as ReactElement<{
        onClick: () => void
      }>[]
    ).find((button) => String(button.key).includes('voice'))!
  findVoice(current).props.onClick()
  assert.equal(primary, 1)
  assert.equal(navigations.length, 0)
  const other = BottomNav({
    screen: 'home',
    go: (s) => navigations.push(s),
    voiceControls: controls,
  })
  findVoice(other).props.onClick()
  assert.equal(primary, 1)
  assert.deepEqual(navigations, ['voice'])
  const html = renderToStaticMarkup(current)
  assert.equal((html.match(/aria-label="Start voice assistant"/g) || []).length, 1)
  assert.equal((html.match(/<button/g) || []).length, 5)
  const muted = renderToStaticMarkup(
    <BottomNav
      screen="voice"
      go={() => {}}
      voiceControls={{ ...controls, active: true, muted: true, label: 'Unmute conversation' }}
    />,
  )
  assert.match(muted, /Unmute conversation/)
  assert.match(muted, /aria-pressed="false"/)
})

test('customer draft review exposes autosave guidance, expandable optional fields and mobile-sized inputs', () => {
  const html = renderToStaticMarkup(
    <DraftReview
      draft={{
        resource: 'customers',
        revision: 3,
        data: { name: 'Customer', phone: '+919000000001' },
        missing: [],
        summary: 'Review',
      }}
      test={false}
      onConfirm={async () => {}}
      onDraftSave={async () => {
        throw new Error('SSR must not write drafts')
      }}
    />,
  )
  assert.match(html, /अपने-आप सुरक्षित/)
  assert.match(html, /text-base/)
  assert.match(html, /min-h-11/)
  assert.match(html, /<details class=/)
  assert.doesNotMatch(html, /<details open/)
  assert.match(html, /पता, नोट और शुरुआती बकाया/)
  assert.match(html, /Confirm and save/)
})

test('voice and manual bill editors use mobile-sized controls and freeze during saves', () => {
  const voice = renderToStaticMarkup(
    <BillEditor
      voicePanel
      initialItems={[{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }]}
      onVoiceSubmit={async () => {}}
    />,
  )
  const manual = renderToStaticMarkup(<BillEditor />)
  assert.match(voice, /text-base!/)
  assert.match(voice, /min-h-11!/)
  assert.match(manual, /text-base!/)
  assert.match(manual, /Mobile number \(required\)/)
  assert.doesNotMatch(manual, /voice-bill-editor/)
  const locked = renderToStaticMarkup(<BillEditor voicePanel disabled />)
  assert.match(locked, /inert=""/)
  assert.match(locked, /aria-busy="true"/)
  assert.match(locked, /disabled=""[^>]*>Confirm and save bill/)
})

test('bill customer editing exposes required name/mobile and the existing optional customer fields', () => {
  const html = renderToStaticMarkup(<BillEditor initialCustomer="अरिहंत" />)
  assert.match(html, /Customer name \(required\)/)
  assert.match(html, /Mobile number \(required\)/)
  const mobile = html.match(/<input[^>]*name="customerPhone"[^>]*>/)?.[0] || ''
  assert.match(mobile, /type="tel"/)
  assert.match(mobile, /required=""/)
  assert.match(html, /Address, notes and opening balance/)
  assert.match(html, /value="अरिहंत"/)
  assert.match(html, /Existing customer/)
  assert.match(html, /Walk-in customer/)
  assert.doesNotMatch(html, /Customer name \(optional\)/)
})

function findButtons(node: ReactElement): ReactElement<any>[] {
  const props = node.props as { children?: any }
  return [
    ...(node.type === 'button' ? [node] : []),
    ...Children.toArray(props.children).flatMap((child) =>
      typeof child === 'object' && child && 'props' in child
        ? findButtons(child as ReactElement)
        : [],
    ),
  ]
}
const navFixture = () => ({
  active: true,
  muted: false,
  disabled: false,
  label: 'Mute conversation',
  primary: () => {},
  mute: () => {},
  end: () => {},
  muteDisabled: false,
  endDisabled: false,
  muting: false,
  phase: 'listening' as const,
  status: 'Listening',
  loading: false,
})
test('bottom session controls invoke mute/unmute and end callbacks on all shop sections', () => {
  let mute = 0,
    end = 0
  for (const muted of [false, true]) {
    const controls = {
      ...navFixture(),
      muted,
      mute: () => {
        mute++
      },
      end: () => {
        end++
      },
    }
    const tree = BottomNav({ screen: 'stock', go: () => {}, voiceControls: controls })
    const buttons = findButtons(tree)
    buttons
      .find(
        (button) =>
          button.props['aria-label'] === (muted ? 'Unmute conversation' : 'Mute conversation'),
      )!
      .props.onClick()
    buttons.find((button) => button.props['aria-label'] === 'End conversation')!.props.onClick()
    const html = renderToStaticMarkup(tree)
    assert.match(html, /Conversation controls/)
    assert.match(html, new RegExp('aria-pressed="' + muted + '"'))
    assert.equal((html.match(/End conversation/g) || []).length, 1)
  }
  assert.equal(mute, 2)
  assert.equal(end, 2)
})
test('microphone spinner, status and disabled operations follow startup and session state', () => {
  for (const [phase, status, active] of [
    ['starting', 'Starting...', false],
    ['connecting', 'Connecting...', true],
    ['waiting', 'Connecting assistant...', true],
    ['processing', 'Processing...', true],
    ['working', 'Working...', true],
    ['reconnecting', 'Reconnecting...', true],
    ['stopping', 'Stopping...', true],
  ] as const) {
    const controls = {
      ...navFixture(),
      active,
      label: active ? 'Mute conversation' : 'Start voice assistant',
      phase,
      status,
      loading: true,
      disabled: true,
      muteDisabled: true,
      endDisabled: true,
    }
    const tree = BottomNav({ screen: 'voice', go: () => {}, voiceControls: controls })
    const html = renderToStaticMarkup(tree)
    assert.match(html, /voice-control-spinner/)
    assert(html.includes(status))
    const buttons = findButtons(tree)
    const mic = buttons.find((button) => String(button.props.className).includes('voice-nav'))!
    assert.equal(mic.props.disabled, true)
    if (!active) assert.doesNotMatch(html, /End conversation|Mute conversation/)
    else
      assert.equal(
        buttons.find((button) => button.props['aria-label'] === 'End conversation')!.props.disabled,
        true,
      )
  }
  const muting = renderToStaticMarkup(
    <BottomNav
      screen="voice"
      go={() => {}}
      voiceControls={{ ...navFixture(), muting: true, muteDisabled: true }}
    />,
  )
  assert.match(muting, /Updating.../)
  assert.match(muting, /voice-control-spinner/)
})
test('Voice navigation stays consistent without recording on another section, and ended controls disappear', () => {
  for (const screen of ['home', 'bills', 'voice', 'stock', 'reports'] as const) {
    let starts = 0
    const controls = {
      ...navFixture(),
      primary: () => {
        starts++
      },
    }
    const tree = BottomNav({ screen, go: () => {}, voiceControls: controls })
    const mic = findButtons(tree).find((button) =>
      String(button.props.className).includes('voice-nav'),
    )!
    const html = renderToStaticMarkup(mic)
    assert.match(html, /nav-icon/)
    assert.match(html, /Voice/)
    mic.props.onClick()
    assert.equal(starts, screen === 'voice' ? 1 : 0)
  }
  const ended = renderToStaticMarkup(
    <BottomNav
      screen="voice"
      go={() => {}}
      voiceControls={{
        ...navFixture(),
        active: false,
        muted: true,
        phase: 'idle',
        status: 'Ready',
      }}
    />,
  )
  assert.doesNotMatch(ended, /Conversation controls|is-muted|is-listening|voice-control-spinner/)
  const failed = renderToStaticMarkup(
    <BottomNav
      screen="voice"
      go={() => {}}
      voiceControls={{
        ...navFixture(),
        active: false,
        phase: 'failed',
        status: 'Voice needs attention',
        label: 'Retry voice assistant',
      }}
    />,
  )
  assert.match(failed, /Retry voice assistant/)
  assert.doesNotMatch(failed, /Conversation controls|voice-control-spinner/)
})
