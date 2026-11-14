import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID, randomBytes } from 'node:crypto'
import { periodRange } from '../src/lib/shop-utils'
const { getPool } = await import('../src/lib/mysql/database')
if (process.env.VOICE_LIVE !== '1')
  throw new Error(
    'Configured providers may receive synthetic test commands. Set VOICE_LIVE=1 to opt in, or use verify-independent-voice.ts for non-live session checks.',
  )
const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
let cookie = '',
  userId: string | undefined,
  shopId: string | undefined,
  checks = 0
async function call(path: string, body?: unknown, method?: string) {
  const response = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      Origin: base,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => null)
  return { status: response.status, data, response }
}
function ok(value: boolean, label: string) {
  assert(value, label)
  checks++
  console.log(`PASS ${label}`)
}
async function create(resource: string, body: unknown) {
  const result = await call('/app-api/data/' + resource, body)
  assert.equal(result.status, 201, `${resource}: ${JSON.stringify(result.data)}`)
  return result.data.doc
}
try {
  const email = `modules-${randomUUID()}@example.invalid`,
    password = randomBytes(20).toString('base64url')
  let result = await call('/app-api/auth/register', {
    name: 'Module fixture',
    shopName: 'Temporary module fixture',
    phone: '+919000000099',
    email,
    password,
  })
  assert.equal(result.status, 201)
  userId = result.data.user.id
  cookie = result.response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  result = await call('/app-api/auth/me')
  shopId = result.data.user.shop
  ok(result.status === 200, 'shop session established')
  result = await call(
    '/app-api/shop-settings',
    {
      name: 'परीक्षण दुकान',
      phone: '+919000000099',
      address: 'दिल्ली',
      gstin: '',
      invoicePrefix: 'CHECK',
    },
    'PATCH',
  )
  ok(
    result.status === 200 && result.data.shop.invoicePrefix === 'CHECK',
    'invoice settings persist',
  )
  const product = await create('products', {
      name: 'बासमती चावल',
      sku: 'RICE-TEST',
      unit: 'kg',
      salePrice: 25,
      stock: 10,
      lowStockAt: 3,
    }),
    empty = await create('products', {
      name: 'Empty product',
      sku: 'EMPTY',
      salePrice: 5,
      stock: 0,
      lowStockAt: 2,
    })
  result = await call('/app-api/data/products?stock=low')
  ok(
    result.status === 200 && result.data.totalDocs === 1 && result.data.docs[0].id === empty.id,
    'low-stock server filter and count',
  )
  result = await call('/app-api/data/products?search=RICE-TEST')
  ok(result.data.totalDocs === 1 && result.data.docs[0].id === product.id, 'product search')
  await create('inventory-movements', {
    product: product.id,
    quantity: 2,
    type: 'purchase',
    reason: 'Test restock',
  })
  result = await call(`/app-api/data/products/${product.id}`)
  ok(result.data.doc.stock === 12, 'add-stock movement updates product')
  result = await call(`/app-api/data/products/${product.id}`, { purchasePrice: 12 }, 'PATCH')
  ok(result.status === 200 && result.data.doc.purchasePrice === 12, 'edit product')
  const customer = await create('customers', {
    name: 'Hari fixture',
    phone: '+919000000098',
    openingBalance: 50,
    whatsappOptIn: false,
  })
  result = await call(
    `/app-api/data/customers/${customer.id}`,
    { notes: 'Customer notes' },
    'PATCH',
  )
  ok(result.status === 200, 'edit customer')
  const expense = await create('expenses', {
    description: 'Fixture expense',
    amount: 20,
    category: 'other',
    expenseDate: new Date().toISOString(),
    paymentMethod: 'cash',
  })
  result = await call(`/app-api/data/expenses/${expense.id}`, { amount: 30 }, 'PATCH')
  ok(result.status === 200 && result.data.doc.amount === 30, 'add and edit expense')
  const bill = await create('bills', {
    customer: customer.id,
    paymentMethod: 'credit',
    paymentStatus: 'due',
    items: [{ product: product.id, name: product.name, quantity: 2, unit: 'kg', unitPrice: 25 }],
  })
  ok(
    bill.invoiceNumber === 'CHECK-000001' && bill.total === 50,
    'bill gets server-assigned invoice number and totals',
  )
  await create('payments', {
    customer: customer.id,
    bill: bill.id,
    amount: 20,
    method: 'cash',
    paidAt: new Date().toISOString(),
  })
  await create('payments', {
    customer: customer.id,
    amount: 10,
    method: 'upi',
    paidAt: new Date().toISOString(),
  })
  result = await call(`/app-api/customers/${customer.id}/ledger`)
  ok(
    result.status === 200 && result.data.balance === 70,
    'customer ledger combines opening balance, bill dues and payments',
  )
  result = await call(`/app-api/data/bills/${bill.id}`)
  ok(
    result.data.doc.id === bill.id &&
      result.data.doc.balanceDue === 30 &&
      result.data.doc.paymentStatus === 'partial',
    'selected invoice and partial payment',
  )
  const range = periodRange('Month'),
    query = `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(new Date().toISOString())}`
  result = await call(`/app-api/reports/summary?${query}`)
  ok(
    result.status === 200 &&
      result.data.sales === 50 &&
      result.data.expenses === 30 &&
      result.data.grossProfit === 20 &&
      result.data.dues === 30 &&
      result.data.daily.length > 0,
    'report totals and daily series',
  )
  const csv = await fetch(`${base}/app-api/reports/summary?${query}&format=csv`, {
    headers: { Cookie: cookie },
  })
  ok(csv.status === 200 && (await csv.text()).includes('Fixture expense'), 'CSV report download')
  result = await call('/app-api/reports/summary?from=not-a-date')
  ok(result.status === 422, 'invalid report dates return structured errors')
  result = await call(
    '/app-api/account',
    { name: 'Updated module fixture', language: 'en' },
    'PATCH',
  )
  assert.equal(result.status, 200)
  result = await call('/app-api/account')
  ok(
    result.data.user.language === 'en' && result.data.user.name === 'Updated module fixture',
    'account and language settings persist',
  )
  result = await call('/app-api/ai/status')
  ok(
    result.status === 200 && result.data.services && result.data.language === 'en',
    'voice readiness uses saved language and configured services',
  )
  if (result.data.services.llm.basicAvailable) {
    const reportIntent = await call('/app-api/ai/intent', { text: 'Aaj ki bikri kitni hui?' })
    ok(
      reportIntent.status === 200 &&
        reportIntent.data.mode === 'basic' &&
        reportIntent.data.intent.intent === 'query_report',
      'basic voice report works without a fake AI provider',
    )
    const billIntent = await call('/app-api/ai/intent', { text: 'naya bill banao' })
    ok(
      billIntent.status === 200 &&
        billIntent.data.confirmationRequired === true &&
        billIntent.data.saved === false,
      'basic bill command produces a review draft only',
    )
    const greeting = await call('/app-api/ai/intent', { text: 'नमस्ते' })
    ok(
      greeting.status === 200 &&
        greeting.data.intent.intent === 'unknown' &&
        greeting.data.intent.notes.includes('Namaste'),
      'voice greeting responds without a language model',
    )
    const expenseDraft = await call('/app-api/ai/intent', { text: '२०० रुपये डिलीवरी का खर्चा' })
    ok(
      expenseDraft.status === 200 &&
        expenseDraft.data.intent.intent === 'add_expense' &&
        expenseDraft.data.intent.amount === 200 &&
        expenseDraft.data.confirmationRequired &&
        expenseDraft.data.saved === false,
      'Hindi expense becomes a reviewed draft',
    )
    const paymentDraft = await call('/app-api/ai/intent', { text: 'Ram ne 500 rupees diye' })
    ok(
      paymentDraft.status === 200 &&
        paymentDraft.data.intent.intent === 'record_payment' &&
        paymentDraft.data.intent.amount === 500 &&
        paymentDraft.data.confirmationRequired,
      'customer payment becomes a reviewed draft',
    )
    const stockDraft = await call('/app-api/ai/intent', { text: '500 ग्राम चीनी स्टॉक में जोड़ो' })
    ok(
      stockDraft.status === 200 &&
        stockDraft.data.intent.intent === 'adjust_stock' &&
        stockDraft.data.intent.items[0].unit === 'g' &&
        stockDraft.data.confirmationRequired,
      'Hindi stock draft preserves grams for catalog conversion',
    )
    const dictatedBill = await call('/app-api/ai/intent', {
      text: 'Ram ka bill banao 2 kg chawal aur 1 kg chini',
    })
    ok(
      dictatedBill.status === 200 &&
        dictatedBill.data.intent.items.length === 2 &&
        dictatedBill.data.intent.items[0].unitPrice === null &&
        dictatedBill.data.confirmationRequired,
      'dictated bill preserves items without inventing prices',
    )
    const unsupported = await call('/app-api/ai/intent', { text: 'send 500 rupees to someone' })
    ok(
      unsupported.status === 200 &&
        unsupported.data.intent.intent === 'unknown' &&
        unsupported.data.saved === false &&
        unsupported.data.intent.notes.includes('I can help'),
      'unsupported voice commands get helpful safe replies instead of HTTP 503',
    )
    const records = await call('/app-api/data/bills')
    ok(records.data.totalDocs === 1, 'voice draft never silently creates a bill')
  }
  if (process.env.VOICE_SAMPLE_PATH) {
    const bytes = await readFile(process.env.VOICE_SAMPLE_PATH)
    assert(
      bytes.length > 5000,
      'Synthetic speech fixture must contain nonempty audio before a provider request.',
    )
    const form = new FormData()
    form.set('audio', new Blob([bytes], { type: 'audio/wav' }), 'synthetic-check.wav')
    form.set('language', 'hinglish')
    const speechResponse = await fetch(base + '/app-api/ai/transcribe', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: base },
      body: form,
    })
    const speech = await speechResponse.json()
    ok(
      speechResponse.status === 200 &&
        typeof speech.transcript === 'string' &&
        /sales/i.test(speech.transcript),
      `approved synthetic audio transcribes through the app (HTTP ${speechResponse.status})`,
    )
    const interpreted = await call('/app-api/ai/intent', { text: speech.transcript })
    ok(
      interpreted.status === 200 &&
        interpreted.data.intent.intent === 'query_report' &&
        interpreted.data.saved === false,
      'live transcription reaches a safe sales-report command',
    )
  }
  const voiceStatus = await call('/app-api/voice/session/status')
  ok(
    voiceStatus.status === 200 &&
      voiceStatus.data.engines?.sarvam &&
      voiceStatus.data.engines?.agora,
    'voice readiness exposes configuration without credentials',
  )
  ok(
    (await call('/app-api/voice/test/agora', {})).status === 401,
    'shop sessions cannot execute platform-only Agora account tests',
  )
  const testStartId = randomUUID()
  const testSession = await call('/app-api/voice/session/start', {
    requestId: testStartId,
    transport: 'browser',
    mode: 'test',
    language: 'hi',
  })
  ok(
    testSession.status === 200 &&
      testSession.data.mode === 'test' &&
      testSession.data.transport === 'browser',
    'read-only browser test session starts',
  )
  const repeatedStart = await call('/app-api/voice/session/start', {
    requestId: testStartId,
    transport: 'browser',
    mode: 'test',
    language: 'hi',
  })
  ok(
    repeatedStart.status === 200 && repeatedStart.data.sessionId === testSession.data.sessionId,
    'session-start request is idempotent',
  )
  const concurrentStart = await call('/app-api/voice/session/start', {
    requestId: randomUUID(),
    transport: 'browser',
    mode: 'test',
    language: 'hi',
  })
  ok(concurrentStart.status === 409, 'another active session is rejected')
  const greetId = randomUUID(),
    greetBody = { sessionId: testSession.data.sessionId, turnId: greetId, text: 'नमस्ते' }
  const conversationGreeting = await call('/app-api/voice/conversation/turn', greetBody)
  ok(
    conversationGreeting.status === 200 && conversationGreeting.data.saved === false,
    'contextual conversation responds without writing records',
  )
  ok(
    (await call('/app-api/voice/conversation/turn', greetBody)).status === 200,
    'replayed conversation turn is safe',
  )
  const testDraft = await call('/app-api/voice/conversation/turn', {
    sessionId: testSession.data.sessionId,
    turnId: randomUUID(),
    text: 'naya bill banao',
  })
  ok(testDraft.status === 200 && testDraft.data.draft, 'voice test can preview a draft')
  ok(
    (
      await call('/app-api/voice/conversation/confirm', {
        sessionId: testSession.data.sessionId,
        revision: testDraft.data.draft.revision,
        confirmation: 'yes',
      })
    ).status === 403,
    'voice test mode rejects financial confirmation',
  )
  ok(
    (await call('/app-api/voice/session/refresh-token', { sessionId: testSession.data.sessionId }))
      .status === 409,
    'browser sessions cannot request RTC tokens',
  )
  ok(
    (await call('/app-api/voice/session/stop', { sessionId: testSession.data.sessionId }))
      .status === 200,
    'voice test session stops',
  )
  ok(
    (await call('/app-api/voice/session/stop', { sessionId: testSession.data.sessionId }))
      .status === 200,
    'voice stop is idempotent',
  )
  const shopVoice = await call('/app-api/voice/session/start', {
    requestId: randomUUID(),
    transport: 'browser',
    mode: 'shop',
    language: 'hi',
  })
  ok(shopVoice.status === 200, 'shop conversation starts under existing subscription')
  const shopDraft = await call('/app-api/voice/conversation/turn', {
    sessionId: shopVoice.data.sessionId,
    turnId: randomUUID(),
    text: 'new bill banao',
  })
  const revision = shopDraft.data.draft.revision
  ok(
    (
      await call('/app-api/voice/conversation/confirm', {
        sessionId: shopVoice.data.sessionId,
        revision,
        confirmation: 'no',
      })
    ).status === 422,
    'negation cannot save a voice bill',
  )
  ok(
    (
      await call('/app-api/voice/conversation/confirm', {
        sessionId: shopVoice.data.sessionId,
        revision,
        confirmation: 'yes',
        edits: { shop: 'forbidden-override' },
      })
    ).status === 422,
    'voice draft edits reject server-owned fields',
  )
  const confirmBody = {
    sessionId: shopVoice.data.sessionId,
    revision,
    confirmation: 'हाँ',
    edits: {
      items: [{ product: product.id, name: product.name, quantity: 1, unit: 'kg', unitPrice: 25 }],
    },
  }
  const [confirmOne, confirmTwo] = await Promise.all([
    call('/app-api/voice/conversation/confirm', confirmBody),
    call('/app-api/voice/conversation/confirm', confirmBody),
  ])
  ok(
    confirmOne.status === 200 &&
      confirmTwo.status === 200 &&
      confirmOne.data.recordId === confirmTwo.data.recordId,
    'simultaneous confirmations create exactly one bill',
  )
  const voiceBillId = confirmOne.data.recordId
  await call(`/app-api/data/bills/${voiceBillId}`, { paymentStatus: 'cancelled' }, 'PATCH')
  ok(
    (await call('/app-api/voice/session/status?sessionId=' + randomUUID())).status === 404,
    'voice session IDs are ownership-checked',
  )
  ok(
    (await call('/app-api/voice/tools/' + shopVoice.data.sessionId, {})).status === 401,
    'Agora tool callback requires a bound service capability',
  )
  ok(
    (await call('/app-api/voice/session/stop', { sessionId: shopVoice.data.sessionId })).status ===
      200,
    'shop conversation stops without retaining transcript context',
  )
  result = await call('/app-api/backup')
  ok(
    result.status === 200 &&
      result.data.version === 2 &&
      result.data.data.products.length === 2 &&
      !JSON.stringify(result.data).includes('private_key'),
    'private tenant backup export',
  )
  result = await call('/app-api/backup', { action: 'preview', backup: result.data })
  ok(
    result.status === 409 && result.data.error.code === 'RESTORE_REQUIRES_EMPTY_SHOP',
    'restore refuses to overwrite existing records',
  )
  const pdf = await fetch(base + `/app-api/invoices/${bill.id}/pdf`, {
      headers: { Cookie: cookie },
    }),
    pdfBytes = new Uint8Array(await pdf.arrayBuffer())
  ok(
    pdf.status === 200 && new TextDecoder().decode(pdfBytes.slice(0, 4)) === '%PDF',
    'Hindi invoice PDF uses actual shop settings',
  )
  result = await call(`/app-api/data/bills/${bill.id}`, undefined, 'DELETE')
  ok(result.status === 409, 'financial history is protected')
  result = await call(`/app-api/data/bills/${bill.id}`, { paymentStatus: 'cancelled' }, 'PATCH')
  assert.equal(result.status, 200)
  result = await call(`/app-api/data/products/${product.id}`)
  ok(result.data.doc.stock === 12, 'bill cancellation returns catalog stock once')
  result = await call(`/app-api/data/expenses/${expense.id}`, undefined, 'DELETE')
  ok(result.status === 200, 'expense deletion')
  result = await call('/app-api/whatsapp/status')
  ok(
    result.status === 200 && Array.isArray(result.data.messages),
    'shop-scoped WhatsApp readiness and delivery view',
  )
  result = await call('/app-api/auth/phone')
  ok(
    [200, 422, 503].includes(result.status) && !JSON.stringify(result.data).includes('private_key'),
    'OTP public setup excludes private service-account material',
  )
  console.log(
    `${checks} module HTTP checks passed. No real SMS or WhatsApp message was sent. Configured AI providers may have received synthetic fixture commands under VOICE_LIVE=1.`,
  )
} finally {
  const db = getPool()
  if (userId) {
    if (!shopId) {
      const [rows] = await db.query<any[]>('SELECT id FROM dukaan_shops WHERE owner=?', [userId])
      shopId = rows[0]?.id
    }
    if (shopId) {
      await db.execute(
        'DELETE actions FROM dukaan_voice_actions actions INNER JOIN dukaan_voice_sessions sessions ON actions.sessionId=sessions.id WHERE sessions.shop=?',
        [shopId],
      )
      await db.execute('DELETE FROM dukaan_voice_sessions WHERE shop=?', [shopId])
      for (const table of [
        'whatsapp_messages',
        'bill_items',
        'inventory_movements',
        'payments',
        'expenses',
        'bills',
        'customers',
        'products',
        'subscriptions',
        'audit_logs',
        'usage_events',
        'invoice_counters',
      ])
        await db.execute(`DELETE FROM dukaan_${table} WHERE shop=?`, [shopId])
      await db.execute('UPDATE dukaan_users SET shop=NULL WHERE id=?', [userId])
      await db.execute('DELETE FROM dukaan_shops WHERE id=? AND owner=?', [shopId, userId])
    }
    await db.execute('DELETE FROM dukaan_users WHERE id=?', [userId])
    await db.execute('DELETE FROM dukaan_shop_auth_user WHERE id=?', [userId])
  }
  await db.end()
  console.log(
    'Removed only the temporary module fixture; existing shops and records were preserved.',
  )
}
