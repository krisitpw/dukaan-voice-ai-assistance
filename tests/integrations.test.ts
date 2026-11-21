import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto'
const { parseFirebaseConfiguration, normalizeIntegrationCredential } =
  await import('../src/lib/integration-validation')
const { validWebhookSignature, validVerifyToken, checkWhatsAppAccount } =
  await import('../src/lib/whatsapp')
const { saveProviderCredentials, credentialStatus, resolveCredential } =
  await import('../src/lib/provider-credentials')
const { getPool, transaction } = await import('../src/lib/mysql/database')
const { MySQLStore } = await import('../src/lib/mysql/store')
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString()
const service = JSON.stringify({
  type: 'service_account',
  project_id: 'test-project',
  client_email: 'test@test-project.iam.gserviceaccount.com',
  private_key: privateKey,
})
const web = JSON.stringify({
  apiKey: 'test-public-key',
  authDomain: 'test-project.firebaseapp.com',
  projectId: 'test-project',
  appId: '1:123:web:abc',
})
test('WhatsApp and Firebase integration boundaries', async (t) => {
  await t.test(
    'Firebase pairs project configurations and rejects private keys in public config',
    () => {
      assert.equal(parseFirebaseConfiguration(service, web).config.projectId, 'test-project')
      assert.throws(() =>
        parseFirebaseConfiguration(
          service,
          JSON.stringify({ ...JSON.parse(web), projectId: 'wrong' }),
        ),
      )
      assert.throws(() =>
        normalizeIntegrationCredential(
          'FIREBASE_WEB_CONFIG_JSON',
          JSON.stringify({ ...JSON.parse(web), private_key: privateKey }),
        ),
      )
      assert.throws(() =>
        parseFirebaseConfiguration(
          JSON.stringify({ ...JSON.parse(service), private_key: 'bad' }),
          web,
        ),
      )
    },
  )
  await t.test('WhatsApp webhook rejects absent, malformed and tampered signatures', () => {
    const raw = JSON.stringify({ object: 'whatsapp_business_account' }),
      secret = 'a'.repeat(32),
      signature = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')
    assert(validWebhookSignature(raw, signature, secret))
    assert(!validWebhookSignature(raw + ' ', signature, secret))
    assert(!validWebhookSignature(raw, null, secret))
    assert(!validWebhookSignature(raw, 'sha256=short', secret))
    assert(validVerifyToken('test-token', 'test-token'))
    assert(!validVerifyToken('other', 'test-token'))
  })
  const rollback = new Error('ROLLBACK_INTEGRATIONS')
  try {
    await transaction(async (connection) => {
      const store = new MySQLStore(connection),
        actor = randomUUID()
      await store.createProfile('superadmins', actor, {
        name: 'Integration fixture',
        email: `integration-${actor}@example.invalid`,
        active: true,
      })
      await t.test(
        'WhatsApp readiness distinguishes messaging from optional webhook fields',
        async () => {
          await saveProviderCredentials(
            'whatsapp',
            {
              WHATSAPP_ACCESS_TOKEN: 'synthetic-test-token',
              WHATSAPP_PHONE_NUMBER_ID: '123456789',
            },
            actor,
            connection,
          )
          const status = await credentialStatus('whatsapp', connection)
          assert.equal(status.configured, true)
          assert(
            status.fields.find((field) => field.name === 'WHATSAPP_APP_SECRET')?.required === false,
          )
          assert(!JSON.stringify(status).includes('synthetic-test-token'))
        },
      )
      await t.test(
        'Firebase JSON is encrypted, validated and preserved on blank save',
        async () => {
          await saveProviderCredentials(
            'firebase',
            { FIREBASE_SERVICE_ACCOUNT_JSON: service, FIREBASE_WEB_CONFIG_JSON: web },
            actor,
            connection,
          )
          await saveProviderCredentials(
            'firebase',
            { FIREBASE_SERVICE_ACCOUNT_JSON: '' },
            actor,
            connection,
          )
          const status = await credentialStatus('firebase', connection)
          assert.equal(status.configured, true)
          assert(!JSON.stringify(status).includes(privateKey))
          assert.equal(
            JSON.parse(
              await resolveCredential('firebase', 'FIREBASE_SERVICE_ACCOUNT_JSON', connection),
            ).project_id,
            'test-project',
          )
          await assert.rejects(
            store.transaction(async () =>
              saveProviderCredentials(
                'firebase',
                {
                  FIREBASE_WEB_CONFIG_JSON: JSON.stringify({
                    ...JSON.parse(web),
                    projectId: 'wrong',
                  }),
                },
                actor,
                connection,
              ),
            ),
          )
          assert.equal(
            JSON.parse(await resolveCredential('firebase', 'FIREBASE_WEB_CONFIG_JSON', connection))
              .projectId,
            'test-project',
          )
        },
      )
      throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw error
  }
  await t.test('WhatsApp account probe does not send a message or return credentials', async () => {
    const original = globalThis.fetch
    try {
      globalThis.fetch = async (url, init) => {
        assert(String(url).endsWith('/123456789?fields=id'))
        assert.equal(init?.method, undefined)
        return Response.json({ id: '123456789', secret: 'never-forward' })
      }
      const result = await checkWhatsAppAccount('test-token', '123456789')
      assert.equal(result.verification, 'credentials')
      assert(!JSON.stringify(result).includes('never-forward'))
    } finally {
      globalThis.fetch = original
    }
  })
  await getPool().end()
})
