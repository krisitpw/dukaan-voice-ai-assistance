// Session recovery uses an injected memory store: no MySQL or provider requests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  findActiveVoiceSession,
  loadSession,
  confirmDraft,
  saveConversation,
  type VoiceSession,
  type VoiceUser,
} from '../src/lib/voice/repository'
import { resumeVoiceSession } from '../src/lib/voice/sessions'
import type { MySQLStore } from '../src/lib/mysql/store'
import { defaultSarvamEngine, sarvamSnapshot } from '../src/lib/voice/engines'

process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString('base64')
const user = {
  id: 'owner',
  shop: 'shop-one',
  active: true,
  collection: 'users',
  language: 'hi',
} as VoiceUser
function fixture() {
  const row: VoiceSession = {
    id: randomUUID(),
    shop: 'shop-one',
    userId: 'owner',
    requestId: randomUUID(),
    transport: 'browser',
    mode: 'shop',
    status: 'active',
    config: {
      engine: 'sarvam',
      engineSettings: defaultSarvamEngine,
      settings: sarvamSnapshot(defaultSarvamEngine),
      language: 'hi',
    },
    channel: 'synthetic-channel',
    clientUid: 'synthetic-user',
    agentUid: 'synthetic-agent',
    remoteId: null,
    toolHash: 'must-not-be-returned',
    context: null,
    expiresAt: new Date(Date.now() + 60000),
    createdAt: new Date(),
  }
  let writes = 0,
    planActive = true
  const store = {
    getTransactionConnection: () => ({
      query: async (sql: string, args: unknown[]) => {
        if (sql.startsWith('SELECT id FROM')) {
          assert.match(sql, /shop=\? AND userId=\? AND expiresAt>/)
          const visible =
            args[0] === row.shop &&
            args[1] === row.userId &&
            row.expiresAt.getTime() > Date.now() &&
            ['active', 'starting', 'STARTING', 'RUNNING'].includes(row.status)
          return [visible ? [{ id: row.id }] : []]
        }
        assert.match(
          sql,
          /^SELECT \* FROM dukaan_voice_sessions WHERE id=\? AND shop=\? AND userId=\?/,
        )
        return [
          args[0] === row.id && args[1] === row.shop && args[2] === row.userId
            ? [structuredClone(row)]
            : [],
        ]
      },
      execute: async (sql: string, args: unknown[]) => {
        assert.match(sql, /^UPDATE dukaan_voice_sessions SET context=/)
        row.context = JSON.parse(String(args[0]))
        writes++
        return [{}]
      },
    }),
    find: async (options: { collection: string }) => {
      assert.equal(
        options.collection,
        'subscriptions',
        'Recovery must not create or re-reserve usage events',
      )
      return {
        docs: planActive
          ? [
              {
                plan: { name: 'Trial', active: true },
                startsAt: new Date().toISOString(),
                endsAt: row.expiresAt.toISOString(),
              },
            ]
          : [],
      }
    },
  } as unknown as MySQLStore
  return {
    row,
    store,
    writes: () => writes,
    disablePlan: () => {
      planActive = false
    },
  }
}
test('discovery finds only the current shop/user active session and exposes no credentials', async () => {
  const { row, store } = fixture()
  const found = await findActiveVoiceSession(user, store)
  assert.equal(found?.sessionId, row.id)
  assert.equal(found?.engine, 'sarvam')
  assert.deepEqual(
    Object.keys(found!).sort(),
    ['sessionId', 'engine', 'mode', 'status', 'expiresAt'].sort(),
  )
  assert.equal(await findActiveVoiceSession({ ...user, id: 'other-user' }, store), null)
  assert.equal(await findActiveVoiceSession({ ...user, shop: 'other-shop' }, store), null)
  row.status = 'stopped'
  assert.equal(await findActiveVoiceSession(user, store), null)
})
test('reconnecting restores the same session and draft without creating sessions or charging usage again', async () => {
  const f = fixture()
  const draft = {
    resource: 'bills' as const,
    revision: 2,
    data: { items: [{ name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }] },
    missing: [],
    summary: 'Bill ready',
  }
  await saveConversation(f.store, f.row, {
    history: [{ role: 'assistant', content: 'बिल तैयार है।' }],
    revision: 2,
    draft,
  })
  const writes = f.writes()
  const recovered = await resumeVoiceSession(user, f.row.id, 'shop', f.store)
  assert.equal(recovered.sessionId, f.row.id)
  assert.equal(recovered.expiresAt, f.row.expiresAt.toISOString())
  assert.deepEqual(recovered.draft, draft)
  assert.equal(recovered.lastResponse, 'बिल तैयार है।')
  assert.equal((await resumeVoiceSession(user, f.row.id, 'shop', f.store)).sessionId, f.row.id)
  assert.equal(f.writes(), writes)
})
test('another user or shop cannot reconnect to the session', async () => {
  const { row, store } = fixture()
  for (const actor of [
    { ...user, id: 'other-user' },
    { ...user, shop: 'other-shop' },
  ])
    await assert.rejects(
      resumeVoiceSession(actor, row.id, 'shop', store),
      (error: any) => error.code === 'SESSION_NOT_FOUND',
    )
})
test('expired, starting, closed, wrong-mode and expired-plan sessions cannot be resumed', async () => {
  for (const status of ['starting', 'stopped', 'failed']) {
    const f = fixture()
    f.row.status = status
    await assert.rejects(
      resumeVoiceSession(user, f.row.id, 'shop', f.store),
      (error: any) => error.code === 'SESSION_NOT_READY',
    )
  }
  const expired = fixture()
  expired.row.expiresAt = new Date(Date.now() - 1000)
  assert.equal(await findActiveVoiceSession(user, expired.store), null)
  await assert.rejects(
    resumeVoiceSession(user, expired.row.id, 'shop', expired.store),
    (error: any) => error.code === 'SESSION_EXPIRED',
  )
  const wrongMode = fixture()
  wrongMode.row.mode = 'test'
  await assert.rejects(
    resumeVoiceSession(user, wrongMode.row.id, 'shop', wrongMode.store),
    (error: any) => error.code === 'SESSION_MODE_MISMATCH',
  )
  const noPlan = fixture()
  noPlan.disablePlan()
  await assert.rejects(
    resumeVoiceSession(user, noPlan.row.id, 'shop', noPlan.store),
    (error: any) => error.code === 'SUBSCRIPTION_REQUIRED',
  )
})

