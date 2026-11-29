import test from 'node:test'
import assert from 'node:assert/strict'

test('provider test success and failure persist their result and secret-free audit atomically', async (t) => {
  const actualStore = await import('../src/lib/mysql/store')
  const actualPlatform = await import('../src/lib/platform')
  const actualProviders = await import('../src/lib/provider-manager')
  const updates: Record<string, any>[] = [],
    logs: Record<string, any>[] = []
  let fail = true,
    transactions = 0
  const store = {
    findByID: async () => ({
      id: 'integration',
      provider: 'openai',
      capability: 'llm',
      model: 'gpt-4o-mini',
      enabled: true,
    }),
    transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      transactions++
      return run({
        update: async (input: Record<string, unknown>) => {
          updates.push(input)
        },
        create: async (input: Record<string, unknown>) => {
          logs.push(input)
        },
      })
    },
  }
  t.mock.module('../src/lib/mysql/store', {
    namedExports: { ...actualStore, getStore: async () => store },
  })
  t.mock.module('../src/lib/platform', {
    namedExports: {
      ...actualPlatform,
      requireSuperadmin: async () => ({ id: 'admin', active: true, collection: 'superadmins' }),
      assertSameOrigin: () => {},
    },
  })
  t.mock.module('../src/lib/provider-manager', {
    namedExports: {
      ...actualProviders,
      providerStatus: async () => ({ configured: true }),
      extractIntent: async () => {
        if (fail) throw new Error('sensitive-upstream-sentinel')
        return { intent: 'query_report' }
      },
    },
  })
  const { POST } = await import('../src/app/(frontend)/app-api/platform/test/route')
  const request = () =>
    new Request('http://localhost/app-api/platform/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'integration' }),
    })
  const failed = await POST(request())
  assert.equal(failed.status, 500)
  assert.equal(updates[0].data.lastStatus, 'error')
  assert.equal(logs[0].data.action, 'integration.test.failed')
  assert.equal(logs[0].data.metadata.outcome, 'failed')
  assert(
    !JSON.stringify({ updates, logs, response: await failed.json() }).includes(
      'sensitive-upstream-sentinel',
    ),
  )
  fail = false
  const success = await POST(request())
  assert.equal(success.status, 200)
  assert.equal(updates[1].data.lastStatus, 'connected')
  assert.equal(logs[1].data.action, 'integration.test')
  assert.equal(transactions, 2)
})
