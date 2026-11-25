import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { getPool } from '../src/lib/mysql/database'
import { getStore } from '../src/lib/mysql/store'
import { saveProviderCredentials } from '../src/lib/provider-credentials'
import { startVoiceSession, stopVoiceSession, voiceSessionStatus } from '../src/lib/voice/sessions'
import {
  loadSession,
  readConversation,
  shopOf,
  confirmDraft,
  findRecoverableDraft,
  type VoiceUser,
} from '../src/lib/voice/repository'
import { executeAgoraTool } from '../src/lib/voice/agora-tool'
import { voicePeriodRange } from '../src/lib/shop-utils'
import { createVoiceSaveIntent } from '../src/lib/voice/draft-autosave'
const base = process.env.DUKAAN_TEST_BASE_URL!
if (!base) throw new Error('Run this test through pnpm test:disposable.')
const realFetch = globalThis.fetch

test('Agora/Murf startup, managed ShopCommand persistence and analytics work with Sarvam disabled and no key', async () => {
  const store = await getStore(),
    db = getPool()
  let testUser: VoiceUser | undefined
  let checks = 0,
    started: any,
    stopCalls = 0,
    secretWrites = 0,
    tool: any,
    agent: any
  const oldOrigin = process.env.APP_PUBLIC_URL
  try {
    assert.equal(process.env.SARVAM_API_KEY, '')
    await db.execute("UPDATE dukaan_platform_integrations SET enabled=0 WHERE provider='sarvam'")
    await db.execute("DELETE FROM dukaan_provider_secrets WHERE provider='sarvam'")
    const [sarvam] = await db.query<any[]>(
      "SELECT COUNT(*) AS count FROM dukaan_platform_integrations WHERE provider='sarvam' AND enabled=1",
    )
    assert.equal(Number(sarvam[0].count), 0)
    checks++
    const registration = await realFetch(base + '/app-api/auth/register', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Agora isolated owner',
        shopName: 'Agora isolated shop',
        phone: '+919000000090',
        email: `agora-${randomUUID()}@example.invalid`,
        password: randomUUID() + 'Aa1!',
      }),
    })
    assert.equal(registration.status, 201, await registration.clone().text())
    const registered = await registration.json(),
      cookie = registration.headers
        .getSetCookie()
        .map((v) => v.split(';')[0])
        .join('; ')
    const user = {
      ...(await store.findByID({
        collection: 'users',
        id: registered.user.id,
        overrideAccess: true,
        depth: 0,
      })),
      collection: 'users',
    } as VoiceUser
    testUser = user
    const admin = randomUUID()
    await store.createProfile('superadmins', admin, {
      name: 'Isolated provider admin',
      email: `${admin}@example.invalid`,
      active: true,
    })
    await store.transaction(async (tx) => {
      await saveProviderCredentials(
        'agora',
        { AGORA_APP_ID: '1'.repeat(32), AGORA_APP_CERTIFICATE: '2'.repeat(32) },
        admin,
        tx.getTransactionConnection(),
      )
      await saveProviderCredentials(
        'murf',
        { MURF_API_KEY: 'synthetic-murf-no-live-network' },
        admin,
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
    // Deliberately corrupt the OPTIONAL engine config: it cannot block Agora's status screen.
    await db.execute(
      "INSERT INTO dukaan_voice_settings(id,config,updatedAt) VALUES ('sarvam',?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE config=VALUES(config)",
      [JSON.stringify({ engine: 'sarvam', voice: 'invalid' })],
    )
    const readiness = await realFetch(base + '/app-api/voice/session/status', {
      headers: { Cookie: cookie },
    })
    assert.equal(readiness.status, 200)
    const readinessBody = await readiness.json()
    assert.equal(readinessBody.engines.agora.issues.length, 0)
    assert(readinessBody.engines.sarvam.issues.length > 0)
    checks++
    process.env.APP_PUBLIC_URL = 'https://agora-callback.example.invalid'
    const requests: Array<{ path: string; method: string }> = []
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input)),
        method = init?.method || 'GET'
      if (url.origin === new URL(base).origin) return realFetch(input, init)
      assert(!url.hostname.includes('sarvam'), 'No Sarvam request may leave an Agora session')
      if (url.origin === process.env.APP_PUBLIC_URL) {
        assert(url.pathname.endsWith('/tools/health'))
        return Response.json({ ok: true, service: 'dukaan-voice-tools' })
      }
      assert(
        ['preview.ai.agora.io', 'api.agora.io'].includes(url.hostname),
        'Unexpected provider ' + url.hostname,
      )
      requests.push({ path: url.pathname, method })
      if (url.pathname.includes('/secrets')) {
        if (method === 'GET') return Response.json({ reason: 'ResourceNotFound' }, { status: 404 })
        secretWrites++
        return Response.json({ name: 'dukaan_dost_voice' })
      }
      if (url.pathname.endsWith('/stop')) {
        stopCalls++
        return Response.json({})
      }
      if (method === 'POST') {
        const payload = JSON.parse(String(init?.body))
        agent = payload.agent
        tool = agent.pipeline.llm.tools[0]
        return Response.json({ agent_session_id: 'a'.repeat(32), status: 'STARTING', create_ts: 1 })
      }
      return Response.json({
        agent_session_id: 'a'.repeat(32),
        status: 'RUNNING',
        start_ts: 1,
        stop_ts: null,
      })
    }
    const session = await startVoiceSession(user, {
      engine: 'agora',
      mode: 'shop',
      language: 'hi',
      requestId: randomUUID(),
    })
    started = session
    assert.equal(session.engine, 'agora')
    assert(!session.localToolFallback)
    assert(secretWrites > 0)
    checks++
    assert.equal(agent.pipeline.asr.vendor, 'ares')
    assert.equal(agent.pipeline.asr.credential.mode, 'managed')
    assert.equal(agent.pipeline.llm.vendor, 'openai')
    assert.equal(agent.pipeline.llm.credential.mode, 'managed')
    assert.equal(agent.pipeline.tts.vendor, 'murf')
    assert.equal(agent.pipeline.tts.params.model, 'FALCON')
    assert.equal(agent.pipeline.tts.params.locale, 'hi-IN')
    assert(!JSON.stringify(session).includes('synthetic-murf'))
    assert(!JSON.stringify(agent).includes('synthetic-murf'))
    checks++
    assert.equal(tool.name, 'ShopCommand')
    assert.equal(
      tool.server.url,
      process.env.APP_PUBLIC_URL + '/app-api/voice/tools/' + session.sessionId,
    )
    assert.equal(tool.server.body.toolCallId, '{{tool_call_id}}')
    assert.equal(tool.server.body.arguments, '{{args.command}}')
    checks++
    const latencies: number[] = []
    const saveLatencies: number[] = [],
      databaseLatencies: number[] = [],
      refreshLatencies: number[] = []
    const mismatchedResume = await realFetch(base + '/app-api/voice/session/resume', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.sessionId, mode: 'shop', engine: 'sarvam' }),
    })
    assert.equal(mismatchedResume.status, 409)
    assert.equal((await mismatchedResume.json()).error.code, 'SESSION_ENGINE_MISMATCH')
    checks++
    let revision = 0
    async function command(command: unknown, callId = randomUUID(), expected = revision) {
      const began = performance.now()
      const response = await realFetch(base + `/app-api/voice/tools/${session.sessionId}`, {
        method: 'POST',
        headers: {
          Authorization: tool.server.headers.Authorization,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ arguments: command, toolCallId: callId, draftRevision: expected }),
      })
      const result = await response.json()
      assert.equal(response.status, 200, JSON.stringify(result))
      assert(response.headers.get('Server-Timing')?.includes('db;dur='))
      latencies.push(performance.now() - began)
      databaseLatencies.push(
        Number(response.headers.get('Server-Timing')?.match(/db;dur=([\d.]+)/)?.[1] || 0),
      )
      revision = result.contextRevision
      checks++
      return result
    }
    async function confirm(draft: any) {
      const began = performance.now()
      const response = await realFetch(base + '/app-api/voice/conversation/confirm', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.sessionId,
          revision: draft.revision,
          confirmation: 'हाँ',
        }),
      })
      const result = await response.json()
      assert.equal(response.status, 200, JSON.stringify(result))
      assert(result.recordId)
      saveLatencies.push(performance.now() - began)
      revision = result.contextRevision
      checks++
      return result
    }
    const unauthenticated = await realFetch(base + `/app-api/voice/tools/${session.sessionId}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer invalid', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        arguments: { action: 'chat' },
        toolCallId: randomUUID(),
        draftRevision: 0,
      }),
    })
    assert.equal(unauthenticated.status, 401)
    const invalidArguments = await realFetch(base + `/app-api/voice/tools/${session.sessionId}`, {
      method: 'POST',
      headers: {
        Authorization: tool.server.headers.Authorization,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        arguments: { action: 'confirm' },
        toolCallId: randomUUID(),
        draftRevision: 0,
      }),
    })
    assert.equal(invalidArguments.status, 422)
    checks += 2
    // Hold the shop lock so a real HTTP tool request remains in flight long enough
    // to observe its execution state, without a provider or synthetic UI event.
    const blocker = await db.getConnection()
    await blocker.beginTransaction()
    await blocker.query('SELECT id FROM dukaan_shops WHERE id=? FOR UPDATE', [shopOf(user)])
    const executing = realFetch(base + `/app-api/voice/tools/${session.sessionId}`, {
      method: 'POST',
      headers: {
        Authorization: tool.server.headers.Authorization,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        arguments: { action: 'get_bill_total' },
        toolCallId: randomUUID(),
        draftRevision: 0,
      }),
    })
    try {
      let observed = false
      for (let attempt = 0; attempt < 50 && !observed; attempt++) {
        const state = await realFetch(
          base + `/app-api/voice/session/status?sessionId=${session.sessionId}&remote=0`,
          { headers: { Cookie: cookie } },
        )
        assert.equal(state.status, 200)
        observed = (await state.json()).toolExecuting === true
        if (!observed) await new Promise((resolve) => setTimeout(resolve, 20))
      }
      assert(observed, 'An in-flight callback must be visible as Tool executing')
    } finally {
      await blocker.rollback()
      blocker.release()
      const completed = await executing
      assert.equal(completed.status, 200, await completed.clone().text())
    }
    const settled = await realFetch(
      base + `/app-api/voice/session/status?sessionId=${session.sessionId}&remote=0`,
      { headers: { Cookie: cookie } },
    )
    assert.equal((await settled.json()).toolExecuting, false)
    checks++
    const customer = await command({
      action: 'draft_customer',
      fields: { name: 'Agora Ramesh', phone: '+919000000091' },
    })
    const customerId = (await confirm(customer.draft)).recordId
    const product = await command({
      action: 'draft_product',
      fields: {
        name: 'Agora Sugar',
        sku: 'AG-SUG',
        unit: 'kg',
        salePrice: 50,
        stock: 0,
        lowStockAt: 5,
      },
    })
    const productId = (await confirm(product.draft)).recordId
    const stock = await command({
      action: 'draft_stock',
      direction: 'add',
      items: [{ name: 'Agora Sugar', quantity: 10, unit: 'kg' }],
    })
    await confirm(stock.draft)
    const changedCustomer = await command({
      action: 'edit_record',
      resource: 'customers',
      query: '+919000000091',
      fields: { address: 'Isolated test address' },
    })
    await confirm(changedCustomer.draft)
    assert.equal(
      (
        await store.findByID({
          collection: 'customers',
          id: customerId,
          user,
          overrideAccess: false,
        })
      ).address,
      'Isolated test address',
    )
    checks++
    const changedProduct = await command({
      action: 'edit_record',
      resource: 'products',
      query: 'AG-SUG',
      fields: { barcode: 'AG-TEST-001' },
    })
    await confirm(changedProduct.draft)
    assert.equal(
      (await store.findByID({ collection: 'products', id: productId, user, overrideAccess: false }))
        .barcode,
      'AG-TEST-001',
    )
    checks++
    const removedStock = await command({
      action: 'draft_stock',
      direction: 'remove',
      items: [{ name: 'Agora Sugar', quantity: 1, unit: 'kg' }],
    })
    await confirm(removedStock.draft)
    const requestId = randomUUID(),
      before = revision
    const draft = await command(
      {
        action: 'draft_bill',
        customerName: 'Agora Ramesh',
        items: [{ name: 'Agora Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
      },
      requestId,
    )
    const duplicate = await command(
      {
        action: 'draft_bill',
        customerName: 'Agora Ramesh',
        items: [{ name: 'Agora Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
      },
      requestId,
      before,
    )
    assert.equal(duplicate.replayed, true)
    assert.equal(duplicate.draft.data.items.length, 1)
    assert.equal(duplicate.contextRevision, draft.contextRevision)
    await assert.rejects(
      executeAgoraTool(
        user,
        session.sessionId,
        {
          arguments: { action: 'chat', response: 'changed' },
          toolCallId: requestId,
          draftRevision: before,
        },
        store,
      ),
      (error: any) => error.code === 'TOOL_REQUEST_CHANGED',
    )
    await assert.rejects(
      executeAgoraTool(
        user,
        session.sessionId,
        {
          arguments: { action: 'clear_bill' },
          toolCallId: randomUUID(),
          draftRevision: before,
        },
        store,
      ),
      (error: any) => error.code === 'DRAFT_CHANGED',
    )
    for (const actor of [
      { ...user, id: randomUUID() },
      { ...user, shop: randomUUID() },
    ])
      await assert.rejects(
        executeAgoraTool(
          actor,
          session.sessionId,
          {
            arguments: { action: 'get_bill_total' },
            toolCallId: randomUUID(),
            draftRevision: 0,
          },
          store,
        ),
        (error: any) => error.code === 'SESSION_NOT_FOUND' || error.code === 'INVALID_SHOP',
      )
    checks += 4
    checks++
    const edited = await command({
      action: 'update_bill_item',
      query: 'Agora Sugar',
      items: [{ name: 'Agora Sugar', quantity: 1.5, unit: 'kg', unitPrice: 50 }],
    })
    await command({ action: 'set_bill_customer', customerName: 'Agora Ramesh' })
    const refusedCustom = await command({
      action: 'add_custom_item',
      items: [{ name: 'Custom bag', quantity: 1, unit: 'piece', unitPrice: 5 }],
    })
    assert.match(refusedCustom.response, /स्पष्ट मंजूरी/)
    checks++
    await command({
      action: 'add_custom_item',
      customApproved: true,
      items: [{ name: 'Custom bag', quantity: 1, unit: 'piece', unitPrice: 5 }],
    })
    await command({ action: 'remove_bill_item', query: 'Custom bag' })
    await command({ action: 'apply_bill_discount', amount: 5 })
    const discounted = await command({ action: 'get_bill_total' })
    assert.match(discounted.response, /70/)
    checks++
    await command({ action: 'remove_bill_discount' })
    const saveRequest = await command({ action: 'request_save' })
    assert.equal(saveRequest.confirmationRequested, true)
    checks++
    const finalDraft = readConversation(await loadSession(user, session.sessionId)).draft!
    const spokenSave = createVoiceSaveIntent()
    spokenSave.request(session.sessionId, 'bills')
    const reviewed = spokenSave.take(session.sessionId, saveRequest as any)
    assert.equal(reviewed?.revision, finalDraft.revision)
    const saved = await confirm(reviewed)
    assert.equal(spokenSave.take(session.sessionId, saveRequest as any), null)
    assert.equal(saved.lastConfirmed.revision, reviewed!.revision)
    checks++
    let persisted = await store.findByID({
      collection: 'bills',
      id: saved.recordId,
      user,
      overrideAccess: false,
      depth: 0,
    })
    assert.equal(persisted.total, 75)
    assert.equal(saved.invoiceNumber, persisted.invoiceNumber)
    const replayedSave = await confirm(finalDraft)
    assert.equal(replayedSave.recordId, saved.recordId)
    assert.equal(replayedSave.invoiceNumber, persisted.invoiceNumber)
    assert.equal(replayedSave.draft, null)
    // Replaying an old tool call returns its original result with CURRENT authoritative state.
    const replayAfterSave = await executeAgoraTool(
      user,
      session.sessionId,
      {
        arguments: {
          action: 'draft_bill',
          customerName: 'Agora Ramesh',
          items: [{ name: 'Agora Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
        },
        toolCallId: requestId,
        draftRevision: before,
      },
      store,
    )
    assert.equal(replayAfterSave.draft, null)
    assert.equal(replayAfterSave.contextRevision, saved.contextRevision)
    checks += 3
    assert.equal(persisted.customer, customerId)
    const summary = await command({ action: 'get_bill_summary', query: 'last' })
    assert.equal(summary.data.customerName, 'Agora Ramesh')
    assert.equal(summary.data.billId, persisted.id)
    checks++
    assert.equal(
      (await store.findByID({ collection: 'products', id: productId, user, overrideAccess: false }))
        .stock,
      7.5,
    )
    checks++
    const replacement = await command({
      action: 'edit_record',
      resource: 'bills',
      query: persisted.invoiceNumber,
      fields: { notes: 'Reviewed eligible correction' },
    })
    assert.equal(replacement.draft.operation, 'replace_bill')
    const replaced = await confirm(replacement.draft)
    assert.equal(
      (await store.findByID({ collection: 'bills', id: persisted.id, user, overrideAccess: false }))
        .paymentStatus,
      'cancelled',
    )
    persisted = await store.findByID({
      collection: 'bills',
      id: replaced.recordId,
      user,
      overrideAccess: false,
      depth: 0,
    })
    assert.equal(persisted.total, 75)
    assert.equal(
      (await store.findByID({ collection: 'products', id: productId, user, overrideAccess: false }))
        .stock,
      7.5,
    )
    checks++
    const analytics = await command({ action: 'insights', period: 'Day' })
    assert.equal(analytics.data.sales, 75)
    assert.equal(analytics.data.billCount, 1)
    checks++
    const dues = await command({ action: 'dues', query: '+919000000091' })
    assert.equal(dues.data.balance, 75)
    checks++
    const low = await command({ action: 'low_stock' })
    assert.equal(low.data.length, 0)
    checks++
    await confirm(
      (
        await command({
          action: 'draft_stock',
          direction: 'remove',
          items: [{ name: 'Agora Sugar', quantity: 4, unit: 'kg' }],
        })
      ).draft,
    )
    assert.equal((await command({ action: 'low_stock' })).data[0].stock, 3.5)
    checks++
    const payment = await command({
      action: 'draft_payment',
      customerName: 'Agora Ramesh',
      amount: 25,
    })
    await confirm(payment.draft)
    assert.equal((await command({ action: 'dues', query: '+919000000091' })).data.balance, 50)
    checks++
    const customers = await command({ action: 'insights', analyticsView: 'customers' })
    assert.equal(customers.data.customerBalances[0].balance, 50)
    checks++
    const products = await command({
      action: 'insights',
      analyticsView: 'products',
      query: 'AG-SUG',
    })
    assert.equal(products.data.productSales[0].sales, 75)
    checks++
    const query = await command({ action: 'search_customer', query: '+919000000091' })
    assert.equal(query.data[0].id, customerId)
    checks++
    const expense = await command({ action: 'draft_expense', query: 'Delivery', amount: 10 })
    await confirm(expense.draft)
    const delivery = await command({ action: 'send_bill_whatsapp', query: persisted.invoiceNumber })
    assert.equal(delivery.deliveryBillId, persisted.id)
    assert.equal(delivery.saved, false)
    const deliveryContext = readConversation(await loadSession(user, session.sessionId))
    assert.equal(deliveryContext.deliveryReview?.billId, persisted.id)
    const deliveredState = await voiceSessionStatus(user, session.sessionId)
    assert.equal(deliveredState.deliveryReview?.billId, persisted.id)
    assert.equal(deliveredState.turnVersion, delivery.turnVersion)
    for (let sample = 0; sample < 20; sample++) {
      const refreshBegan = performance.now()
      const browserState = await realFetch(
        base + `/app-api/voice/session/status?sessionId=${session.sessionId}&remote=0`,
        { headers: { Cookie: cookie } },
      )
      assert.equal(browserState.status, 200)
      const browserStateBody = await browserState.json()
      refreshLatencies.push(performance.now() - refreshBegan)
      assert.equal(browserStateBody.deliveryReview.billId, persisted.id)
      assert.equal(browserStateBody.turnVersion, delivery.turnVersion)
    }
    checks++
    checks++
    const nav = await command({ action: 'navigate', screen: 'stock' })
    assert.equal(nav.navigation.screen, 'stock')
    // Competing writes carry the same observed revision; exactly one can advance it.
    const payloads = ['One', 'Two'].map((name) => ({
      arguments: { action: 'draft_customer', fields: { name, phone: '+919000000092' } },
      draftRevision: revision,
      toolCallId: randomUUID(),
    }))
    const concurrent = await Promise.all(
      payloads.map((payload) =>
        realFetch(base + `/app-api/voice/tools/${session.sessionId}`, {
          method: 'POST',
          headers: {
            Authorization: tool.server.headers.Authorization,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }),
      ),
    )
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409])
    checks++
    const oldRevision = revision
    const resynced = await command({ action: 'get_bill_total' })
    assert.equal(resynced.contextRevision, oldRevision + 1)
    checks++
    await command({ action: 'cancel_draft' })
    // Real SQL filtering for calendar periods, independent of the HTTP limiter.
    const yesterday = voicePeriodRange('Yesterday')
    const history = await store.create({
      collection: 'bills',
      user,
      overrideAccess: false,
      data: {
        paymentMethod: 'credit',
        paymentStatus: 'due',
        items: [{ name: 'Historical test line', quantity: 1, unit: 'piece', unitPrice: 2.5 }],
      },
    })
    const historicalAt = new Date(Date.parse(yesterday.from) + 3600000)
    await db.execute('UPDATE dukaan_bills SET createdAt=? WHERE id=? AND shop=?', [
      historicalAt,
      history.id,
      shopOf(user),
    ])
    for (const period of ['Day', 'Yesterday', 'ThisWeek', 'ThisMonth'] as const) {
      const range = voicePeriodRange(period)
      const oldIncluded =
        historicalAt.getTime() >= Date.parse(range.from) &&
        historicalAt.getTime() <= Date.parse(range.to)
      const expected = (period === 'Yesterday' ? 0 : 75) + (oldIncluded ? 2.5 : 0)
      const report = (await executeAgoraTool(
        user,
        session.sessionId,
        {
          arguments: { action: 'insights', period },
          toolCallId: randomUUID(),
          draftRevision: revision,
        },
        store,
      )) as any
      assert.equal(report.data.sales, expected)
      checks++
    }
    const retired = await realFetch(base + '/app-api/voice/session/receipt', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.sessionId, text: 'Saved' }),
    })
    assert.equal(retired.status, 410)
    checks++
    const pendingCustomer = await executeAgoraTool(
      user,
      session.sessionId,
      {
        arguments: {
          action: 'draft_customer',
          fields: { name: 'Restored draft customer', phone: '+919000000099' },
        },
        toolCallId: randomUUID(),
        draftRevision: revision,
      },
      store,
    )
    await stopVoiceSession(user, session.sessionId, false, false, true)
    assert.equal(stopCalls, 1)
    assert.equal(
      (await loadSession(user, session.sessionId, undefined, false, true)).status,
      'stopped',
    )
    started = null
    checks++
    // Simulate a preserved draft from the prior version without the new hasDraft marker.
    await db.execute(
      "UPDATE dukaan_voice_sessions SET expiresAt=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE),config=JSON_REMOVE(config,'$.hasDraft') WHERE id=?",
      [session.sessionId],
    )
    assert.equal((await findRecoverableDraft(user))?.sessionId, session.sessionId)
    const restored = await startVoiceSession(user, {
      engine: 'agora',
      mode: 'shop',
      language: 'hi',
      requestId: randomUUID(),
      restoreDraftFrom: session.sessionId,
    })
    started = restored
    assert.equal(restored.draft?.resource, 'customers')
    assert.equal(restored.draft?.data.name, 'Restored draft customer')
    assert(restored.draft!.revision > (pendingCustomer.draft as any).revision)
    assert.equal(
      readConversation(await loadSession(user, session.sessionId, undefined, false, true)).draft,
      undefined,
    )
    await stopVoiceSession(user, restored.sessionId, false, false, true)
    started = null
    await db.execute(
      'UPDATE dukaan_voice_sessions SET expiresAt=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE) WHERE id=?',
      [restored.sessionId],
    )
    const restoredId = (
      await confirmDraft(user, restored.sessionId, restored.draft!.revision, 'हाँ', undefined, store)
    ).recordId
    assert.equal(
      (
        await confirmDraft(
          user,
          restored.sessionId,
          restored.draft!.revision,
          'हाँ',
          undefined,
          store,
        )
      ).recordId,
      restoredId,
    )
    assert.equal(
      (
        await store.find({
          collection: 'customers',
          user,
          overrideAccess: false,
          where: { name: { equals: 'Restored draft customer' } },
        })
      ).totalDocs,
      1,
    )
    assert.equal(await findRecoverableDraft(user), null)
    checks += 7
    assert.equal(process.env.SARVAM_API_KEY, '')
    const percentiles = (samples: number[]) => {
      const sorted = [...samples].sort((a, b) => a - b)
      return {
        samples: samples.length,
        p50Ms: Number(sorted[Math.ceil(sorted.length * 0.5) - 1].toFixed(2)),
        p95Ms: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2)),
      }
    }
    const result = {
      checks,
      externalRequestsMocked: true,
      realProviderRequests: 0,
      secretSetProvisioningMocked: secretWrites,
      sessionStopCalls: stopCalls,
      toolRequests: latencies.length,
      toolHttpMedianMs: Number(
        [...latencies].sort((a, b) => a - b)[Math.floor(latencies.length / 2)].toFixed(2),
      ),
      providerLatencyMeasured: false,
      benchmark: {
        scope:
          'Local disposable MariaDB + dev HTTP; provider network mocked. Mixed command actions; no production latency claim.',
        toolCallback: percentiles(latencies),
        databasePerCallback: percentiles(databaseLatencies),
        confirmation: percentiles(saveLatencies),
        stateRefresh: percentiles(refreshLatencies),
        sessionStartup: {
          measured: false,
          reason: 'Provider mocked; not a live startup benchmark',
        },
        rtcConnection: { measured: false },
        firstTranscript: { measured: false },
        firstAudio: { measured: false },
      },
    }
    await writeFile('docs/AGORA_NO_SARVAM_RESULTS.json', JSON.stringify(result, null, 2) + '\n')
    console.log('AGORA_NO_SARVAM', JSON.stringify(result))
  } finally {
    if (started && testUser) await stopVoiceSession(testUser, started.sessionId).catch(() => {})
    globalThis.fetch = realFetch
    if (oldOrigin === undefined) delete process.env.APP_PUBLIC_URL
    else process.env.APP_PUBLIC_URL = oldOrigin
    await db.end()
  }
})

test('voice calendar periods have exact IST boundaries across midnight and month/year transitions', () => {
  const at = new Date('2026-11-21T10:00:00.000Z')
  assert.deepEqual(voicePeriodRange('Yesterday', at), {
    from: '2026-11-19T18:30:00.000Z',
    to: '2026-11-20T18:29:59.999Z',
  })
  assert.equal(voicePeriodRange('ThisWeek', at).from, '2026-11-15T18:30:00.000Z')
  assert.equal(voicePeriodRange('ThisMonth', at).from, '2026-10-31T18:30:00.000Z')
  assert.equal(
    voicePeriodRange('Yesterday', new Date('2026-01-01T00:00:00Z')).from,
    '2025-12-30T18:30:00.000Z',
  )
})