test('Agora recovery never silently resumes the independent Sarvam engine', async () => {
  const f = fixture()
  const before = f.row.context
  await assert.rejects(
    resumeVoiceSession(user, f.row.id, 'shop', f.store, 'agora'),
    (error) => error instanceof Error && /different voice engine/.test(error.message),
  )
  assert.equal(f.row.context, before)
  assert.equal(f.row.status, 'active')
  assert.equal(f.writes(), 0)
  assert.equal(
    (await resumeVoiceSession(user, f.row.id, 'shop', f.store, 'sarvam')).engine,
    'sarvam',
  )
})

test('retired text contexts cannot be resumed or confirmed after module removal', async () => {
  const f = fixture()
  f.row.config.inputMode = 'dictation'
  delete f.row.config.engine
  f.row.status = 'dictation'
  const before = structuredClone(f.row)
  f.store.withShopLock = async (_shop, run) => run(f.store)
  await assert.rejects(
    loadSession(user, f.row.id, f.store),
    (error) => error instanceof Error && /retired input context/.test(error.message),
  )
  await assert.rejects(
    confirmDraft(user, f.row.id, 1, 'हाँ', undefined, f.store),
    (error) => error instanceof Error && /independent engine/.test(error.message),
  )
  assert.equal(f.writes(), 0)
  assert.deepEqual(f.row, before)
})
