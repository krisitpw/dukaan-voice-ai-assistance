import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { createRequire } from 'node:module'
const { defaultVoiceSettings, voiceSettingsSchema, isExplicitConfirmation } =
  await import('../src/lib/voice/catalog')
const {
  buildAgent,
  rtcClientToken,
  rtcAgentToken,
  agoraCall,
  isEndedAgoraSession,
  ensureMurfAgoraSecret,
} = await import('../src/lib/voice/agora')
const { sarvamTTS, sarvamASR, sarvamTTSStream, sarvamSpeechSchema } =
  await import('../src/lib/voice/sarvam')
const { commandSchema, runCommand } = await import('../src/lib/voice/commands')
const { localAgoraCommand } = await import('../src/lib/voice/conversation')
const { resolveToolOrigin } = await import('../src/lib/voice/tool-origin')
const { loadSession, saveConversation, readConversation, confirmDraft } =
  await import('../src/lib/voice/repository')
const { getStore } = await import('../src/lib/mysql/store')
const { getPool } = await import('../src/lib/mysql/database')
const { modelIssue } = await import('../src/lib/provider-catalog')
const { defaultMurfSettings } = await import('../src/lib/murf-contract')
const require = createRequire(import.meta.url)
const { AccessToken2 } = require('agora-token/src/AccessToken2')
const {
  agoraSnapshot,
  defaultAgoraEngine,
  sarvamSnapshot,
  defaultSarvamEngine,
  agoraEngineSchema,
} = await import('../src/lib/voice/engines')
const agoraSettings = agoraSnapshot(defaultAgoraEngine)
const testMurf = {
  ...defaultMurfSettings,
  id: 'murf-test',
  model: defaultMurfSettings.model,
  isDefault: true,
}
test('voice provider contracts and confirmations', async (t) => {
  await t.test('native and standalone voice/model catalogs are not interchangeable', () => {
    assert.throws(() =>
      voiceSettingsSchema.parse({ ...defaultVoiceSettings, ttsModel: 'bulbul:v4-flash' }),
    )
    assert.throws(() =>
      sarvamSpeechSchema.parse({ text: 'नमस्ते', model: 'bulbul:v3', voice: 'anushka' }),
    )
    assert.throws(() =>
      sarvamSpeechSchema.parse({ text: 'नमस्ते', model: 'bulbul:v4-flash', voice: 'shubh' }),
    )
    assert.equal(
      sarvamSpeechSchema.parse({
        text: 'नमस्ते',
        model: 'bulbul:v4-flash',
        voice: 'ashutosh_hi_conversational',
      }).voice,
      'ashutosh_hi_conversational',
    )
    assert(modelIssue('sarvam', 'llm', 'sarvam-m'))
    assert.equal(modelIssue('sarvam', 'llm', 'sarvam-105b-conversations'), null)
  })
  await t.test(
    'confirmation accepts explicit standalone Hindi/English yes and rejects negation or mixed instructions',
    () => {
      for (const phrase of [
        'हाँ',
        'हां',
        'जी हाँ',
        'yes',
        'yes save it',
        'हाँ, सेव कर दो',
        'हाँ, बिल बना दो',
        'बिल सेव कर दो',
        'yes, save bill',
      ])
        assert(isExplicitConfirmation(phrase))
      for (const phrase of [
        'नहीं',
        'हाँ लेकिन बदलो',
        'yes delete everything',
        'not yes',
        'haan maybe',
      ])
        assert(!isExplicitConfirmation(phrase))
    },
  )
  await t.test(
    'Agora stages use managed credentials only and preserve the shared business tool',
    () => {
      const value = buildAgent(agoraSettings, 'hi', true, undefined, undefined, testMurf)
      assert(!('agent_name' in value), 'ephemeral agent config must omit saved-agent metadata')
      assert.equal(value.pipeline?.asr?.vendor, 'ares')
      assert.equal(value.pipeline?.asr?.language, 'hi-IN')
      assert.equal(value.pipeline?.asr?.model, undefined)
      assert.equal(value.pipeline?.asr?.credential?.mode, 'managed')
      assert(JSON.stringify(value.pipeline?.asr?.params).includes('चीनी'))
      assert.equal(value.pipeline?.tts?.vendor, 'murf')
      assert.equal(value.pipeline?.tts?.params?.model, 'FALCON')
      assert.deepEqual(value.pipeline?.tts?.credential, {
        mode: 'byok',
        fields: { api_key: '$secrets.dukaan_dost_voice.murf_api_key' },
      })
      assert.deepEqual(value.pipeline?.turn_detection?.interruption, { mode: 'start_of_speech' })
      assert(!('advanced_features' in value))
      assert(!('properties' in value))
      assert(!value.pipeline?.llm?.tools)
      const shop = buildAgent(
        agoraSettings,
        'hinglish',
        false,
        { url: 'https://app.example/app-api/voice/tools/test', token: 'test-only-tool-capability' },
        undefined,
        testMurf,
      )
      assert.equal(shop.pipeline?.llm?.tools?.[0].name, 'ShopCommand')
      assert.equal(shop.pipeline?.llm?.tools?.[0].execution.mode, 'sync')
      const localShop = buildAgent(
        agoraSettings,
        'hinglish',
        false,
        undefined,
        undefined,
        testMurf,
        true,
      )
      assert.equal(localShop.pipeline?.asr?.vendor, 'ares')
      assert.equal(localShop.pipeline?.llm?.vendor, 'openai')
      assert.equal(localShop.pipeline?.tts?.vendor, 'murf')
      assert.equal(localShop.pipeline?.llm?.tools, undefined)
      assert.match(
        String(localShop.instructions),
        /Local browser mode: this voice agent supplies speech while the authenticated application handles supported commands/,
      )
      assert.match(
        String(localShop.instructions),
        /Never claim a save succeeded before that app result/,
      )
    },
  )
  await t.test(
    'Agora Murf uses a project secret reference and keeps the key out of agent input',
    () => {
      const settings = agoraSnapshot(
        agoraEngineSchema.parse({ ...defaultAgoraEngine, ttsProvider: 'murf', ttsModel: 'FALCON' }),
      )
      const agent = buildAgent(settings, 'hi', true, undefined, undefined, testMurf)
      assert.equal(agent.pipeline?.tts?.vendor, 'murf')
      assert.equal(agent.pipeline?.tts?.url, defaultMurfSettings.baseUrl)
      assert.deepEqual(agent.pipeline?.tts?.credential, {
        mode: 'byok',
        fields: { api_key: '$secrets.dukaan_dost_voice.murf_api_key' },
      })
      assert.equal(agent.pipeline?.tts?.params?.model, 'FALCON')
      assert.equal(agent.pipeline?.tts?.params?.voiceId, 'Namrita')
      assert.equal(agent.pipeline?.tts?.params?.locale, 'hi-IN')
      assert(!JSON.stringify(agent).includes('MURF_API_KEY'))
      assert.equal(agent.pipeline?.asr?.vendor, 'ares')
    },
  )
  await t.test('Agora cannot be configured to depend on Deepgram', () => {
    assert.throws(() => agoraEngineSchema.parse({ ...defaultAgoraEngine, asrProvider: 'deepgram' }))
    assert.equal(agoraSettings.asrProvider, 'ares')
  })
  await t.test('shop voice commands can keep spoken quantities and bill edits structured', () => {
    const add = commandSchema.parse({
      action: 'add_bill_items',
      items: [{ name: 'चीनी', quantity: 'आधा किलो', unit: 'kg', unitPrice: 'पचास रुपये' }],
    })
    assert.equal(add.items[0].quantity, 'आधा किलो')
    assert.equal(add.items[0].unitPrice, 'पचास रुपये')
    assert.equal(
      commandSchema.parse({ action: 'update_bill_item', query: 'चीनी' }).action,
      'update_bill_item',
    )
    assert.equal(commandSchema.parse({ action: 'get_bill_total' }).action, 'get_bill_total')
    assert.equal(commandSchema.parse({ action: 'clear_bill' }).action, 'clear_bill')
  })
  await t.test('Agora ARES agent initializes without a Deepgram key', () => {
    const previous = process.env.DEEPGRAM_API_KEY,
      previousOpenAi = process.env.APP_OPENAI_API_KEY
    delete process.env.DEEPGRAM_API_KEY
    delete process.env.APP_OPENAI_API_KEY
    try {
      const agent = buildAgent(agoraSettings, 'hinglish', true, undefined, undefined, testMurf)
      assert.equal(agent.pipeline?.asr?.vendor, 'ares')
      assert.equal(agent.pipeline?.asr?.language, 'hi-IN')
      assert.equal(agent.pipeline?.tts?.vendor, 'murf')
    } finally {
      if (previous === undefined) delete process.env.DEEPGRAM_API_KEY
      else process.env.DEEPGRAM_API_KEY = previous
      if (previousOpenAi === undefined) delete process.env.APP_OPENAI_API_KEY
      else process.env.APP_OPENAI_API_KEY = previousOpenAi
    }
  })
  await t.test('Sarvam cannot be configured inside an Agora agent', () => {
    assert.throws(
      () => buildAgent(sarvamSnapshot(defaultSarvamEngine), 'hi', true),
      (error: any) => error.code === 'ENGINE_MISMATCH',
    )
    assert.throws(() => agoraEngineSchema.parse({ ...defaultAgoraEngine, asrProvider: 'sarvam' }))
    assert.throws(() => agoraEngineSchema.parse({ ...defaultAgoraEngine, llmProvider: 'sarvam' }))
    const serialized = JSON.stringify(
      buildAgent(agoraSettings, 'hi', true, undefined, undefined, testMurf),
    )
    assert(!serialized.includes('api.sarvam.ai'))
    assert(!serialized.includes('sarvam_api_key'))
    assert(serialized.includes('$secrets.dukaan_dost_voice.murf_api_key'))
  })
  await t.test(
    'browser tokens have RTC/RTM privileges without the server-only ConvoAI service',
    () => {
      const app = '1'.repeat(32),
        cert = '2'.repeat(32),
        client = rtcClientToken(app, cert, 'voice-test', '1001'),
        agent = rtcAgentToken(app, cert, 'voice-test', '2001')
      const userParser = new AccessToken2(),
        agentParser = new AccessToken2()
      assert(userParser.from_string(client))
      assert(agentParser.from_string(agent))
      const userTypes = userParser.services.map((service: { __type: number }) => service.__type),
        agentTypes = agentParser.services.map((service: { __type: number }) => service.__type)
      assert(userTypes.includes(1))
      assert(userTypes.includes(2))
      assert(!userTypes.includes(9))
      assert(agentTypes.includes(9))
      assert.equal(userParser.expire, 900)
    },
  )
  await t.test(
    'duplicated Agora project credentials are rejected locally without exposing either value',
    async () => {
      const { validateAgoraProjectCredentials } = await import('../src/lib/integration-validation')
      const fake = 'c'.repeat(32)
      assert.throws(
        () => validateAgoraProjectCredentials(fake, fake),
        (error: any) =>
          error.code === 'AGORA_DUPLICATE_CREDENTIALS' && !error.message.includes(fake),
      )
      assert.doesNotThrow(() => validateAgoraProjectCredentials(fake, 'd'.repeat(32)))
    },
  )
  await t.test('SDK errors never expose raw provider bodies or credentials', async () => {
    assert(isEndedAgoraSession({ statusCode: 409, body: { reason: 'TaskNotRunning' } }))
    assert(isEndedAgoraSession({ statusCode: 404, body: { reason: 'TaskNotFound' } }))
    assert(!isEndedAgoraSession({ statusCode: 401, body: { reason: 'InvalidToken' } }))
    assert(!isEndedAgoraSession({ statusCode: 400, body: { reason: 'InvalidFieldValue' } }))
    await assert.rejects(
      agoraCall(async () => {
        throw {
          statusCode: 401,
          body: { secret: 'synthetic-must-not-echo' },
          headers: { Authorization: 'private' },
        }
      }),
      (error) =>
        error instanceof Error &&
        error.message.includes('401') &&
        !error.message.includes('synthetic-must-not-echo'),
    )
    await assert.rejects(
      agoraCall(async () => {
        throw {
          statusCode: 400,
          body: {
            reason: 'InvalidFieldValue',
            detail:
              'Invalid value at /pipeline/llm/url: Provider endpoint is not approved. synthetic-private-must-not-echo',
          },
        }
      }),
      (error: any) =>
        error.code === 'AGORA_ENDPOINT_NOT_APPROVED' &&
        error.message.includes('managed configuration') &&
        !error.message.includes('synthetic-private-must-not-echo'),
    )
    assert.throws(() => commandSchema.parse({ action: 'sql', query: 'DROP TABLE bills' }))
    assert.throws(() => commandSchema.parse({ action: 'draft_bill', confirmed: true }))
  })
  await t.test('Murf BYOK provisions the Agora secret set before writing its key', async () => {
    const calls: string[] = []
    const client = {
      secrets: {
        get: async () => {
          calls.push('get')
          throw { statusCode: 404, body: { reason: 'ResourceNotFound' } }
        },
        create: async (input: any) => {
          calls.push(`create:${input.name}:${Object.keys(input.secrets).join(',')}`)
          return { name: input.name }
        },
        setKey: async () => {
          calls.push('setKey')
        },
      },
    }
    await ensureMurfAgoraSecret(client as any, 'a'.repeat(32), 'synthetic-murf-key', {
      requestId: 'voice-start-test',
    })
    assert.deepEqual(calls, ['get', 'create:dukaan_dost_voice:murf_api_key'])
  })
  await t.test(
    'Agora startup diagnostics retain upstream status and reason without secrets',
    async () => {
      const originalError = console.error
      console.error = () => {}
      try {
        await assert.rejects(
          agoraCall(
            async () => {
              throw {
                statusCode: 403,
                requestId: 'agora-request-test',
                body: { reason: 'ServiceNotEnabled', detail: 'Conversational AI is disabled.' },
                headers: { Authorization: 'synthetic-private-token' },
              }
            },
            { requestId: 'voice-start-test', stage: 'session_start' },
          ),
          (error: any) =>
            error.status === 403 &&
            error.code === 'AGORA_SERVICENOTENABLED' &&
            error.details.stage === 'session_start' &&
            error.details.agoraRequestId === 'agora-request-test' &&
            !JSON.stringify(error.details).includes('synthetic-private-token'),
        )
      } finally {
        console.error = originalError
      }
    },
  )
  await t.test('localhost runs ARES sessions without remote shop callbacks', () => {
    assert.deepEqual(
      resolveToolOrigin({ NODE_ENV: 'development', APP_PUBLIC_URL: 'http://localhost:3000' }),
      { mode: 'local' },
    )
    assert.deepEqual(resolveToolOrigin({ NODE_ENV: 'development' }), { mode: 'local' })
    assert.throws(() =>
      resolveToolOrigin({ NODE_ENV: 'production', APP_PUBLIC_URL: 'http://localhost:3000' }),
    )
    assert.deepEqual(
      resolveToolOrigin({ NODE_ENV: 'production', APP_PUBLIC_URL: 'https://shop.example.com' }),
      { mode: 'remote', origin: 'https://shop.example.com' },
    )
    const command = localAgoraCommand(
      'रमेश के लिए बिल बना दो। दो किलो चीनी पचास रुपये किलो और एक किलो आटा चालीस रुपये किलो',
    )
    assert.equal(command.action, 'draft_bill')
    assert.equal(command.customerName, 'रमेश')
    assert.deepEqual(command.items, [
      { name: 'चीनी', quantity: 2, unit: 'kg', unitPrice: 50 },
      { name: 'आटा', quantity: 1, unit: 'kg', unitPrice: 40 },
    ])
  })
})
test('Sarvam adapter requests (mocked provider; no live audio)', async (t) => {
  // Credential resolution normally checks saved secrets before environment values.
  // Mock that read as well as HTTP; adapter tests must never touch the app DB.
  t.mock.method(getPool(), 'query', async (sql: string, args: unknown[]) => {
    assert.match(sql, /^SELECT ciphertext, iv, authTag FROM dukaan_provider_secrets/)
    assert.deepEqual(args, ['sarvam', 'SARVAM_API_KEY'])
    return [[], []]
  })
  const originalFetch = globalThis.fetch,
    originalKey = process.env.SARVAM_API_KEY
  process.env.SARVAM_API_KEY = 'synthetic-voice-test-only'
  try {
    await t.test(
      'v3/v4 speech uses the standalone text/language contract with compatible voices',
      async () => {
        const wav = Buffer.alloc(48)
        wav.write('RIFF')
        wav.write('WAVE', 8)
        globalThis.fetch = async (url, init) => {
          assert.equal(String(url), 'https://api.sarvam.ai/text-to-speech')
          assert(new Headers(init?.headers).get('api-subscription-key'))
          const body = JSON.parse(String(init?.body))
          assert.equal(body.text, 'नमस्ते')
          assert.equal(body.language_code, 'hi-IN')
          assert(!('inputs' in body))
          assert(!('pitch' in body))
          assert(!('loudness' in body))
          return Response.json({ audios: [wav.toString('base64')] })
        }
        for (const [model, voice] of [
          ['bulbul:v3', 'shubh'],
          ['bulbul:v3', 'priya'],
          ['bulbul:v4-flash', 'ishita_enhi_customer'],
        ] as const) {
          const blob = await sarvamTTS({ text: 'नमस्ते', model, voice })
          assert.equal(blob.type, 'audio/wav')
          assert.equal(blob.size, 48)
        }
      },
    )
    await t.test(
      'ASR preserves native transcript and supports separate auto-detection configuration',
      async () => {
        globalThis.fetch = async (url, init) => {
          assert.equal(String(url), 'https://api.sarvam.ai/speech-to-text')
          const body = init!.body as FormData
          assert.equal(body.get('model'), 'saaras:v4')
          assert.equal(body.get('language_code'), 'unknown')
          return Response.json({ transcript: 'दो किलो rice डाल दो', language_code: 'hi-IN' })
        }
        assert.equal(
          (await sarvamASR(new Blob(['synthetic'], { type: 'audio/webm' }), 'saaras:v4', 'unknown'))
            .transcript,
          'दो किलो rice डाल दो',
        )
      },
    )
    await t.test(
      'Chrome codec-qualified recordings are forwarded with the accepted base MIME without changing audio',
      async () => {
        const bytes = new Uint8Array([1, 2, 3, 4])
        globalThis.fetch = async (input, init) => {
          assert.equal(String(input), 'https://api.sarvam.ai/speech-to-text')
          const file = (init!.body as FormData).get('file') as File
          assert.equal(file.type, 'audio/webm')
          assert.equal(file.name, 'recording.webm')
          assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes)
          return Response.json({ transcript: 'नमस्ते', language_code: 'hi-IN' })
        }
        assert.equal(
          (
            await sarvamASR(
              new Blob([bytes], { type: 'audio/webm;codecs=opus' }),
              'saaras:v4',
              'hi-IN',
            )
          ).transcript,
          'नमस्ते',
        )
      },
    )
    await t.test(
      'Sarvam streaming uses only its official binary endpoint and retries a transient failure once',
      async () => {
        let attempts = 0
        globalThis.fetch = async (input, init) => {
          assert.equal(String(input), 'https://api.sarvam.ai/text-to-speech/stream')
          const body = JSON.parse(String(init?.body))
          assert.equal(body.output_audio_codec, 'mp3')
          assert.equal(body.model, 'bulbul:v3')
          assert.equal(body.language_code, 'hi-IN')
          assert(!('credential' in body))
          attempts++
          return attempts === 1
            ? new Response('', { status: 503 })
            : new Response(new Uint8Array([1, 2, 3, 4]), {
                headers: { 'Content-Type': 'audio/mpeg' },
              })
        }
        const stream = await sarvamTTSStream({ text: 'नमस्ते', model: 'bulbul:v3', voice: 'shubh' })
        assert.equal((await new Response(stream).arrayBuffer()).byteLength, 4)
        assert.equal(attempts, 2)
      },
    )
    await t.test(
      'upstream errors and empty audio are rejected without echoing private responses',
      async () => {
        globalThis.fetch = async () => Response.json({ secret: 'never-echo-this' }, { status: 403 })
        await assert.rejects(
          sarvamTTS({ text: 'नमस्ते', model: 'bulbul:v3', voice: 'shubh' }),
          (error) => error instanceof Error && !error.message.includes('never-echo-this'),
        )
        await assert.rejects(sarvamASR(new Blob([])))
      },
    )
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.SARVAM_API_KEY
    else process.env.SARVAM_API_KEY = originalKey
  }
})
test('official Platform SDK lifecycle uses saved agents, sessions, idempotency and token updates (mocked HTTP)', async () => {
  const { AgoraClient, Area } = await import('agora-agents'),
    agentId = randomUUID(),
    sessionId = 'a'.repeat(32),
    requests: Array<{ path: string; method: string; body: any; key: string | null }> = []
  const client = new AgoraClient({
    area: Area.US,
    appId: '1'.repeat(32),
    appCertificate: '2'.repeat(32),
    maxRetries: 0,
    v3: { baseUrl: 'https://preview.ai.agora.io' },
    fetch: async (input, init) => {
      const url = new URL(String(input)),
        method = init?.method || 'GET',
        body = init?.body ? JSON.parse(String(init.body)) : null
      assert.equal(url.origin, 'https://preview.ai.agora.io')
      assert(url.pathname.startsWith('/conversational-ai/v1/projects/'))
      requests.push({
        path: url.pathname,
        method,
        body,
        key: new Headers(init?.headers).get('Idempotency-Key'),
      })
      const headers = { 'Content-Type': 'application/json', ETag: '"voice-test-etag"' }
      if (url.pathname.endsWith('/agents'))
        return Response.json(
          { agent_id: agentId, agent_name: 'Dukaan Hindi Assistant', create_ts: 1, update_ts: 1 },
          { headers },
        )
      if (url.pathname.endsWith('/stop')) return Response.json({}, { headers })
      if (method === 'PATCH')
        return Response.json({ agent_session_id: sessionId, update_ts: 2 }, { headers })
      if (method === 'GET')
        return Response.json(
          { agent_session_id: sessionId, status: 'RUNNING', start_ts: 1, stop_ts: null },
          { headers },
        )
      return Response.json(
        { agent_session_id: sessionId, status: 'STARTING', create_ts: 1 },
        { headers },
      )
    },
  })
  const agent = await client.v3.agents.create({
    ...buildAgent(agoraSettings, 'hi', true, undefined, undefined, testMurf),
    agent_name: 'Dukaan Hindi Assistant',
  })
  const key = randomUUID()
  const session = await client.v3.sessions.start({
    agent_id: agent.agent_id,
    idempotencyKey: key,
    transport: {
      type: 'rtc',
      channel: 'voice-contract',
      uid: '2001',
      subscribe_uids: ['1001'],
      token: 'synthetic-rtc-only',
    },
    lifecycle: { max_duration_ms: 60000, idle_timeout_ms: 10000 },
    data_policy: { retention: 'none' },
  })
  assert.equal(session.status, 'STARTING')
  assert.equal(requests[1].key, key)
  assert.equal(requests[1].body.data_policy.retention, 'none')
  assert(!('properties' in requests[1].body))
  await client.v3.sessions.update({
    agentSessionId: session.agent_session_id,
    transport: { token: 'synthetic-renewed' },
  })
  assert.equal(requests[2].body.transport.token, 'synthetic-renewed')
  assert.equal(
    (await client.v3.sessions.get({ agentSessionId: session.agent_session_id })).status,
    'RUNNING',
  )
  await client.v3.sessions.stop({ agentSessionId: session.agent_session_id })
  assert(requests.at(-1)!.path.endsWith(`/sessions/${sessionId}/stop`))
  const ephemeralAgent = buildAgent(agoraSettings, 'hi', true, undefined, undefined, testMurf)
  await client.v3.sessions.startEphemeral({
    transport: {
      type: 'rtc',
      channel: 'voice-contract-ephemeral',
      uid: '2002',
      subscribe_uids: ['1001'],
      token: 'synthetic-rtc-only',
    },
    agent: ephemeralAgent,
  })
  assert(requests.at(-1)!.path.endsWith('/sessions/ephemeral'))
  assert(!('agent_name' in requests.at(-1)!.body.agent))
})
test('voice drafts use existing scoped transactional business services', async (t) => {
  assertTestDatabase()
  const rollback = new Error('ROLLBACK_VOICE_FIXTURES'),
    store = await getStore()
  try {
    await store.transaction(async (tx) => {
      const owner = randomUUID(),
        otherOwner = randomUUID()
      for (const id of [owner, otherOwner])
        await tx.createProfile('users', id, {
          email: `voice-${id}@example.invalid`,
          name: 'Voice fixture',
          active: true,
        })
      const shop = await tx.create({
          collection: 'shops',
          overrideAccess: true,
          data: { name: 'Voice fixture', owner, phone: '+919000000090' },
        }),
        otherShop = await tx.create({
          collection: 'shops',
          overrideAccess: true,
          data: { name: 'Other voice fixture', owner: otherOwner, phone: '+919000000091' },
        })
      const plan = await tx.create({
        collection: 'plans',
        overrideAccess: true,
        data: {
          name: 'Voice plan',
          code: `voice-${randomUUID()}`,
          price: 0,
          currency: 'INR',
          billingCycle: 'trial',
          durationDays: 1,
          voiceMinutes: 10,
          aiRequests: 20,
          maxUsers: 1,
          maxShops: 1,
          maxProducts: 10,
          maxBills: 10,
          whatsappEnabled: false,
          reportsEnabled: true,
          active: true,
        },
      })
      await tx.create({
        collection: 'subscriptions',
        overrideAccess: true,
        data: {
          shop: shop.id,
          plan: plan.id,
          status: 'trial',
          startsAt: new Date(Date.now() - 1000).toISOString(),
          endsAt: new Date(Date.now() + 86400000).toISOString(),
          paymentStatus: 'waived',
        },
      })
      const user = {
          id: owner,
          name: 'Voice fixture',
          email: `voice-${owner}@example.invalid`,
          collection: 'users' as const,
          shop: shop.id,
          active: true,
          role: 'owner' as const,
          language: 'hi' as const,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        other = { ...user, id: otherOwner, shop: otherShop.id }
      const rice = await tx.create({
          collection: 'products',
          overrideAccess: false,
          user,
          data: { name: 'Rice', sku: 'RICE-VOICE', unit: 'kg', salePrice: 60, stock: 10 },
        }),
        sugar = await tx.create({
          collection: 'products',
          overrideAccess: false,
          user,
          data: { name: 'Sugar', sku: 'SUGAR-VOICE', unit: 'kg', salePrice: 45, stock: 10 },
        })
      await tx.create({
        collection: 'customers',
        user,
        overrideAccess: false,
        data: { name: 'रमेश', phone: '+919000000003' },
      })
      const cx = tx.getTransactionConnection(),
        sessionId = randomUUID()
      await cx.execute(
        "INSERT INTO dukaan_voice_sessions (id,shop,userId,requestId,transport,mode,status,config,channel,clientUid,agentUid,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?, 'browser','shop','active',?,'voice-test','1001','2001',DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 600 SECOND),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
        [
          sessionId,
          shop.id,
          owner,
          randomUUID(),
          JSON.stringify({ engine: 'sarvam', settings: sarvamSnapshot(defaultSarvamEngine) }),
        ],
      )
      const row = await loadSession(user, sessionId, tx),
        context = { history: [], revision: 0 } as import('../src/lib/voice/repository').Conversation
      await t.test(
        'multi-turn bill context preserves customer, quantities, prices and totals without creating records',
        async () => {
          await runCommand(
            user,
            commandSchema.parse({ action: 'draft_bill', customerName: 'रमेश' }),
            context,
            tx,
          )
          const reply = await runCommand(
            user,
            commandSchema.parse({
              action: 'add_bill_items',
              items: [
                { name: 'चावल', quantity: 2, unit: 'kg', unitPrice: 60 },
                { name: 'चीनी', quantity: 1, unit: 'kg', unitPrice: 45 },
              ],
            }),
            context,
            tx,
          )
          assert.equal(context.draft!.data.customerName, 'रमेश')
          assert(reply.response.includes('165'))
          assert.equal(
            (await tx.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
            0,
          )
          await saveConversation(tx, row, context)
          const [stored] = await cx.query<any[]>(
            'SELECT context FROM dukaan_voice_sessions WHERE id=?',
            [sessionId],
          )
          assert(!JSON.stringify(stored[0].context).includes('रमेश'))
          assert.equal(readConversation(await loadSession(user, sessionId, tx)).draft?.revision, 2)
        },
      )
      await t.test('sessions are scoped to both shop and authenticated user', async () => {
        await assert.rejects(loadSession(other, sessionId, tx))
        await assert.rejects(loadSession({ ...user, id: otherOwner }, sessionId, tx))
      })
      await t.test('negation and stale draft revisions cannot save financial records', async () => {
        await assert.rejects(confirmDraft(user, sessionId, 2, 'नहीं', undefined, tx))
        await assert.rejects(confirmDraft(user, sessionId, 1, 'yes', undefined, tx))
        assert.equal(
          (await tx.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
          0,
        )
      })
      await t.test(
        'confirmation saves once and repeated confirmation returns the same record',
        async () => {
          const first = await confirmDraft(user, sessionId, 2, 'हाँ', undefined, tx),
            second = await confirmDraft(user, sessionId, 2, 'yes', undefined, tx)
          assert.equal(first.recordId, second.recordId)
          assert.equal(second.replayed, true)
          assert.equal(
            (await tx.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
            1,
          )
          const bill = await tx.findByID({
            collection: 'bills',
            id: first.recordId,
            user,
            overrideAccess: false,
          })
          assert.equal(bill.total, 165)
          assert.equal(
            (
              await tx.findByID({
                collection: 'products',
                id: rice.id,
                user,
                overrideAccess: false,
              })
            ).stock,
            8,
          )
        },
      )
      await t.test(
        'test sessions cannot save even complete drafts or an explicit yes',
        async () => {
          await cx.execute("UPDATE dukaan_voice_sessions SET mode='test' WHERE id=?", [sessionId])
          await assert.rejects(confirmDraft(user, sessionId, 2, 'yes', undefined, tx))
          await cx.execute("UPDATE dukaan_voice_sessions SET mode='shop' WHERE id=?", [sessionId])
        },
      )
      await t.test(
        'stock unit conversions and linked catalog prices preserve rupee totals',
        async () => {
          const draftContext = {
            history: [],
            revision: 0,
          } as import('../src/lib/voice/repository').Conversation
          await runCommand(
            user,
            commandSchema.parse({
              action: 'draft_bill',
              items: [{ name: 'Sugar', quantity: 500, unit: 'g', unitPrice: 0.045 }],
            }),
            draftContext,
            tx,
          )
          const item = (draftContext.draft!.data.items as any[])[0]
          assert.equal(item.quantity, 0.5)
          assert.equal(item.unitPrice, 45)
          await runCommand(
            user,
            commandSchema.parse({ action: 'remove_bill_item', query: 'चीनी' }),
            draftContext,
            tx,
          )
          assert.equal((draftContext.draft!.data.items as any[]).length, 0)
        },
      )
      await t.test('read-only voice tools report actual scoped totals and inventory', async () => {
        const report = await runCommand(
          user,
          commandSchema.parse({ action: 'report' }),
          context,
          tx,
        )
        assert.equal((report.data as { sales: number }).sales, 165)
        const stock = await runCommand(
          user,
          commandSchema.parse({ action: 'stock', query: 'rice' }),
          context,
          tx,
        )
        assert(stock.response.includes('8 kg'))
        const foreign = await runCommand(
          other,
          commandSchema.parse({ action: 'stock', query: 'rice' }),
          context,
          tx,
        )
        assert.equal((foreign.data as unknown[]).length, 0)
      })
      await t.test(
        'both engine identities share catalog pricing, tenant isolation, confirmation and idempotent saves',
        async () => {
          const { executeVoiceCommand } = await import('../src/lib/voice/assistant')
          for (const engine of ['sarvam', 'agora'] as const) {
            const id = randomUUID(),
              settings = engine === 'sarvam' ? sarvamSnapshot(defaultSarvamEngine) : agoraSettings
            await cx.execute(
              "INSERT INTO dukaan_voice_sessions (id,shop,userId,requestId,transport,mode,status,config,channel,clientUid,agentUid,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,'test','active',?,'fixture','u_test','a_test',DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 600 SECOND),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
              [
                id,
                shop.id,
                owner,
                randomUUID(),
                engine === 'sarvam' ? 'browser' : 'agora',
                JSON.stringify({ engine, settings }),
              ],
            )
            const engineContext = {
              history: [],
              revision: 0,
            } as import('../src/lib/voice/repository').Conversation
            await executeVoiceCommand(
              engine,
              user,
              { action: 'draft_bill', items: [{ name: 'Rice', quantity: 1, unit: 'kg' }] },
              engineContext,
              tx,
            )
            assert.equal((engineContext.draft!.data.items as any[])[0].unitPrice, 60)
            await saveConversation(tx, await loadSession(user, id, tx), engineContext)
            await assert.rejects(loadSession(other, id, tx))
            await assert.rejects(
              confirmDraft(user, id, engineContext.revision, 'हाँ', undefined, tx),
            )
            await cx.execute("UPDATE dukaan_voice_sessions SET mode='shop' WHERE id=?", [id])
            const saved = await confirmDraft(user, id, engineContext.revision, 'हाँ', undefined, tx)
            const repeated = await confirmDraft(
              user,
              id,
              engineContext.revision,
              'हाँ',
              undefined,
              tx,
            )
            assert.equal(saved.recordId, repeated.recordId)
            assert.equal(repeated.replayed, true)
            await cx.execute("UPDATE dukaan_voice_sessions SET status='stopped' WHERE id=?", [id])
          }
        },
      )
      throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw error
  }
})
test.after(async () => {
  await getPool().end()
})
