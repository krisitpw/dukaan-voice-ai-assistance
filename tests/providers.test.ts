import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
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
  await t.test('incompatible models and capabilities are rejected', () => {
    assert(modelIssue('deepgram', 'stt', 'gpt-4o-mini'))
    assert(modelIssue('deepgram', 'llm', 'nova-3'))
    assert.equal(modelIssue('deepgram', 'stt', 'nova-3'), null)
    assert.equal(modelIssue('openai', 'stt', 'whisper-1'), null)
    assert(modelIssue('openai', 'stt', 'gpt-4o-mini'))
  })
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
      await t.test('provider field mapping is enforced on reads', async () => {
        await assert.rejects(resolveCredential('deepgram', 'APP_OPENAI_API_KEY', connection))
      })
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
