import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import VoiceAITest from '../src/components/voice/VoiceAITest'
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
  assert.match(html, /Sarvam AI uses only Sarvam/)
  assert.match(html, /Agora uses its own managed/)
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
  assert.match(html, /No Agora transport or keys/)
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
  assert.equal(agora.asrProvider, 'deepgram')
  assert.equal(agora.llmProvider, 'openai')
  assert.equal(agora.ttsProvider, 'openai')
  assert.equal(agora.transport, 'agora')
})
