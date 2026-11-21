// No .env loading, database connection or provider request: exercise the routing boundary.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api-error'
import type { VoiceUser, Conversation } from '../src/lib/voice/repository'

test('local voice uses shared structured understanding for natural app commands and validates model proposals', async (t) => {
  let provider = 'openai'
  const priorSetting = process.env.DUKAAN_COMMAND_LLM_PROVIDER
  delete process.env.DUKAAN_COMMAND_LLM_PROVIDER
  let available = true,
    proposals: unknown = { action: 'navigate', screen: 'reports' }
  const calls: { text: string; prompt: string }[] = []
  t.mock.module('../src/lib/provider-manager.ts', {
    namedExports: {
      activeProvider: async () => {
        if (!available) throw new ApiError(503, 'SERVICE_DISABLED', 'Disabled')
        return { provider, model: 'configured-model' }
      },
      extractIntent: async () => {
        throw new Error('Legacy intent interpreter must not handle full app commands')
      },
      extractStructuredCommand: async (
        _provider: string,
        text: string,
        _model: string,
        prompt: string,
        validate: (v: unknown) => unknown,
      ) => {
        calls.push({ text, prompt })
        return validate(proposals)
      },
    },
  })
  t.mock.module('../src/lib/subscriptions.ts', {
    namedExports: {
      trackService: async (
        _shop: string,
        _capability: string,
        _provider: string,
        _units: number,
        run: () => Promise<unknown>,
      ) => run(),
    },
  })
  const { understandShopCommand } = await import('../src/lib/command-understanding')
  const user = { id: 'owner', shop: 'shop-one', language: 'hi' } as VoiceUser
  const context: Conversation = { history: [], revision: 0 }
  assert.equal((await understandShopCommand(user, 'reports kholo', context)).action, 'navigate')
  assert.equal(calls.length, 0)
  assert.equal(
    (await understandShopCommand(user, 'कृपया बिक्री का विश्लेषण वाला पन्ना दिखाइए', context)).action,
    'insights',
  )
  assert.equal(
    (await understandShopCommand(user, 'कृपया मेरा हिसाब वाला पन्ना दिखा दीजिए', context)).screen,
    'reports',
  )
  assert.match(calls[0].prompt, /request_save only/)
  assert.match(calls[0].prompt, /Current draft/)
  proposals = { action: 'draft_bill', fields: { shop: 'other-shop' } }
  await assert.rejects(understandShopCommand(user, 'कृपया मेरी मदद कीजिए', context))
  proposals = { action: 'write_sql', query: 'unsafe' }
  await assert.rejects(understandShopCommand(user, 'कृपया मेरी मदद कीजिए', context))
  proposals = { action: 'navigate', screen: 'reports' }
  provider = 'sarvam'
  const before = calls.length
  assert.equal(
    (await understandShopCommand(user, 'कृपया मेरा हिसाब वाला पन्ना दिखा दीजिए', context)).action,
    'chat',
  )
  assert.equal(
    calls.length,
    before,
    'A global Sarvam default must not silently interpret text commands',
  )
  process.env.DUKAAN_COMMAND_LLM_PROVIDER = 'sarvam'
  assert.equal(
    (await understandShopCommand(user, 'कृपया मेरा हिसाब वाला पन्ना दिखा दीजिए', context)).action,
    'navigate',
  )
  delete process.env.DUKAAN_COMMAND_LLM_PROVIDER
  if (priorSetting !== undefined) process.env.DUKAAN_COMMAND_LLM_PROVIDER = priorSetting
  available = false
  const response = await understandShopCommand(user, 'कृपया मेरी मदद कीजिए', context)
  assert.equal(response.action, 'chat')
  assert.match(response.response!, /स्थानीय मोड|व्यवस्थापक/)
})
