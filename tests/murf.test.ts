import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  matchingMurfVoice,
  defaultMurfSettings,
  murfSettingsSchema,
  normalizeMurfSettings,
} from '../src/lib/murf-contract'
import { integrationInput } from '../src/lib/platform-validation'
import { uniqueTtsFallback } from '../src/lib/provider-manager'
import { murfSpeechStreamWithKey, murfVoicesWithKey } from '../src/lib/murf'
import { PlatformIntegrations } from '../src/collections/Platform'

test('Murf provider configuration, credential handling, streaming, and access', async (t) => {
  await t.test('Hindi defaults and endpoint/model validation are constrained', () => {
    assert.deepEqual(murfSettingsSchema.parse(defaultMurfSettings), defaultMurfSettings)
    const integration = integrationInput.parse({
      provider: 'murf',
      capability: 'tts',
      model: 'FALCON',
      enabled: false,
      isDefault: false,
      voiceId: 'Namrita',
      locale: 'hi-IN',
      baseUrl: defaultMurfSettings.baseUrl,
      rate: 0,
      pitch: 0,
      sampleRate: 24000,
    })
    assert.equal(integration.provider, 'murf')
    assert.deepEqual(
      normalizeMurfSettings({
        ...integration,
        id: 'saved-integration-id',
        provider: 'murf',
        capability: 'tts',
        lastStatus: 'error',
      } as never),
      defaultMurfSettings,
    )
    assert.throws(() =>
      integrationInput.parse({
        ...integration,
        model: 'falcon-2.1',
        baseUrl: 'wss://example.invalid/stream',
      }),
    )
    assert.throws(() => murfSettingsSchema.parse({ ...defaultMurfSettings, rate: 51 }))
  })

  await t.test(
    'Murf key is allowlisted and authenticated encryption does not reveal it',
    async () => {
      const { encryptCredential, decryptCredential, validateCredentialInput } =
        await import('../src/lib/provider-credentials')
      const previousKey = process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY
      const secret = `murf-test-${Date.now()}-not-a-real-provider-key`
      process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
      try {
        const parsed = validateCredentialInput('murf', { MURF_API_KEY: secret })
        const encrypted = encryptCredential('murf', parsed.entries[0][0], parsed.entries[0][1])
        assert.equal(decryptCredential('murf', 'MURF_API_KEY', encrypted), secret)
        assert(!JSON.stringify(encrypted).includes(secret))
        assert.throws(() => validateCredentialInput('murf', { APP_OPENAI_API_KEY: secret }))
      } finally {
        if (previousKey === undefined) delete process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY
        else process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = previousKey
      }
    },
  )

  await t.test(
    'voice discovery requests Falcon 2.1 and returns Hindi-compatible voices only',
    async () => {
      const previousFetch = globalThis.fetch
      try {
        globalThis.fetch = async (url, init) => {
          assert.equal(String(url), 'https://api.murf.ai/v1/speech/voices?model=falcon-2.1')
          assert.equal(new Headers(init?.headers).get('api-key'), 'synthetic-murf-key')
          return Response.json([
            {
              voiceId: 'Namrita',
              displayName: 'Namrita',
              locale: 'hi-IN',
              supportedLocales: { 'hi-IN': { detail: 'Hindi' } },
            },
            {
              voiceId: 'Ken',
              displayName: 'Ken',
              locale: 'en-US',
              supportedLocales: { 'en-US': { detail: 'English' } },
            },
          ])
        }
        assert.deepEqual(await murfVoicesWithKey('synthetic-murf-key'), [
          { voiceId: 'Namrita', displayName: 'Namrita', locales: ['hi-IN'] },
        ])
      } finally {
        globalThis.fetch = previousFetch
      }
    },
  )

  await t.test(
    'Hindi audio stays streamed and uses the selected India region settings',
    async () => {
      const previousFetch = globalThis.fetch
      let capturedBody: Record<string, unknown> | undefined
      try {
        globalThis.fetch = async (url, init) => {
          assert.equal(String(url), 'https://in.api.murf.ai/v1/speech/stream')
          assert.equal(new Headers(init?.headers).get('api-key'), 'synthetic-murf-key')
          capturedBody = JSON.parse(String(init?.body))
          const bytes = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('audio-chunk'))
              controller.close()
            },
          })
          return new Response(bytes, { headers: { 'Content-Type': 'audio/mpeg' } })
        }
        const response = await murfSpeechStreamWithKey(
          'नमस्ते! आज किस ग्राहक का बिल बनाना है?',
          { ...defaultMurfSettings, baseUrl: 'wss://in.api.murf.ai/v1/speech/stream-input' },
          'synthetic-murf-key',
        )
        assert.equal(response.headers.get('content-type'), 'audio/mpeg')
        assert.equal(await response.text(), 'audio-chunk')
        assert.equal(capturedBody?.text, 'नमस्ते! आज किस ग्राहक का बिल बनाना है?')
        assert.equal(capturedBody?.model, 'falcon-2.1')
        assert.equal(capturedBody?.voiceId, 'Namrita')
        assert.equal(capturedBody?.locale, 'hi-IN')
        assert.equal(capturedBody?.channelType, 'MONO')
        assert.equal(capturedBody?.sampleRate, 24000)
      } finally {
        globalThis.fetch = previousFetch
      }
    },
  )

  await t.test(
    'Murf provider failures are sanitized and fallback selection is explicit',
    async () => {
      const previousFetch = globalThis.fetch
      const secret = 'synthetic-private-key-do-not-return'
      try {
        globalThis.fetch = async () => Response.json({ error: secret }, { status: 403 })
        await assert.rejects(
          murfSpeechStreamWithKey('नमस्ते', defaultMurfSettings, secret),
          (error: unknown) => error instanceof Error && !error.message.includes(secret),
        )
        assert.equal(uniqueTtsFallback([{ provider: 'google' }], 'murf')?.provider, 'google')
        assert.equal(
          uniqueTtsFallback([{ provider: 'openai' }, { provider: 'google' }], 'murf'),
          null,
        )
        assert.equal(uniqueTtsFallback([], 'murf'), null)
      } finally {
        globalThis.fetch = previousFetch
      }
    },
  )

  await t.test(
    'Payload platform integration remains restricted to active Superadmins',
    async () => {
      const create = PlatformIntegrations.access?.create
      assert.equal(typeof create, 'function')
      assert.equal(
        await create!({ req: { user: { collection: 'superadmins', active: true } } } as never),
        true,
      )
      assert.equal(
        await create!({ req: { user: { collection: 'users', active: true } } } as never),
        false,
      )
    },
  )
})

test('Murf catalogue aliases preserve the selected persona and reject ambiguous locale matches', () => {
  const voices = [{ voiceId: 'hi-IN-namrita', locales: ['hi-IN', 'kn-IN'] }]
  assert.equal(matchingMurfVoice(voices, 'Namrita')?.voiceId, 'hi-IN-namrita')
  assert.equal(matchingMurfVoice(voices, 'Namrita')?.locales.includes('en-IN'), false)
  assert.equal(
    matchingMurfVoice([...voices, { voiceId: 'kn-IN-namrita', locales: ['kn-IN'] }], 'Namrita'),
    undefined,
  )
  assert.equal(matchingMurfVoice(voices, 'Unknown'), undefined)
  assert.equal(matchingMurfVoice(voices, 'hi-IN-namrita'), voices[0])
})
