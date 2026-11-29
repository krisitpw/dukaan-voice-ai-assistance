import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { getStore } from '../src/lib/mysql/store'
import { getPool } from '../src/lib/mysql/database'
import { saveProviderCredentials } from '../src/lib/provider-credentials'
import { conversationTurn } from '../src/lib/voice/conversation'
import { startVoiceSession, stopVoiceSession } from '../src/lib/voice/sessions'
import { confirmDraft } from '../src/lib/voice/repository'
import { calculateBillAmounts } from '../src/lib/bill-calculations'
import { extendSubscriptionDuration } from '../src/lib/subscription-maintenance'
import { confirmInvoiceDelivery } from '../src/lib/invoice-delivery'
import type { VoiceUser } from '../src/lib/voice/repository'
const base = process.env.DUKAAN_TEST_BASE_URL!
if (!base) throw new Error('The disposable runner must supply the isolated HTTP test server.')
const webhookSecret = 'a'.repeat(32)
const httpFetch = globalThis.fetch
let checks = 0
async function request(path: string, body?: unknown, cookie = '', method = body ? 'POST' : 'GET') {
  const response = await httpFetch(base + path, {
    method,
    headers: {
      Origin: base,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  return { response, data }
}
test('authenticated HTTP command persistence, isolation, recovery and reviewed invoice delivery', async () => {
  const store = await getStore()
  let fixtureUser: VoiceUser | undefined, fixtureSessionId: string | undefined
  try {
    const plan = await store.create({
      collection: 'plans',
      overrideAccess: true,
      data: {
        name: 'Disposable trial',
        code: 'free-trial',
        price: 0,
        currency: 'INR',
        billingCycle: 'trial',
        durationDays: 2,
        voiceMinutes: 100,
        aiRequests: 1000,
        maxUsers: 10,
        maxShops: 10,
        maxProducts: 1000,
        maxBills: 1000,
        whatsappEnabled: true,
        reportsEnabled: true,
        active: true,
      },
    })
    async function register(index: number) {
      const result = await request('/app-api/auth/register', {
        name: 'Disposable owner',
        shopName: 'Disposable HTTP shop',
        phone: `+91900000000${index}`,
        email: `http-${randomUUID()}@example.invalid`,
        password: randomUUID() + 'Aa1!',
      })
      assert.equal(result.response.status, 201, JSON.stringify(result.data))
      const cookie = result.response.headers
        .getSetCookie()
        .map((v) => v.split(';')[0])
        .join('; ')
      assert(cookie)
      return { cookie, user: result.data.user }
    }
    const first = await register(1),
      second = await register(2)
    const identity = (await request('/app-api/auth/me', undefined, first.cookie)).data
    const owner = await store.findByID({
      collection: 'users',
      id: identity.user.id,
      overrideAccess: true,
      depth: 0,
    })
    const user = { ...owner, collection: 'users' } as VoiceUser
    fixtureUser = user
    // Exercise the real startup/lifecycle service; only official provider HTTP is mocked.
    const providerAdmin = randomUUID()
    await store.createProfile('superadmins', providerAdmin, {
      name: 'Disposable voice admin',
      email: `${providerAdmin}@example.invalid`,
      active: true,
    })
    await store.transaction(async (tx) => {
      await saveProviderCredentials(
        'agora',
        { AGORA_APP_ID: '1'.repeat(32), AGORA_APP_CERTIFICATE: '2'.repeat(32) },
        providerAdmin,
        tx.getTransactionConnection(),
      )
      await saveProviderCredentials(
        'murf',
        { MURF_API_KEY: 'synthetic-http-murf-key' },
        providerAdmin,
        tx.getTransactionConnection(),
      )
    })
    await store.create({
      collection: 'platform-integrations',
      overrideAccess: true,
      data: {
        provider: 'agora',
        capability: 'transport',
        model: '',
        enabled: true,
        isDefault: true,
      },
    })
    await store.create({
      collection: 'platform-integrations',
      overrideAccess: true,
      data: {
        provider: 'murf',
        capability: 'tts',
        model: 'FALCON',
        enabled: true,
        isDefault: true,
        voiceId: 'Namrita',
        locale: 'hi-IN',
      },
    })
    const oldOrigin = process.env.APP_PUBLIC_URL,
      oldMode = process.env.NODE_ENV
    let sessionId: string
    try {
      process.env.APP_PUBLIC_URL = base
      Object.assign(process.env, { NODE_ENV: 'development' })
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input)),
          method = init?.method || 'GET'
        assert(
          ['api.agora.io', 'preview.ai.agora.io'].includes(url.hostname),
          'Unexpected provider request',
        )
        if (url.pathname.includes('/secrets'))
          return method === 'GET'
            ? Response.json({ reason: 'ResourceNotFound' }, { status: 404 })
            : Response.json({ name: 'dukaan_dost_voice' })
        return Response.json({ agent_session_id: 'b'.repeat(32), status: 'STARTING', create_ts: 1 })
      }
      const session = await startVoiceSession(user, {
        engine: 'agora',
        mode: 'shop',
        language: 'hi',
        requestId: randomUUID(),
      })
      assert.equal(session.engine, 'agora')
      assert.equal(session.localToolFallback, true)
      sessionId = session.sessionId
      fixtureSessionId = sessionId
    } finally {
      globalThis.fetch = httpFetch
      if (oldOrigin === undefined) delete process.env.APP_PUBLIC_URL
      else process.env.APP_PUBLIC_URL = oldOrigin
      if (oldMode === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV')
      else Object.assign(process.env, { NODE_ENV: oldMode })
    }
    async function command(text: string) {
      const value = await request(
        '/app-api/voice/conversation/turn',
        { sessionId, turnId: randomUUID(), text },
        first.cookie,
      )
      assert.equal(value.response.status, 200, JSON.stringify(value.data))
      checks++
      return value.data
    }
    async function confirm(draft: any) {
      const value = await request(
        '/app-api/voice/conversation/confirm',
        { sessionId, revision: draft.revision, confirmation: 'हाँ' },
        first.cookie,
      )
      assert.equal(value.response.status, 200, JSON.stringify(value.data))
      checks++
      return value.data
    }
    let draft = (await command('add product Sugar sku HTTP-SUG unit kg price 50 stock 20')).draft
    assert.equal(draft.resource, 'products')
    const productId = (await confirm(draft)).recordId
    draft = (await command('add customer Ramesh phone +919000000003')).draft
    assert.equal(draft.resource, 'customers')
    const autosavedCustomer = await request(
      '/app-api/voice/conversation/draft',
      { sessionId, revision: draft.revision, edits: { address: 'Autosaved correction' } },
      first.cookie,
      'PATCH',
    )
    assert.equal(autosavedCustomer.response.status, 200, JSON.stringify(autosavedCustomer.data))
    assert.equal(
      (
        await request(
          `/app-api/voice/session/status?sessionId=${sessionId}&remote=0`,
          undefined,
          first.cookie,
        )
      ).data.draft.data.address,
      'Autosaved correction',
    )
    assert.equal(
      (await store.count({ collection: 'customers', user, overrideAccess: false })).totalDocs,
      0,
    )
    const staleAutosave = await request(
      '/app-api/voice/conversation/draft',
      { sessionId, revision: draft.revision, edits: { address: 'Stale correction' } },
      first.cookie,
      'PATCH',
    )
    assert.equal(staleAutosave.response.status, 409)
    const otherAutosave = await request(
      '/app-api/voice/conversation/draft',
      {
        sessionId,
        revision: autosavedCustomer.data.draft.revision,
        edits: { address: 'Other owner' },
      },
      second.cookie,
      'PATCH',
    )
    assert.equal(otherAutosave.response.status, 404)
    draft = autosavedCustomer.data.draft
    checks += 3
    const customerId = (await confirm(draft)).recordId
    let added = await command('Ramesh ke liye bill bana do, do kilo chini pachaas rupaye kilo')
    const originalItems = structuredClone(added.draft.data.items)
    const unfinished = await request(
      '/app-api/voice/conversation/draft',
      {
        sessionId,
        revision: added.draft.revision,
        edits: { items: originalItems.map((item: any) => ({ ...item, quantity: null })) },
      },
      first.cookie,
      'PATCH',
    )
    assert.equal(unfinished.response.status, 200)
    assert(unfinished.data.draft.missing.length)
    assert.equal(
      (await store.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
      0,
    )
    const completed = await request(
      '/app-api/voice/conversation/draft',
      { sessionId, revision: unfinished.data.draft.revision, edits: { items: originalItems } },
      first.cookie,
      'PATCH',
    )
    assert.equal(completed.response.status, 200)
    added = completed.data
    checks += 2
    assert.equal(
      added.draft?.resource,
      'bills',
      JSON.stringify({ response: added.response, resource: added.draft?.resource }),
    )
    assert.equal(
      calculateBillAmounts(added.draft.data.items, added.draft.data.discount || 0).total,
      100,
    )
    const rateCorrection = await command('40 रुपये किलो।')
    assert.equal(rateCorrection.draft.data.items[0].unitPrice, 40)
    assert.equal(
      calculateBillAmounts(rateCorrection.draft.data.items, rateCorrection.draft.data.discount || 0)
        .total,
      80,
    )
    assert.equal(rateCorrection.saved, false)
    assert.equal(
      (await store.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
      0,
    )
    checks++
    added = await command('50 rupees per kg')
    assert.equal(
      calculateBillAmounts(added.draft.data.items, added.draft.data.discount || 0).total,
      100,
    )

    const saved = await confirm(added.draft)
    const replay = await request(
      '/app-api/voice/conversation/confirm',
      { sessionId, revision: added.draft.revision, confirmation: 'हाँ' },
      first.cookie,
    )
    assert.equal(replay.data.recordId, saved.recordId)
    assert.equal(replay.data.replayed, true)
    checks++
    const product = () =>
      store.findByID({
        collection: 'products',
        id: productId,
        user,
        overrideAccess: false,
        depth: 0,
      })
    assert.equal((await product()).stock, 18)
    checks++
    const bill = await store.findByID({
      collection: 'bills',
      id: saved.recordId,
      user,
      overrideAccess: false,
      depth: 0,
    })
    assert.equal(bill.total, 100)
    assert.equal(bill.customer, customerId)
    const invoicePath = `/app-api/invoices/${bill.id}/pdf`
    const pdfDownload = await httpFetch(base + invoicePath, { headers: { Cookie: first.cookie } })
    assert.equal(pdfDownload.status, 200)
    assert.equal(pdfDownload.headers.get('content-type'), 'application/pdf')
    assert.equal(pdfDownload.headers.get('cache-control'), 'private, no-store')
    assert.match(
      pdfDownload.headers.get('content-disposition') || '',
      /filename="[A-Za-z0-9._-]+\.pdf"/,
    )
    assert.equal(
      Buffer.from(await pdfDownload.arrayBuffer())
        .subarray(0, 5)
        .toString(),
      '%PDF-',
    )
    assert.equal((await httpFetch(base + invoicePath)).status, 401)
    assert.equal(
      (await httpFetch(base + invoicePath, { headers: { Cookie: second.cookie } })).status,
      404,
    )
    checks += 7

    const savedSummary = await command('किसके नाम से बिल बनाया?')
    assert.match(savedSummary.response, /ramesh/i)
    assert.equal(savedSummary.draft, null)
    assert.equal(
      (await store.count({ collection: 'bills', user, overrideAccess: false })).totalDocs,
      1,
    )
    checks++
    const cross = await request(`/app-api/data/products/${productId}`, undefined, second.cookie)
    assert.equal(cross.response.status, 404)
    checks++
    const crossContext = await request(
      '/app-api/voice/conversation/turn',
      { sessionId, turnId: randomUUID(), text: 'bill banao' },
      second.cookie,
    )
    assert.equal(crossContext.response.status, 404)
    checks++
    const noAuth = await request('/app-api/voice/conversation/turn', {})
    assert.equal(noAuth.response.status, 401)
    checks++
    const retired = await httpFetch(base + '/app-api/dictation/turn', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(retired.status, 404)
    checks++
    const actor = randomUUID()
    await store.createProfile('superadmins', actor, {
      name: 'Disposable admin',
      email: `${actor}@example.invalid`,
      active: true,
    })
    await store.create({
      collection: 'platform-integrations',
      overrideAccess: true,
      data: {
        provider: 'whatsapp',
        capability: 'whatsapp',
        model: '',
        enabled: true,
        isDefault: true,
      },
    })
    await store.transaction(async (tx) =>
      saveProviderCredentials(
        'whatsapp',
        {
          WHATSAPP_ACCESS_TOKEN: 'synthetic-no-network-token',
          WHATSAPP_PHONE_NUMBER_ID: '1234567890',
          WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify',
          WHATSAPP_APP_SECRET: webhookSecret,
        },
        actor,
        tx.getTransactionConnection(),
      ),
    )
    const noConsent = await request(
      '/app-api/whatsapp/invoice',
      { billId: bill.id, requestId: randomUUID() },
      first.cookie,
    )
    assert.equal(noConsent.data.error.code, 'OPT_IN_REQUIRED')
    checks++
    await store.update({
      collection: 'customers',
      id: customerId,
      user,
      overrideAccess: false,
      data: { whatsappOptIn: true },
    })
    const deliveryRequest = { billId: bill.id, requestId: randomUUID() }
    const preview = await request('/app-api/whatsapp/invoice', deliveryRequest, first.cookie)
    assert.equal(preview.response.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.total, 100)
    checks++
    const same = await request('/app-api/whatsapp/invoice', deliveryRequest, first.cookie)
    assert.equal(same.data.deliveryId, preview.data.deliveryId)
    checks++
    const invalid = await request(
      '/app-api/whatsapp/invoice',
      { deliveryId: preview.data.deliveryId, confirmation: 'yes' },
      first.cookie,
      'PUT',
    )
    assert.equal(invalid.response.status, 422)
    checks++
    let sends = 0,
      uploads = 0
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/media')) {
        uploads++
        assert(init?.body instanceof FormData)
        const document = init.body.get('file')
        assert(document instanceof Blob)
        assert.equal(document.type, 'application/pdf')
        assert.equal(
          Buffer.from(await document.arrayBuffer())
            .subarray(0, 5)
            .toString(),
          '%PDF-',
        )
        return Response.json({ id: 'synthetic-media-id' })
      }
      if (String(url).endsWith('/messages')) {
        sends++
        const earlyRaw = JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              changes: [
                {
                  value: {
                    metadata: { phone_number_id: '1234567890' },
                    statuses: [
                      { id: 'synthetic-message-' + preview.data.deliveryId, status: 'sent' },
                    ],
                  },
                },
              ],
            },
          ],
        })
        const early = await httpFetch(base + '/app-api/whatsapp/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-hub-signature-256':
              'sha256=' + createHmac('sha256', webhookSecret).update(earlyRaw).digest('hex'),
          },
          body: earlyRaw,
        })
        assert.equal(early.status, 200)
        const value = JSON.parse(String(init?.body))
        assert.equal(value.type, 'document')
        assert.equal(value.document.id, 'synthetic-media-id')
        assert(!value.document.link)
        return Response.json({ messages: [{ id: 'synthetic-message-' + preview.data.deliveryId }] })
      }
      throw new Error('Unexpected outbound request')
    }
    try {
      const results = await Promise.all([
        confirmInvoiceDelivery(user, {
          deliveryId: preview.data.deliveryId,
          confirmation: 'send invoice',
        }),
        confirmInvoiceDelivery(user, {
          deliveryId: preview.data.deliveryId,
          confirmation: 'send invoice',
        }),
      ])
      assert.equal(sends, 1)
      assert.equal(uploads, 1)
      assert(results.some((r) => r.status === 'accepted'))
      checks++
    } finally {
      globalThis.fetch = httpFetch
    }
    const duplicate = await request(
      '/app-api/whatsapp/invoice',
      { deliveryId: preview.data.deliveryId, confirmation: 'send invoice' },
      first.cookie,
      'PUT',
    )
    assert.equal(duplicate.data.replayed, true)
    checks++
    const earlyStatus = await request(
      '/app-api/whatsapp/invoice?id=' + preview.data.deliveryId,
      undefined,
      first.cookie,
    )
    assert.equal(earlyStatus.data.status, 'sent')
    checks++
    const messageId = 'synthetic-message-' + preview.data.deliveryId
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '1234567890' },
                statuses: [{ id: messageId, status: 'delivered' }],
              },
            },
          ],
        },
      ],
    })
    const signature = 'sha256=' + createHmac('sha256', webhookSecret).update(raw).digest('hex')
    const failedRaw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '1234567890' },
                statuses: [{ id: messageId, status: 'failed', errors: [{ code: 131047 }] }],
              },
            },
          ],
        },
      ],
    })
    async function signedWebhook(body: string) {
      return httpFetch(base + '/app-api/whatsapp/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hub-signature-256':
            'sha256=' + createHmac('sha256', webhookSecret).update(body).digest('hex'),
        },
        body,
      })
    }
    assert.equal((await signedWebhook(failedRaw)).status, 200)
    const failedStatus = await request(
      '/app-api/whatsapp/invoice?id=' + preview.data.deliveryId,
      undefined,
      first.cookie,
    )
    assert.equal(failedStatus.data.status, 'failed')
    assert.equal(failedStatus.data.errorCode, '131047')
    checks++
    const webhook = await httpFetch(base + '/app-api/whatsapp/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature },
      body: raw,
    })
    assert.equal(webhook.status, 200)
    checks++
    const status = await request(
      '/app-api/whatsapp/invoice?id=' + preview.data.deliveryId,
      undefined,
      first.cookie,
    )
    assert.equal(status.data.status, 'delivered')
    assert.equal(status.data.errorCode, null)
    // A late retry of an older failed/sent receipt cannot regress delivered.
    assert.equal((await signedWebhook(failedRaw)).status, 200)
    const nonRegressed = await request(
      '/app-api/whatsapp/invoice?id=' + preview.data.deliveryId,
      undefined,
      first.cookie,
    )
    assert.equal(nonRegressed.data.status, 'delivered')
    assert.equal(nonRegressed.data.errorCode, null)
    checks++
    checks++
    const badWebhook = await httpFetch(base + '/app-api/whatsapp/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': 'sha256=' + '0'.repeat(64),
      },
      body: raw,
    })
    assert.equal(badWebhook.status, 401)
    checks++
    const crossDelivery = await request(
      '/app-api/whatsapp/invoice?id=' + preview.data.deliveryId,
      undefined,
      second.cookie,
    )
    assert.equal(crossDelivery.response.status, 404)
    checks++
    const stale = await request(
      '/app-api/whatsapp/invoice',
      { billId: bill.id, requestId: randomUUID() },
      first.cookie,
    )
    await store.update({
      collection: 'customers',
      id: customerId,
      user,
      overrideAccess: false,
      data: { whatsappOptIn: false },
    })
    const revoked = await request(
      '/app-api/whatsapp/invoice',
      { deliveryId: stale.data.deliveryId, confirmation: 'send invoice' },
      first.cookie,
      'PUT',
    )
    assert.equal(revoked.data.error.code, 'OPT_IN_REQUIRED')
    checks++
    await store.update({
      collection: 'customers',
      id: customerId,
      user,
      overrideAccess: false,
      data: { whatsappOptIn: true },
    })
    const rejected = await request(
      '/app-api/whatsapp/invoice',
      { billId: bill.id, requestId: randomUUID() },
      first.cookie,
    )
    globalThis.fetch = async (input) =>
      String(input).endsWith('/media')
        ? Response.json({ id: 'mock-media' })
        : Response.json(
            { error: { code: 131047, message: 'private-provider-text' } },
            { status: 400 },
          )
    try {
      await assert.rejects(
        confirmInvoiceDelivery(user, {
          deliveryId: rejected.data.deliveryId,
          confirmation: 'send invoice',
        }),
        (error: any) =>
          error.code === 'DELIVERY_FAILED' &&
          error.details?.metaCode === '131047' &&
          !error.message.includes('private-provider-text'),
      )
    } finally {
      globalThis.fetch = httpFetch
    }
    const rejectionStatus = await request(
      '/app-api/whatsapp/invoice?id=' + rejected.data.deliveryId,
      undefined,
      first.cookie,
    )
    assert.equal(rejectionStatus.data.status, 'failed')
    assert.equal(rejectionStatus.data.errorCode, '131047')
    checks++
    const uncertain = await request(
      '/app-api/whatsapp/invoice',
      { billId: bill.id, requestId: randomUUID() },
      first.cookie,
    )
    globalThis.fetch = async (input) => {
      // A media upload timeout cannot have delivered a message. Exercise the
      // genuinely uncertain phase only after a successful mocked upload.
      if (String(input).endsWith('/media')) return Response.json({ id: 'mock-media' })
      throw new DOMException('Synthetic timeout', 'TimeoutError')
    }
    try {
      await assert.rejects(
        confirmInvoiceDelivery(user, {
          deliveryId: uncertain.data.deliveryId,
          confirmation: 'send invoice',
        }),
        /uncertain/,
      )
    } finally {
      globalThis.fetch = httpFetch
    }
    const uncertainReplay = await request(
      '/app-api/whatsapp/invoice',
      { deliveryId: uncertain.data.deliveryId, confirmation: 'send invoice' },
      first.cookie,
      'PUT',
    )
    assert.equal(uncertainReplay.data.status, 'uncertain')
    assert.equal(uncertainReplay.data.replayed, true)
    checks++
    const blocked = await request(
      '/app-api/whatsapp/invoice',
      { billId: bill.id, requestId: randomUUID() },
      first.cookie,
    )
    assert.equal(blocked.data.error.code, 'DELIVERY_UNRESOLVED')
    checks++
    const cancelled = await command('cancel saved bill ' + bill.invoiceNumber)
    assert.equal(cancelled.draft.operation, 'cancel_bill')
    await confirm(cancelled.draft)
    assert.equal((await product()).stock, 20)
    checks++
    await request(
      '/app-api/voice/conversation/confirm',
      { sessionId, revision: cancelled.draft.revision, confirmation: 'हाँ' },
      first.cookie,
    )
    assert.equal((await product()).stock, 20)
    checks++
    // A failed replacement must restore the original invoice and its stock.
    const original = await confirm((await command('Ramesh ke liye bill banao 2 kg sugar')).draft)
    const originalBill = await store.findByID({
      collection: 'bills',
      id: original.recordId,
      user,
      depth: 0,
      overrideAccess: false,
    })
    await command('edit bill ' + originalBill.invoiceNumber + ' discount 5')
    const invalidReplacement = await command('chini 500 kg kar do')
    const replacementFailure = await request(
      '/app-api/voice/conversation/confirm',
      { sessionId, revision: invalidReplacement.draft.revision, confirmation: 'हाँ' },
      first.cookie,
    )
    assert.equal(replacementFailure.data.error.code, 'INSUFFICIENT_STOCK')
    assert.equal(
      (
        await store.findByID({
          collection: 'bills',
          id: original.recordId,
          user,
          overrideAccess: false,
          depth: 0,
        })
      ).paymentStatus,
      'due',
    )
    assert.equal((await product()).stock, 18)
    checks++
    await command('cancel bill')
    await confirm((await command('cancel saved bill ' + originalBill.invoiceNumber)).draft)
    assert.equal((await product()).stock, 20)
    checks++
    const tooMuch = await command('bill banao 500 kg sugar')
    const failed = await request(
      '/app-api/voice/conversation/confirm',
      { sessionId, revision: tooMuch.draft.revision, confirmation: 'हाँ' },
      first.cookie,
    )
    assert.equal(failed.data.error.code, 'INSUFFICIENT_STOCK')
    assert.equal((await product()).stock, 20)
    checks++
    await command('cancel bill')
    await confirm((await command('remove stock 1 kg sugar')).draft)
    assert.equal((await product()).stock, 19)
    await confirm((await command('200 rupees delivery ka kharcha')).draft)
    const expense = (await store.find({ collection: 'expenses', user, overrideAccess: false })).docs
    assert.equal(expense.length, 1)
    assert.equal(expense[0].amount, 200)
    checks++
    const start = performance.now()
    const report = await request('/app-api/reports/summary', undefined, first.cookie)
    assert.equal(report.data.expenses, 200)
    assert.equal(report.data.sales, 0)
    const reportMs = performance.now() - start
    checks++
    // Real parser -> scoped draft -> authenticated confirmation -> MySQL decimal persistence.
    for (const [expression, quantity] of [
      ['paav', 0.25],
      ['aadha', 0.5],
      ['sawa', 1.25],
      ['dedh', 1.5],
      ['paune do', 1.75],
      ['dhai', 2.5],
      ['sadhe teen', 3.5],
      ['500 gram', 0.5],
      ['0.25', 0.25],
      ['0.5', 0.5],
      ['1.25', 1.25],
      ['1.5', 1.5],
      ['1.75', 1.75],
      ['2.5', 2.5],
      ['3.5', 3.5],
    ] as const) {
      const phrase = expression === '500 gram' ? expression : `${expression} kilo`
      const result = (await conversationTurn(
        user,
        { sessionId, turnId: randomUUID(), text: `bill banao ${phrase} chini` },
        store,
      )) as any
      assert.equal(result.draft.data.items[0].quantity, quantity)
      const savedFraction = await confirmDraft(
        user,
        sessionId!,
        result.draft.revision,
        'हाँ',
        undefined,
        store,
      )
      const persisted = await store.findByID({
        collection: 'bills',
        id: savedFraction.recordId!,
        user,
        overrideAccess: false,
        depth: 0,
      })
      assert.equal(persisted.total, calculateBillAmounts([{ quantity, unitPrice: 50 }]).total)
      assert.equal((await product()).stock, 19 - quantity)
      await store.update({
        collection: 'bills',
        id: persisted.id,
        user,
        overrideAccess: false,
        data: { paymentStatus: 'cancelled' },
      })
      assert.equal((await product()).stock, 19)
      checks++
    }
    // Reproduce the audited legacy report read pattern versus the aggregate implementation.
    for (let i = 0; i < 150; i++)
      await store.create({
        collection: 'bills',
        user,
        overrideAccess: false,
        data: {
          paymentMethod: 'credit',
          paymentStatus: 'due',
          items: [{ name: 'Disposable benchmark line', quantity: 1, unit: 'piece', unitPrice: 1 }],
        },
      })
    const from = new Date(Date.now() - 86400000).toISOString(),
      to = new Date(Date.now() + 1000).toISOString()
    const legacySamples: number[] = [],
      aggregateSamples: number[] = []
    let legacyRows = 0
    const sampleCount = 20
    for (let i = 0; i < sampleCount; i++) {
      const before = performance.now()
      const [bills] = await getPool().query<any[]>(
        "SELECT * FROM dukaan_bills WHERE shop=? AND createdAt>=? AND createdAt<=? AND paymentStatus<>'cancelled'",
        [owner.shop, from, to],
      )
      for (const row of bills)
        await getPool().query('SELECT * FROM dukaan_bill_items WHERE bill=? ORDER BY position', [
          row.id,
        ])
      await getPool().query(
        'SELECT * FROM dukaan_expenses WHERE shop=? AND expenseDate>=? AND expenseDate<=?',
        [owner.shop, from, to],
      )
      legacySamples.push(performance.now() - before)
      legacyRows = bills.length
      const after = performance.now()
      const aggregate = await store.reportSummary(user, from, to)
      aggregateSamples.push(performance.now() - after)
      assert.equal(aggregate.sales, 150)
      assert.equal(aggregate.billCount, 150)
      assert.equal(aggregate.expenses, 200)
    }
    const insight = await store.businessInsights(user, from, to)
    assert.equal(insight.sales, 150)
    assert.equal(insight.billCount, 150)
    assert.equal(insight.expenses, 200)
    assert.equal(insight.collections, 0)
    assert.equal(insight.topProducts[0].sales, 150)
    checks++
    const percentile = (samples: number[], quantile: number) =>
      Number(
        [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * quantile) - 1].toFixed(2),
      )
    const [lookupPlan] = await getPool().query<any[]>(
      'EXPLAIN SELECT id FROM dukaan_products WHERE shop=? AND name=? LIMIT 100',
      [owner.shop, 'Sugar'],
    )
    await writeFile(
      'docs/VOICE_PERFORMANCE_RESULTS.json',
      JSON.stringify(
        {
          disposable: true,
          fixtureBills: legacyRows,
          samples: sampleCount,
          baseline: 'audited legacy row-read and per-invoice hydration query pattern',
          legacyMedianMs: percentile(legacySamples, 0.5),
          aggregateMedianMs: percentile(aggregateSamples, 0.5),
          legacyP95Ms: percentile(legacySamples, 0.95),
          aggregateP95Ms: percentile(aggregateSamples, 0.95),
          lookupPlan: lookupPlan.map((row) => ({
            type: row.type,
            key: row.key,
            possibleKeys: row.possible_keys,
            rows: row.rows,
          })),
          legacyQueries: legacyRows + 2,
          aggregateQueries: 4,
          providerLatencyMeasured: false,
        },
        null,
        2,
      ) + '\n',
    )
    // Customer details and the bill commit together through the existing authenticated endpoint.
    const inlineBill = {
      customer: null,
      customerName: 'Inline HTTP buyer',
      customerDetails: { name: 'Inline HTTP buyer', phone: '9876500012', address: 'Test address' },
      items: [{ name: 'Test bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
      discount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
    }
    const beforeCustomers = (
      await store.count({ collection: 'customers', user, overrideAccess: false })
    ).totalDocs
    const invalidCustomer = await request(
      '/app-api/data/bills',
      { ...inlineBill, customerDetails: { name: 'Missing mobile' } },
      first.cookie,
    )
    assert.equal(invalidCustomer.response.status, 422)
    assert.equal(
      (await store.count({ collection: 'customers', user, overrideAccess: false })).totalDocs,
      beforeCustomers,
    )
    const invalidBill = await request(
      '/app-api/data/bills',
      {
        ...inlineBill,
        items: [
          {
            product: randomUUID(),
            name: 'Missing product',
            quantity: 1,
            unit: 'piece',
            unitPrice: 10,
          },
        ],
      },
      first.cookie,
    )
    assert.equal(invalidBill.response.status, 422)
    assert.equal(
      (await store.count({ collection: 'customers', user, overrideAccess: false })).totalDocs,
      beforeCustomers,
    )
    const createdInline = await request('/app-api/data/bills', inlineBill, first.cookie)
    assert.equal(createdInline.response.status, 201, JSON.stringify(createdInline.data))
    const inlineCustomer = await store.findByID({
      collection: 'customers',
      id: createdInline.data.doc.customer,
      user,
      overrideAccess: false,
    })
    assert.equal(inlineCustomer.name, 'Inline HTTP buyer')
    assert.equal(inlineCustomer.phone, '+919876500012')
    assert.equal(createdInline.data.doc.customerDetails, undefined)
    const reusedInline = await request('/app-api/data/bills', inlineBill, first.cookie)
    assert.equal(reusedInline.response.status, 201)
    assert.equal(reusedInline.data.doc.customer, inlineCustomer.id)
    assert.equal(
      (await store.count({ collection: 'customers', user, overrideAccess: false })).totalDocs,
      beforeCustomers + 1,
    )
    const foreignCustomer = await request(
      '/app-api/data/bills',
      { ...inlineBill, customer: customerId, customerDetails: null },
      second.cookie,
    )
    assert.equal(foreignCustomer.response.status, 404)
    checks += 12
    // Safe customer CRUD/search/delete through the real tenant-scoped endpoints.
    const customerFixture = {
      name: 'Safe customer edit fixture',
      phone: '9876501010',
      address: 'Original address',
      notes: 'Keep notes',
      openingBalance: 0,
      whatsappOptIn: true,
    }
    const createdCustomer = await request('/app-api/data/customers', customerFixture, first.cookie)
    assert.equal(createdCustomer.response.status, 201, JSON.stringify(createdCustomer.data))
    const editableId = createdCustomer.data.doc.id
    assert.equal(createdCustomer.data.doc.phone, '+919876501010')
    const editedCustomer = await request(
      `/app-api/data/customers/${editableId}`,
      {
        name: 'Safe customer edited',
        address: 'Edited address',
        notes: 'Updated notes',
        shop: 'foreign-shop',
        active: false,
      },
      first.cookie,
      'PATCH',
    )
    assert.equal(editedCustomer.response.status, 200)
    assert.equal(editedCustomer.data.doc.name, 'Safe customer edited')
    assert.equal(editedCustomer.data.doc.shop, user.shop)
    assert.equal(editedCustomer.data.doc.active, undefined)
    const editedLedger = await request(
      `/app-api/customers/${editableId}/ledger`,
      undefined,
      first.cookie,
    )
    assert.equal(editedLedger.data.customer.name, 'Safe customer edited')
    assert.equal(editedLedger.data.customer.phone, '+919876501010')
    assert.equal(editedLedger.data.balance, 0)
    const invalidEdit = await request(
      `/app-api/data/customers/${editableId}`,
      { phone: '' },
      first.cookie,
      'PATCH',
    )
    assert.equal(invalidEdit.response.status, 422)
    assert.equal(
      (await request(`/app-api/data/customers/${editableId}`, undefined, first.cookie)).data.doc
        .phone,
      '+919876501010',
    )
    const nameSearch = await request(
      '/app-api/data/customers?search=Safe%20customer%20edited',
      undefined,
      first.cookie,
    )
    assert.equal(nameSearch.data.totalDocs, 1)
    for (const prefix of ['9876501010', '+91 98765', '९८७६५०']) {
      const searched = await request(
        '/app-api/data/customers?search=' + encodeURIComponent(prefix),
        undefined,
        first.cookie,
      )
      assert(searched.data.docs.some((doc: any) => doc.id === editableId))
    }
    const invalidCustomerCreate = await request(
      '/app-api/data/customers',
      { name: '', phone: '' },
      first.cookie,
    )
    assert.equal(invalidCustomerCreate.response.status, 422)
    // Existing business rules permit duplicate phone records; no unique constraint is introduced.
    const duplicatePhone = await request(
      '/app-api/data/customers',
      { name: 'Shared mobile fixture', phone: '9876501010' },
      first.cookie,
    )
    assert.equal(duplicatePhone.response.status, 201)
    assert.equal(
      (
        await request(
          `/app-api/data/customers/${duplicatePhone.data.doc.id}`,
          undefined,
          first.cookie,
          'DELETE',
        )
      ).response.status,
      200,
    )
    const foreignDelete = await request(
      `/app-api/data/customers/${editableId}`,
      undefined,
      second.cookie,
      'DELETE',
    )
    assert.equal(foreignDelete.response.status, 404)
    const foreignEdit = await request(
      `/app-api/data/customers/${editableId}`,
      { name: 'Foreign edit' },
      second.cookie,
      'PATCH',
    )
    assert.equal(foreignEdit.response.status, 404)
    assert.equal(
      (await request(`/app-api/customers/${editableId}/ledger`, undefined, second.cookie)).response
        .status,
      404,
    )
    const protectedDelete = await request(
      `/app-api/data/customers/${customerId}`,
      undefined,
      first.cookie,
      'DELETE',
    )
    assert.equal(protectedDelete.response.status, 409)
    assert.equal(protectedDelete.data.error.code, 'CUSTOMER_HAS_HISTORY')
    const protectedAudit = await store.find({
      collection: 'audit-logs',
      where: { and: [{ resourceId: { equals: customerId } }, { action: { equals: 'delete' } }] },
      overrideAccess: true,
      depth: 0,
    })
    assert.equal(protectedAudit.docs.length, 0)

    assert.equal(
      (await request(`/app-api/customers/${customerId}/ledger`, undefined, first.cookie)).response
        .status,
      200,
    )
    assert.equal(
      (
        await httpFetch(base + `/app-api/invoices/${saved.recordId}/pdf`, {
          headers: { Cookie: first.cookie },
        })
      ).status,
      200,
    )
    for (const openingBalance of [1, -1]) {
      const protectedBalance = await store.create({
        collection: 'customers',
        data: { name: 'Opening balance fixture', phone: '9876501020', openingBalance },
        user,
        overrideAccess: false,
      })
      assert.equal(
        (
          await request(
            `/app-api/data/customers/${protectedBalance.id}`,
            undefined,
            first.cookie,
            'DELETE',
          )
        ).response.status,
        409,
      )
    }
    const paymentOnly = await store.create({
      collection: 'customers',
      data: { name: 'Payment history only', phone: '9876501030' },
      user,
      overrideAccess: false,
    })
    await store.create({
      collection: 'payments',
      data: {
        customer: paymentOnly.id,
        amount: 1,
        method: 'cash',
        direction: 'received',
        paidAt: new Date().toISOString(),
      },
      user,
      overrideAccess: false,
    })
    assert.equal(
      (
        await request(
          `/app-api/data/customers/${paymentOnly.id}`,
          undefined,
          first.cookie,
          'DELETE',
        )
      ).response.status,
      409,
    )
    const paymentLedger = await request(
      `/app-api/customers/${paymentOnly.id}/ledger`,
      undefined,
      first.cookie,
    )
    assert.equal(paymentLedger.data.bills.length, 0)
    assert.equal(paymentLedger.data.payments.length, 1)
    assert.equal(paymentLedger.data.balance, -1)
    const removed = await request(
      `/app-api/data/customers/${editableId}`,
      undefined,
      first.cookie,
      'DELETE',
    )
    assert.equal(removed.response.status, 200)
    assert.equal(
      (await request(`/app-api/data/customers/${editableId}`, undefined, first.cookie)).response
        .status,
      404,
    )
    const audit = await store.find({
      collection: 'audit-logs',
      where: { and: [{ resourceId: { equals: editableId } }, { action: { equals: 'delete' } }] },
      overrideAccess: true,
      depth: 0,
    })
    assert.equal(audit.docs.length, 1)
    const paging = []
    for (let i = 0; i < 2; i++)
      paging.push(
        await store.create({
          collection: 'customers',
          data: { name: 'Paging fixture ' + i, phone: '9876501040' },
          user,
          overrideAccess: false,
        }),
      )
    const lastCustomerPage = await request(
      '/app-api/data/customers?search=Paging%20fixture&limit=1&page=2',
      undefined,
      first.cookie,
    )
    assert.equal(lastCustomerPage.data.docs.length, 1)
    assert.equal(lastCustomerPage.data.totalPages, 2)
    await request(
      `/app-api/data/customers/${lastCustomerPage.data.docs[0].id}`,
      undefined,
      first.cookie,
      'DELETE',
    )
    const afterCustomerDelete = await request(
      '/app-api/data/customers?search=Paging%20fixture&limit=1&page=2',
      undefined,
      first.cookie,
    )
    assert.equal(afterCustomerDelete.data.docs.length, 0)
    assert.equal(afterCustomerDelete.data.totalPages, 1)
    assert.equal(
      (
        await request(
          '/app-api/data/customers?search=Paging%20fixture&limit=1&page=1',
          undefined,
          first.cookie,
        )
      ).data.docs.length,
      1,
    )
    assert.equal(
      (
        await request(
          '/app-api/data/customers?search=zzzz-no-customer-match',
          undefined,
          first.cookie,
        )
      ).data.totalDocs,
      0,
    )
    assert.equal(
      (await httpFetch(base + `/app-api/data/customers/${paging[0].id}`, { method: 'DELETE' }))
        .status,
      401,
    )
    checks += 42
    // Expired assigned dates remain blocked until an explicit administrator correction.
    const renewalFixture = await register(3)
    const renewalShop = (
      await store.findByID({
        collection: 'users',
        id: renewalFixture.user.id,
        overrideAccess: true,
        depth: 0,
      })
    ).shop as string
    const existingAssignment = (
      await store.find({
        collection: 'subscriptions',
        where: { shop: { equals: renewalShop } },
        overrideAccess: true,
        depth: 0,
      })
    ).docs[0]
    const oldStart = new Date(Date.now() - 36 * 3600000).toISOString(),
      oldEnd = new Date(Date.parse(oldStart) + 86400000).toISOString()
    await store.update({
      collection: 'subscriptions',
      id: existingAssignment.id,
      data: { startsAt: oldStart, endsAt: oldEnd },
      overrideAccess: true,
    })
    await store.create({
      collection: 'usage-events',
      data: { shop: renewalShop, capability: 'llm', provider: 'fixture', units: 10, success: true },
      overrideAccess: true,
    })
    const expiredAccount = await request('/app-api/account', undefined, renewalFixture.cookie)
    assert.equal(expiredAccount.data.plan, null)
    assert.equal(expiredAccount.data.subscriptionOverview.state, 'expired')
    assert.equal(expiredAccount.data.subscriptionOverview.endsAt, oldEnd)
    assert.equal(expiredAccount.data.usage.aiRequests, 10)
    assert.equal(
      (await request('/app-api/reports/summary', undefined, renewalFixture.cookie)).response.status,
      402,
    )
    const maintenanceActor = { id: actor, collection: 'superadmins', active: true }
    const repairRequest = {
      subscriptionId: existingAssignment.id,
      expectedEndsAt: oldEnd,
      expectedDurationDays: 2,
      reason: 'Disposable duration repair preserving assigned usage window',
    }
    const corrected = await extendSubscriptionDuration(maintenanceActor, repairRequest, store)
    assert.equal(corrected.changed, true)
    assert.equal(corrected.subscription.startsAt, oldStart)
    assert.equal(Date.parse(corrected.subscription.endsAt) - Date.parse(oldStart), 2 * 86400000)
    const activeAccount = await request('/app-api/account', undefined, renewalFixture.cookie)
    assert.equal(activeAccount.data.subscriptionOverview.state, 'active')
    assert.equal(activeAccount.data.usage.aiRequests, 10)
    assert.equal(activeAccount.data.plan.id, plan.id)
    assert.equal(
      (await request('/app-api/reports/summary', undefined, renewalFixture.cookie)).response.status,
      200,
    )
    assert.equal(
      (await extendSubscriptionDuration(maintenanceActor, repairRequest, store)).changed,
      false,
    )
    const correctionAudit = await store.find({
      collection: 'platform-audit-logs',
      where: { resourceId: { equals: existingAssignment.id } },
      overrideAccess: true,
      depth: 0,
    })
    assert.equal(correctionAudit.totalDocs, 1)
    checks += 14
    const values = {
      httpChecks: checks,
      reportHttpMs: Number(reportMs.toFixed(2)),
      realMetaRequests: 0,
      disposable: true,
    }
    await writeFile('docs/VOICE_HTTP_RESULTS.json', JSON.stringify(values, null, 2) + '\n')
    console.log('HTTP_ACCEPTANCE', JSON.stringify(values))
  } finally {
    globalThis.fetch = httpFetch
    if (fixtureUser && fixtureSessionId)
      await stopVoiceSession(fixtureUser, fixtureSessionId, true, false, true)
    await getPool().end()
  }
})
