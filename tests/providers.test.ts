import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const {
  encryptCredential,
  decryptCredential,
  validateCredentialInput,
  saveProviderCredentials,
  credentialStatus,
  resolveCredential,
} = await import('../src/lib/provider-credentials')
const { modelIssue } = await import('../src/lib/provider-catalog')
const { getPool, transaction } = await import('../src/lib/mysql/database')
const { MySQLStore } = await import('../src/lib/mysql/store')
const { verifyDeepgramKey } = await import('../src/lib/provider-checks')

const fake = `test-only-${randomUUID()}`
test('provider credentials and model configuration', async (t) => {
  await t.test(
    'authenticated encryption uses unique IVs and rejects tampering or wrong provider',
    () => {
      const one = encryptCredential('deepgram', 'DEEPGRAM_API_KEY', fake),
        two = encryptCredential('deepgram', 'DEEPGRAM_API_KEY', fake)
      assert.notEqual(one.ciphertext, two.ciphertext)
      assert(!one.ciphertext.includes(fake))
      assert.equal(decryptCredential('deepgram', 'DEEPGRAM_API_KEY', one), fake)
      assert.throws(() => decryptCredential('openai', 'APP_OPENAI_API_KEY', one))
      assert.throws(() =>
        decryptCredential('deepgram', 'DEEPGRAM_API_KEY', {
          ...one,
          authTag: Buffer.alloc(16).toString('base64'),
        }),
      )
    },
  )
  await t.test('credential allowlist rejects unsupported fields and multiline values', () => {
    assert.throws(() => validateCredentialInput('deepgram', { APP_OPENAI_API_KEY: fake }))
    assert.throws(() => validateCredentialInput('deepgram', { DEEPGRAM_API_KEY: 'line1\nline2' }))
    assert.throws(() => validateCredentialInput('unknown', {}))
    assert.deepEqual(validateCredentialInput('deepgram', { DEEPGRAM_API_KEY: '' }).entries, [])
  })
  await t.test(
    'report intents accept no customer while preserving validation and mandatory mutation confirmation',
    async () => {
      const { parseVoiceIntent } = await import('../src/lib/voice-contract')
      assert.deepEqual(parseVoiceIntent({ intent: 'query_report', customer: null }).customer, {
        name: null,
      })
      assert.equal(
        parseVoiceIntent({ intent: 'unknown', reportPeriod: null, notes: 'Namaste!' }).reportPeriod,
        'Day',
      )
      assert.throws(() => parseVoiceIntent({ intent: 'query_report', reportPeriod: 'Year' }))
      assert.throws(() => parseVoiceIntent({ intent: 'record_payment', amount: '100' }))
      assert.throws(() => parseVoiceIntent({ intent: 'add_expense', amount: -100 }))
      assert.throws(() => parseVoiceIntent({ intent: 'query_report', customer: 'invalid' }))
      assert.equal(
        parseVoiceIntent({ intent: 'create_bill', customer: null, requiresConfirmation: false })
          .requiresConfirmation,
        true,
      )
    },
  )
  await t.test('incompatible models and capabilities are rejected', () => {
    assert(modelIssue('deepgram', 'stt', 'gpt-4o-mini'))
    assert(modelIssue('deepgram', 'llm', 'nova-3'))
    assert.equal(modelIssue('deepgram', 'stt', 'nova-3'), null)
    assert.equal(modelIssue('openai', 'stt', 'whisper-1'), null)
    assert(modelIssue('openai', 'stt', 'gpt-4o-mini'))
  })
  await t.test(
    'nullable empty fields and complete JSON fences are accepted without weakening financial validation',
    async () => {
      const { parseVoiceIntentResponse } = await import('../src/lib/voice-contract')
      const parsed = parseVoiceIntentResponse(
        '  \n```JSON\n' +
          JSON.stringify({
            intent: 'query_stock',
            requiresConfirmation: null,
            previousDay: null,
            items: [{ name: 'Rice', quantity: null, unit: null, unitPrice: null }],
            missingFields: null,
          }) +
          '\n```  ',
      )
      assert.equal(parsed.previousDay, false)
      assert.equal(parsed.requiresConfirmation, true)
      assert.equal(parsed.items[0].unit, 'piece')
      assert.deepEqual(parsed.missingFields, [])
      assert.deepEqual(parseVoiceIntentResponse('{"intent":"unknown","items":null}').items, [])
      for (const content of [
        'Here is JSON: {"intent":"query_report"}',
        '{"intent":"record_payment","amount":"500"}',
        '{"intent":"create_bill","items":[{"name":"Rice","quantity":-2}]}',
        '{"intent":"delete_everything"}',
        '{"intent":"query_report","previousDay":"true"}',
        '{"intent":"query_report"} trailing prose',
      ])
        assert.throws(() => parseVoiceIntentResponse(content))
    },
  )
  await t.test(
    'malformed provider intents get one bounded repair attempt and still fail closed if invalid',
    async () => {
      const { extractIntent } = await import('../src/lib/provider-manager')
      const originalFetch = globalThis.fetch,
        originalKey = process.env.SARVAM_API_KEY
      process.env.SARVAM_API_KEY = fake
      let calls = 0
      try {
        globalThis.fetch = async (url, init) => {
          assert.equal(String(url), 'https://api.sarvam.ai/v1/chat/completions')
          assert(init?.signal)
          const body = JSON.parse(String(init?.body))
          assert.equal(body.messages[1].content, 'Synthetic test command')
          calls++
          if (calls === 2) assert.match(body.messages[0].content, /previous attempt failed/)
          return Response.json({
            choices: [
              {
                message: {
                  content:
                    calls === 1
                      ? 'invalid JSON'
                      : '{"intent":"create_bill","requiresConfirmation":false}',
                },
              },
            ],
          })
        }
        assert.equal(
          (await extractIntent('sarvam', 'Synthetic test command')).requiresConfirmation,
          true,
        )
        assert.equal(calls, 2)
        calls = 0
        globalThis.fetch = async () => {
          calls++
          return Response.json({
            choices: [{ message: { content: '{"intent":"record_payment","amount":-50}' } }],
          })
        }
        await assert.rejects(
          extractIntent('sarvam', 'Synthetic test command'),
          (error: any) => error.code === 'INVALID_AI_RESPONSE',
        )
        assert.equal(calls, 2)
        calls = 0
        globalThis.fetch = async () => {
          calls++
          return Response.json({}, { status: 401 })
        }
        await assert.rejects(
          extractIntent('sarvam', 'Synthetic test command'),
          (error: any) => error.code === 'PROVIDER_ERROR',
        )
        assert.equal(calls, 1)
      } finally {
        globalThis.fetch = originalFetch
        if (originalKey === undefined) delete process.env.SARVAM_API_KEY
        else process.env.SARVAM_API_KEY = originalKey
      }
    },
  )
  const rollback = new Error('ROLLBACK_CREDENTIAL_TEST')
  try {
    await transaction(async (connection) => {
      const store = new MySQLStore(connection),
        actor = randomUUID()
      await store.createProfile('superadmins', actor, {
        name: 'Credential test',
        email: `credential-${actor}@example.invalid`,
        active: true,
      })
      await t.test('MySQL stores ciphertext while runtime can resolve the saved key', async () => {
        await saveProviderCredentials('deepgram', { DEEPGRAM_API_KEY: fake }, actor, connection)
        const [rows] = await connection.query<any[]>(
          'SELECT ciphertext,iv,authTag FROM dukaan_provider_secrets WHERE provider=? AND name=?',
          ['deepgram', 'DEEPGRAM_API_KEY'],
        )
        assert.equal(rows.length, 1)
        assert(!JSON.stringify(rows).includes(fake))
        assert.equal(await resolveCredential('deepgram', 'DEEPGRAM_API_KEY', connection), fake)
      })
      await t.test('status is write-only and blank updates preserve the key', async () => {
        await saveProviderCredentials('deepgram', { DEEPGRAM_API_KEY: '' }, actor, connection)
        const status = await credentialStatus('deepgram', connection)
        assert.equal(status.configured, true)
        assert.equal(status.fields[0].source, 'saved')
        assert(!JSON.stringify(status).includes(fake))
        assert(!JSON.stringify(status).includes('ciphertext'))
        assert.equal(await resolveCredential('deepgram', 'DEEPGRAM_API_KEY', connection), fake)
      })
      await t.test(
        'Agora rejects duplicate project values on a partial update before replacing saved credentials',
        async () => {
          const appId = 'a'.repeat(32),
            certificate = 'b'.repeat(32)
          await saveProviderCredentials(
            'agora',
            { AGORA_APP_ID: appId, AGORA_APP_CERTIFICATE: certificate },
            actor,
            connection,
          )
          await assert.rejects(
            saveProviderCredentials('agora', { AGORA_APP_CERTIFICATE: appId }, actor, connection),
            (error: any) => error.code === 'AGORA_DUPLICATE_CREDENTIALS',
          )
          assert.equal(
            await resolveCredential('agora', 'AGORA_APP_CERTIFICATE', connection),
            certificate,
          )
          await assert.rejects(
            saveProviderCredentials('agora', { AGORA_APP_ID: certificate }, actor, connection),
            (error: any) => error.code === 'AGORA_DUPLICATE_CREDENTIALS',
          )
          assert.equal(await resolveCredential('agora', 'AGORA_APP_ID', connection), appId)
        },
      )
      await t.test('provider field mapping is enforced on reads', async () => {
        await assert.rejects(resolveCredential('deepgram', 'APP_OPENAI_API_KEY', connection))
      })
      await t.test(
        'integration deletion is restricted, audited, and preserves sibling entries and shared keys',
        async () => {
          const { deleteIntegration } = await import('../src/lib/delete-integration')
          const admin = { id: actor, collection: 'superadmins', active: true }
          const data = {
            provider: 'deepgram',
            capability: 'stt',
            model: 'nova-3',
            enabled: true,
            isDefault: false,
          }
          const keep = await store.create({
            collection: 'platform-integrations',
            data,
            user: admin,
            overrideAccess: false,
          })
          const duplicate = await store.create({
            collection: 'platform-integrations',
            data,
            user: admin,
            overrideAccess: false,
          })
          await assert.rejects(
            deleteIntegration(
              store,
              { id: actor, collection: 'users', active: true },
              String(duplicate.id),
            ),
          )
          await assert.rejects(
            deleteIntegration(store, { ...admin, active: false }, String(duplicate.id)),
          )
          await deleteIntegration(store, admin, String(duplicate.id))
          await assert.rejects(
            store.findByID({
              collection: 'platform-integrations',
              id: duplicate.id,
              user: admin,
              overrideAccess: false,
            }),
          )
          assert.equal(
            (
              await store.findByID({
                collection: 'platform-integrations',
                id: keep.id,
                user: admin,
                overrideAccess: false,
              })
            ).id,
            keep.id,
          )
          assert.equal(await resolveCredential('deepgram', 'DEEPGRAM_API_KEY', connection), fake)
          const audit = await store.find({
            collection: 'platform-audit-logs',
            where: { actor: { equals: actor }, action: { equals: 'integrations.delete' } },
            user: admin,
            overrideAccess: false,
          })
          assert.equal(audit.totalDocs, 1)
          assert.equal((audit.docs[0].metadata as any).sharedCredentialsPreserved, true)
        },
      )
      throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw error
  }
  await t.test('Deepgram key verification discards upstream private details', async () => {
    const originalFetch = globalThis.fetch
    try {
      globalThis.fetch = async (url, init) => {
        assert.equal(String(url), 'https://api.deepgram.com/v1/auth/token')
        assert.equal(new Headers(init?.headers).get('authorization'), `Token ${fake}`)
        return Response.json({ token: fake, key: fake })
      }
      const result = await verifyDeepgramKey(fake)
      assert.equal(result.verification, 'credentials')
      assert(!JSON.stringify(result).includes(fake))
      globalThis.fetch = async () => Response.json({ echoedSecret: fake }, { status: 401 })
      await assert.rejects(
        verifyDeepgramKey(fake),
        (error: unknown) => error instanceof Error && !JSON.stringify(error).includes(fake),
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })
  await getPool().end()
})
