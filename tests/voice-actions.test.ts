// These tests use memory only. They never load .env.local, open MySQL, or call providers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { commandSchema, runCommand } from '../src/lib/voice/commands'
import {
  confirmDraft,
  saveConversation,
  type Conversation,
  type ConversationSession,
  type VoiceUser,
} from '../src/lib/voice/repository'
import { voiceTrigger } from '../src/lib/voice/triggers'
import { localAgoraCommand } from '../src/lib/voice/conversation'
import { isExplicitConfirmation } from '../src/lib/voice/catalog'
import type { MySQLStore } from '../src/lib/mysql/store'
import { schemas } from '../src/lib/mysql/schema'
import { ApiError } from '../src/lib/api-error'
import { normalizeTranscripts, conversationPanels } from '../src/lib/voice/transcripts'
import { dictationTurn } from '../src/lib/voice/dictation'
import { calculateBillAmounts } from '../src/lib/bill-calculations'

process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString('base64')
const user = { id: 'owner', shop: 'shop-one', active: true, collection: 'users' } as VoiceUser

type Row = Record<string, any>
class MemoryStore {
  records: Record<string, Row[]> = {
    products: [],
    customers: [],
    expenses: [],
    bills: [],
    payments: [],
    'inventory-movements': [],
    'audit-logs': [],
  }
  actions: Row[] = []
  row = {
    id: randomUUID(),
    shop: 'shop-one',
    userId: 'owner',
    config: { engine: 'sarvam' },
    context: null,
    status: 'active',
    expiresAt: new Date(Date.now() + 60000),
    mode: 'shop',
  } as unknown as ConversationSession
  failBillCreate = false
  calls: { collection: string; overrideAccess: boolean; user?: VoiceUser }[] = []
  async withShopLock(_shop: string, run: (store: MySQLStore) => Promise<unknown>) {
    const before = structuredClone({ records: this.records, row: this.row, actions: this.actions })
    try {
      return await run(this as unknown as MySQLStore)
    } catch (error) {
      this.records = before.records
      this.row = before.row
      this.actions = before.actions
      throw error
    }
  }
  getTransactionConnection() {
    return {
      query: async (sql: string, args: unknown[]) => {
        if (sql.includes('FROM dukaan_voice_sessions'))
          if (sql.includes('requestId=?'))
            return [
              [
                args[0] === this.row.shop &&
                args[1] === this.row.userId &&
                args[2] === this.row.requestId
                  ? { id: this.row.id }
                  : null,
              ].filter(Boolean),
            ]
          else
            return [
              [
                args[0] === this.row.id && args[1] === this.row.shop && args[2] === this.row.userId
                  ? this.row
                  : null,
              ].filter(Boolean),
            ]
        if (sql.includes('FROM dukaan_voice_actions'))
          return [
            this.actions.filter(
              (action) => action.sessionId === args[0] && action.revision === args[1],
            ),
          ]
        throw new Error(`Unexpected memory query: ${sql}`)
      },
      execute: async (sql: string, args: unknown[]) => {
        if (sql.startsWith('UPDATE dukaan_voice_sessions SET context='))
          this.row.context = JSON.parse(String(args[0]))
        else if (sql.startsWith('INSERT INTO dukaan_voice_sessions'))
          this.row = {
            ...this.row,
            id: String(args[0]),
            shop: String(args[1]),
            userId: String(args[2]),
            requestId: String(args[3]),
            transport: args[4] as 'browser',
            mode: args[5] as 'shop',
            status: String(args[6]),
            config: JSON.parse(String(args[7])),
            channel: String(args[8]),
            clientUid: String(args[9]),
            agentUid: String(args[10]),
            expiresAt: new Date(Date.now() + Number(args[11]) * 1000),
            context: null,
          }
        else if (sql.startsWith('INSERT INTO dukaan_voice_actions'))
          this.actions.push({
            sessionId: args[1],
            revision: args[2],
            resource: args[3],
            recordId: args[4],
          })
        else throw new Error(`Unexpected memory write: ${sql}`)
        return [{}]
      },
    }
  }
  private scoped(options: Row) {
    this.calls.push(options as any)
    assert.equal(options.overrideAccess, false)
    assert.equal(options.user?.id, user.id)
    return (this.records[options.collection] || []).filter((row) => row.shop === options.user.shop)
  }
  private matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, condition]) => {
      if (key === 'and') return condition.every((part: Row) => this.matches(row, part))
      if (key === 'or') return condition.some((part: Row) => this.matches(row, part))
      return Object.entries(condition as Row).every(([op, value]) =>
        op === 'equals'
          ? typeof row[key] === 'string' && typeof value === 'string'
            ? row[key].normalize('NFKC').toLowerCase() === value.normalize('NFKC').toLowerCase()
            : row[key] === value
          : op === 'not_equals'
            ? row[key] !== value
            : op === 'greater_than_equal'
              ? row[key] >= value!
              : op === 'less_than_equal'
                ? row[key] <= value!
                : true,
      )
    })
  }
  async find(options: Row) {
    if (options.collection === 'subscriptions')
      return {
        docs: [
          {
            startsAt: '2026-01-01T00:00:00Z',
            endsAt: '2099-01-01T00:00:00Z',
            plan: { active: true, reportsEnabled: true },
          },
        ],
      }
    const docs = this.scoped(options).filter((row) => this.matches(row, options.where))
    return { docs: structuredClone(docs), totalDocs: docs.length, hasNextPage: false }
  }
  async findByID(options: Row) {
    const doc = this.scoped(options).find((row) => row.id === options.id)
    if (!doc) throw new ApiError(404, 'NOT_FOUND', 'Record not found')
    return structuredClone(doc)
  }
  async create(options: Row) {
    if (options.collection === 'audit-logs') return { id: randomUUID() }
    this.scoped(options)
    if (options.collection === 'bills' && this.failBillCreate)
      throw new Error('Synthetic create failure')
    const schema =
      options.collection === 'bills'
        ? schemas.bills.omit({ invoiceNumber: true })
        : schemas[options.collection as keyof typeof schemas]
    const data = schema.parse(options.data)
    const doc = { ...data, id: randomUUID(), shop: user.shop, updatedAt: new Date().toISOString() }
    this.records[options.collection].push(doc)
    return doc
  }
  async update(options: Row) {
    const before = await this.findByID(options)
    const after = { ...before, ...options.data, updatedAt: new Date().toISOString() }
    this.records[options.collection] = this.records[options.collection].map((row) =>
      row.id === options.id ? after : row,
    )
    return after
  }
}
function fixture() {
  const memory = new MemoryStore(),
    store = memory as unknown as MySQLStore
  const context: Conversation = { history: [], revision: 0 }
  const command = (input: unknown) => runCommand(user, commandSchema.parse(input), context, store)
  const save = async (confirmation = 'हाँ') => {
    await saveConversation(store, memory.row, context)
    return confirmDraft(
      user,
      memory.row.id,
      context.draft!.revision,
      confirmation,
      undefined,
      store,
    )
  }
  return { memory, store, context, command, save }
}

test('explicit local triggers cover navigation, billing, customers, products and edits', () => {
  assert.equal(voiceTrigger('bill banao')?.action, 'open_create_bill')
  for (const [phrase, screen] of [
    ['stock kholo', 'stock'],
    ['open customers', 'customers'],
    ['reports दिखाओ', 'reports'],
    ['go to settings', 'settings'],
    ['खर्च खोलो', 'expenses'],
  ])
    assert.equal(voiceTrigger(phrase)?.screen, screen)
  assert.equal(voiceTrigger('open bill DKN-000123')?.query, 'DKN-000123')
  assert.deepEqual(voiceTrigger('add customer Ramesh phone 9876543210 address Jaipur')?.fields, {
    name: 'Ramesh',
    phone: '9876543210',
    address: 'Jaipur',
  })
  assert.equal(
    voiceTrigger('add product Sugar sku SUG price 50 stock 20 unit kg')?.fields?.salePrice,
    50,
  )
  assert.equal(voiceTrigger('edit customer Ramesh phone 9876500000')?.query, 'Ramesh')
  assert.equal(voiceTrigger('चीनी 3 kg कर दो')?.action, 'update_bill_item')
  assert.equal(voiceTrigger('remove stock 2 kg sugar')?.direction, 'remove')
  assert.equal(voiceTrigger('today total sales insights')?.action, 'insights')
  for (const phrase of ['bill save karo', 'save customer', 'खर्च सेव कर दो', 'product save karo'])
    assert(isExplicitConfirmation(phrase), phrase)
  for (const phrase of [
    'save customer later',
    'do not save bill',
    'हाँ लेकिन पहले कीमत बदलो',
    'yes save bill but change price',
    'बिल बना दो',
    'update bill',
  ])
    assert(!isExplicitConfirmation(phrase), phrase)
  assert.equal(voiceTrigger('do not open stock'), null)
})
test('customer and product drafts save through the real confirmation boundary and replay safely', async () => {
  for (const [action, fields, resource] of [
    ['draft_customer', { name: 'Ramesh', phone: '9876543210', address: 'Jaipur' }, 'customers'],
    [
      'draft_product',
      { name: 'Sugar', sku: 'SUG', unit: 'kg', salePrice: 50, stock: 20 },
      'products',
    ],
  ] as const) {
    const { command, context, save, store, memory } = fixture()
    await command({ action, fields })
    assert.equal(memory.records[resource].length, 0)
    const revision = context.draft!.revision
    const result = await save()
    assert(result.saved)
    assert.equal(memory.records[resource].length, 1)
    await confirmDraft(user, memory.row.id, revision, 'हाँ', undefined, store)
    assert.equal(memory.records[resource].length, 1)
  }
})
test('incomplete, unconfirmed and test-only drafts cannot save', async () => {
  const f = fixture()
  await f.command({ action: 'draft_customer', fields: { name: 'Ramesh' } })
  await assert.rejects(f.save(), (error: any) => error.code === 'DRAFT_INCOMPLETE')
  await f.command({ action: 'update_draft', fields: { phone: '9876543210' } })
  await assert.rejects(
    f.save('do not save'),
    (error: any) => error.code === 'CONFIRMATION_REQUIRED',
  )
  f.memory.row.mode = 'test'
  await assert.rejects(f.save(), (error: any) => error.code === 'TEST_MODE')
  assert.equal(f.memory.records.customers.length, 0)
})
test('existing records are scoped, ambiguous matches do not edit, and stale edits preserve the draft', async () => {
  const f = fixture()
  await f.command(voiceTrigger('customer edit karo'))
  assert.equal(f.context.pendingEdit?.resource, 'customers')
  assert.equal(localAgoraCommand('Ramesh', f.context).query, 'Ramesh')
  f.memory.records.customers.push(
    {
      id: 'c1',
      shop: 'shop-one',
      name: 'Ramesh',
      phone: '1111111111',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'foreign',
      shop: 'other-shop',
      name: 'Other',
      phone: '2222222222',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
  )
  await f.command({
    action: 'edit_record',
    resource: 'customers',
    query: 'Other',
    fields: { address: 'No' },
  })
  assert.equal(f.context.draft, undefined)
  await f.command({
    action: 'edit_record',
    resource: 'customers',
    query: 'Ramesh',
    fields: { phone: '9876543210' },
  })
  assert.equal(f.context.draft!.operation, 'update')
  f.memory.records.customers[0].updatedAt = '2026-11-02T00:00:00.000Z'
  await assert.rejects(f.save(), (error: any) => error.code === 'RECORD_CHANGED')
  assert.equal(f.context.draft!.data.phone, '9876543210')
  assert.equal(f.memory.records.customers[0].phone, '1111111111')
  f.context.draft = undefined
  f.memory.records.customers.push({ ...f.memory.records.customers[0], id: 'c2' })
  const result = await f.command({ action: 'edit_record', resource: 'customers', query: 'Ramesh' })
  assert.match(result.response, /एक से अधिक/)
  assert.equal(f.context.draft, undefined)
})
test('bill item edits keep discount and require the latest revision for confirmation', async () => {
  const f = fixture()
  f.memory.records.products.push({
    id: 'sugar',
    shop: 'shop-one',
    name: 'Sugar',
    sku: 'SUG',
    active: true,
    unit: 'kg',
    salePrice: 50,
    stock: 20,
  })
  await f.command({ action: 'draft_bill', items: [{ name: 'Sugar', quantity: 2, unit: 'kg' }] })
  await f.command({ action: 'apply_bill_discount', amount: 10 })
  const oldRevision = f.context.draft!.revision
  await f.command({
    action: 'update_bill_item',
    query: 'Sugar',
    items: [{ name: 'Sugar', quantity: 3, unit: 'kg' }],
  })
  assert.equal((f.context.draft!.data.items as Row[])[0].quantity, 3)
  assert.equal(f.context.draft!.data.discount, 10)
  assert.equal(f.context.draft!.missing.length, 0)
  await saveConversation(f.store, f.memory.row, f.context)
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, oldRevision, 'हाँ', undefined, f.store),
    (error: any) => error.code === 'DRAFT_CHANGED',
  )
  assert.equal(localAgoraCommand('2 kg Sugar', f.context).action, 'draft_bill')
})
test('customer, product and expense edits update the existing record after confirmation', async () => {
  for (const [resource, record, fields] of [
    ['customers', { name: 'Ramesh', phone: '1111111111' }, { phone: '9876543210' }],
    [
      'products',
      { name: 'Sugar', sku: 'SUG', unit: 'kg', salePrice: 50, stock: 20 },
      { salePrice: 55 },
    ],
    [
      'expenses',
      {
        description: 'Delivery',
        amount: 50,
        category: 'delivery',
        paymentMethod: 'cash',
        expenseDate: new Date().toISOString(),
      },
      { amount: 60 },
    ],
  ] as const) {
    const f = fixture()
    f.memory.records[resource].push({
      ...record,
      id: 'existing',
      shop: 'shop-one',
      updatedAt: '2026-11-01T00:00:00.000Z',
    })
    await f.command({ action: 'edit_record', resource, query: 'existing', fields })
    await f.save('save changes')
    assert.equal(f.memory.records[resource].length, 1)
    for (const [key, value] of Object.entries(fields))
      assert.equal(f.memory.records[resource][0][key], value)
  }
})
test('stock, customer payment and expense drafts remain confirmation-only entries', async () => {
  const f = fixture()
  f.memory.records.products.push({
    id: 'sugar',
    shop: 'shop-one',
    name: 'Sugar',
    sku: 'SUG',
    active: true,
    unit: 'kg',
    salePrice: 50,
    stock: 20,
  })
  await f.command({
    action: 'draft_stock',
    items: [{ name: 'Sugar', quantity: 2, unit: 'kg' }],
    direction: 'remove',
  })
  assert.equal(f.memory.records['inventory-movements'].length, 0)
  await f.save('save changes')
  assert.equal(f.memory.records['inventory-movements'][0].quantity, -2)
  f.context.draft = undefined
  f.memory.records.customers.push({
    id: 'c1',
    shop: 'shop-one',
    name: 'Ramesh',
    phone: '1111111111',
  })
  await f.command({ action: 'draft_payment', customerName: 'Ramesh', amount: 100 })
  assert.equal(f.memory.records.payments.length, 0)
  await f.save('payment save karo')
  assert.equal(f.memory.records.payments[0].amount, 100)
  f.context.draft = undefined
  await f.command({
    action: 'draft_expense',
    fields: { description: 'Delivery', amount: 80, category: 'delivery', paymentMethod: 'upi' },
  })
  assert.equal(f.context.draft!.missing.length, 0)
  assert.equal(f.memory.records.expenses.length, 0)
  await f.save('save expense')
  assert.equal(f.memory.records.expenses[0].amount, 80)
})
test('unpaid invoice replacement is atomic and paid/ledger edits retain existing restrictions', async () => {
  const f = fixture()
  f.memory.records.bills.push({
    id: 'bill-one',
    shop: 'shop-one',
    invoiceNumber: 'DKN-000001',
    items: [{ name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 }],
    discount: 0,
    paymentMethod: 'cash',
    paymentStatus: 'due',
    updatedAt: '2026-11-01T00:00:00.000Z',
  })
  await f.command({
    action: 'edit_record',
    resource: 'bills',
    query: 'DKN-000001',
    fields: { discount: 5 },
  })
  assert.equal(f.context.draft!.operation, 'replace_bill')
  f.memory.failBillCreate = true
  await assert.rejects(f.save(), /Synthetic create failure/)
  assert.equal(f.memory.records.bills[0].paymentStatus, 'due')
  f.memory.failBillCreate = false
  await f.save()
  assert.equal(f.memory.records.bills[0].paymentStatus, 'cancelled')
  assert.equal(f.memory.records.bills.length, 2)
  f.context.draft = undefined
  f.memory.records.bills[0].paymentStatus = 'paid'
  await f.command({
    action: 'edit_record',
    resource: 'bills',
    query: 'DKN-000001',
    fields: { notes: 'Updated note' },
  })
  assert.equal(f.context.draft!.operation, 'update')
  const restricted = await f.command({
    action: 'add_bill_items',
    items: [{ name: 'Sugar', quantity: 10, unit: 'kg' }],
  })
  assert.match(restricted.response, /केवल ग्राहक का नाम या नोट/)
  f.context.draft = undefined
  const result = await f.command({ action: 'edit_record', resource: 'payments', query: 'payment' })
  assert.match(result.response, /पुरानी भुगतान/)
})
test('analytics dispatches to the scoped database aggregate and preserves an unsaved draft', async () => {
  const f = fixture()
  f.store.businessInsights = async (actor, from, to) => {
    assert.equal(actor.shop, user.shop)
    assert(from < to)
    return {
      range: { from, to },
      sales: 140,
      expenses: 40,
      collections: 120,
      dues: 20,
      billCount: 1,
      averageBill: 140,
      grossProfit: 100,
      salesLessExpenses: 100,
      daily: [],
      lowStock: [{ name: 'Sugar', stock: 2, unit: 'kg' }],
      lowStockCount: 1,
      topProducts: [],
      productSales: [],
      customerBalances: [],
    }
  }
  await f.command({ action: 'draft_expense', query: 'Delivery', amount: 50 })
  const revision = f.context.draft!.revision
  const report = await f.command({ action: 'insights' })
  assert.equal((report.data as Row).sales, 140)
  assert.equal((report.data as Row).collections, 120)
  assert.equal((report.data as Row).expenses, 40)
  assert.equal((report.data as Row).lowStock.length, 1)
  const navigation = await f.command({ action: 'navigate', screen: 'stock' })
  assert.equal((navigation.navigation as Row).screen, 'stock')
  assert.equal(f.context.draft!.revision, revision)
})
test('tool field allowlists reject ownership, consent, credential and server field injection', async () => {
  const f = fixture()
  for (const fields of [
    { shop: 'other-shop' },
    { apiKey: 'synthetic' },
    { invoiceNumber: 'HACK' },
    { whatsappOptIn: true },
  ])
    assert.throws(() => commandSchema.parse({ action: 'draft_customer', fields }))
  f.memory.records.products.push({
    id: 'p1',
    shop: 'shop-one',
    name: 'Sugar',
    sku: 'SUG',
    unit: 'kg',
    salePrice: 50,
    stock: 20,
    updatedAt: '2026-11-01T00:00:00.000Z',
  })
  await assert.rejects(
    f.command({
      action: 'edit_record',
      resource: 'products',
      query: 'Sugar',
      fields: { stock: 900 },
    }),
  )
})
test('transcript identity normalization and Sarvam messages populate both conversation panels', () => {
  const items = normalizeTranscripts(
    [
      { uid: 42, turn_id: 1, text: 'बिल बनाओ', status: 1 },
      { uid: 'agent', turn_id: 1, text: 'बिल तैयार कर रहा हूँ', status: 0 },
      { uid: 'stranger', turn_id: 1, text: 'unrelated', status: 1 },
    ],
    '42',
    'agent',
  )
  assert.equal(items.length, 2)
  assert.equal(conversationPanels(items, '42').users[0].text, 'बिल बनाओ')
  assert.equal(conversationPanels(items, '42').response, 'बिल तैयार कर रहा हूँ')
  const sarvam = conversationPanels([], undefined, [
    { role: 'user', text: 'आज की बिक्री' },
    { role: 'assistant', text: 'बिक्री ₹140 है' },
  ])
  assert.equal(sarvam.users[0].text, 'आज की बिक्री')
  assert.equal(sarvam.response, 'बिक्री ₹140 है')
})

test('dictation loads both new and existing contexts only through a transaction-bound store', async () => {
  const f = fixture()
  // Match the real MySQLStore: the root store has no transaction connection.
  // withShopLock supplies a separate transaction-bound store to its callback.
  const root = new Proxy(f.store, {
    get(target, key, receiver) {
      if (key === 'getTransactionConnection')
        return () => {
          throw new Error('An active transaction is required.')
        }
      const value = Reflect.get(target, key, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const requestId = randomUUID()
  const first = (await dictationTurn(
    user,
    {
      requestId,
      turnId: randomUUID(),
      text: 'bill banao',
    },
    root,
  )) as any
  assert.equal(first.saved, false)
  assert.equal(first.draft.resource, 'bills')
  const followup = (await dictationTurn(
    user,
    {
      requestId,
      turnId: randomUUID(),
      sessionId: first.sessionId,
      text: 'cancel bill',
    },
    root,
  )) as any
  assert.equal(followup.draft, null)
  assert.equal(f.memory.records.bills.length, 0)
})

test('dictation creates a text-only context, accumulates catalog bill items and reuses explicit confirmation', async () => {
  const f = fixture()
  f.memory.records.products.push(
    {
      id: 'sugar',
      shop: user.shop,
      name: 'Sugar',
      sku: 'SUG',
      active: true,
      unit: 'kg',
      salePrice: 55,
      stock: 20,
    },
    {
      id: 'flour',
      shop: user.shop,
      name: 'Flour',
      sku: 'FLR',
      active: true,
      unit: 'kg',
      salePrice: 45,
      stock: 20,
    },
  )
  f.memory.records.customers.push({
    id: 'ramesh',
    shop: user.shop,
    name: 'Ramesh',
    phone: '9876543210',
  })
  const requestId = randomUUID(),
    firstTurn = randomUUID()
  const send = (text: string, sessionId?: string, turnId = randomUUID()) =>
    dictationTurn(user, { requestId, turnId, sessionId, text }, f.store) as Promise<any>
  const first = await send(
    'Ramesh ke liye bill bana do, do kilo chini pachaas rupaye kilo.',
    undefined,
    firstTurn,
  )
  assert.equal(first.saved, false)
  assert.equal(first.inputMode, 'dictation')
  assert.equal(first.draft.data.customer, 'ramesh')
  assert.equal(first.draft.data.items[0].product, 'sugar')
  assert.equal(first.draft.data.items[0].quantity, 2)
  assert.equal(first.draft.data.items[0].unitPrice, 50)
  assert.equal(first.totals.total, 100)
  assert.equal(f.memory.row.status, 'dictation')
  assert.equal(f.memory.row.config.engine, undefined)
  assert.equal(f.memory.row.channel, '')
  assert.equal(f.memory.row.clientUid, '')
  assert.equal('localToolFallback' in f.memory.row.config, false)
  assert.equal('settings' in f.memory.row.config, false)
  assert.equal(f.memory.row.remoteId || null, null)
  const replay = await send(
    'Ramesh ke liye bill bana do, do kilo chini pachaas rupaye kilo.',
    undefined,
    firstTurn,
  )
  assert.deepEqual(replay, JSON.parse(JSON.stringify(first)))
  const second = await send('Ek kilo aata chaalis rupaye kilo.', first.sessionId)
  assert.equal(second.draft.data.items.length, 2)
  assert.equal(second.draft.data.items[1].product, 'flour')
  assert.equal(second.totals.total, 140)
  const revision = second.draft.revision
  const saveRequest = await send('bill save karo', first.sessionId)
  assert.equal(saveRequest.confirmationRequested, true)
  assert.equal(saveRequest.saved, false)
  assert.equal(f.memory.records.bills.length, 0)
  await assert.rejects(
    confirmDraft(user, first.sessionId, revision, 'do not save', undefined, f.store),
    /Explicit confirmation/,
  )
  await assert.rejects(confirmDraft(user, first.sessionId, revision, 'हाँ', { total: 1 }, f.store))
  assert.equal(f.memory.records.bills.length, 0)
  const saved = await confirmDraft(user, first.sessionId, revision, 'हाँ', undefined, f.store)
  assert.equal(saved.saved, true)
  assert.equal(f.memory.records.bills.length, 1)
  assert.equal(calculateBillAmounts(f.memory.records.bills[0].items).total, 140)
  assert.equal(
    (await confirmDraft(user, first.sessionId, revision, 'हाँ', undefined, f.store)).replayed,
    true,
  )
  assert.equal(f.memory.records.bills.length, 1)
})

test('dictation updates quantity and price, applies discount, totals and cancels without a write', async () => {
  const f = fixture()
  f.memory.row.config = { inputMode: 'dictation' }
  f.memory.row.status = 'dictation'
  f.memory.records.products.push(
    { id: 'sugar', shop: user.shop, name: 'Sugar', active: true, unit: 'kg', salePrice: 50 },
    { id: 'flour', shop: user.shop, name: 'Flour', active: true, unit: 'kg', salePrice: 40 },
  )
  const send = (text: string) =>
    dictationTurn(
      user,
      {
        sessionId: f.memory.row.id,
        requestId: randomUUID(),
        turnId: randomUUID(),
        text,
      },
      f.store,
    ) as Promise<any>
  const first = await send('बिल बनाओ १.२५ किलो चीनी ५० रुपये किलो और १ किलो आटा ४० रुपये किलो')
  assert.equal(first.totals.total, 102.5)
  const quantity = await send('chini 1.75 kg kar do')
  assert.equal(quantity.draft.data.items[0].quantity, 1.75)
  const price = await send('chini ka rate 40.25 kar do')
  assert.equal(price.draft.data.items[0].unitPrice, 40.25)
  const discounted = await send('discount 5.25')
  assert.equal(discounted.draft.data.discount, 5.25)
  const total = await send('calculate total')
  assert.equal(total.totals.total, 105.1875)
  const englishQuantity = await send('set sugar quantity to 0.5 kg')
  assert.equal(englishQuantity.draft.data.items[0].quantity, 0.5)
  const hindiQuantity = await send('चीनी की मात्रा डेढ़ किलो कर दो')
  assert.equal(hindiQuantity.draft.data.items[0].quantity, 1.5)
  const englishPrice = await send('set sugar price to 50.25')
  assert.equal(englishPrice.draft.data.items[0].unitPrice, 50.25)
  const removed = await send('remove flour from bill')
  assert.equal(removed.draft.data.items.length, 1)
  const cancelled = await send('cancel bill')
  assert.equal(cancelled.draft, null)
  assert.equal(f.memory.records.bills.length, 0)
})

test('dictation rejects cross-user contexts, live sessions, malformed amounts and unsafe fields', async () => {
  const f = fixture(),
    input = {
      sessionId: f.memory.row.id,
      requestId: randomUUID(),
      turnId: randomUUID(),
      text: 'bill banao',
    }
  await assert.rejects(dictationTurn(user, input, f.store), /separate dictation context/)
  f.memory.row.config = { inputMode: 'dictation' }
  f.memory.row.status = 'dictation'
  await assert.rejects(dictationTurn({ ...user, id: 'other' }, input, f.store), /not found/)
  await assert.rejects(dictationTurn({ ...user, shop: 'other-shop' }, input, f.store), /not found/)
  for (const text of [
    'bill banao 1..25 kg sugar',
    'bill banao 1,25 kg sugar',
    'bill banao -1.25 kg sugar',
  ])
    await assert.rejects(dictationTurn(user, { ...input, text }, f.store), /unambiguous decimal/)
  await assert.rejects(dictationTurn(user, { ...input, shop: 'other-shop' }, f.store))
  await assert.rejects(dictationTurn(user, { ...input, text: ' ' }, f.store))
  await assert.rejects(dictationTurn(user, { ...input, text: 'x'.repeat(2001) }, f.store))
  await assert.rejects(
    dictationTurn(
      user,
      input,
      f.store,
      async () => ({ action: 'draft_bill', fields: { shop: 'other-shop' } }) as any,
    ),
  )
  f.memory.row.expiresAt = new Date(0)
  await assert.rejects(dictationTurn(user, input, f.store), /expired/)
  assert.equal(f.memory.records.bills.length, 0)
})

test('localhost live voice accepts Hindi bill additions and the reported Hinglish save without bypassing confirmation', async () => {
  const { conversationTurn } = await import('../src/lib/voice/conversation')
  const f = fixture()
  f.memory.row.config = { engine: 'agora', localToolFallback: true, settings: {} as any }
  f.memory.records.products.push({
    id: 'sugar',
    shop: user.shop,
    name: 'Sugar',
    active: true,
    unit: 'kg',
    salePrice: 50,
  })
  const send = (text: string) =>
    conversationTurn(
      user,
      {
        sessionId: f.memory.row.id,
        turnId: randomUUID(),
        text,
      },
      f.store,
    ) as Promise<any>
  assert.equal(isExplicitConfirmation('yes bill ko save kro'), true)
  for (const phrase of [
    'no bill ko save kro',
    'nahi bill ko save kro',
    'yes bill ko save kro aur discount lagao',
    'नहीं, बिल्कुल सेव करो',
  ])
    assert.equal(isExplicitConfirmation(phrase), false, phrase)
  const unclear = await send('कृपया कोई अनिश्चित कार्य समझें')
  assert.equal(unclear.localFallback, true)
  assert.equal(unclear.draft, null)
  const empty = await send('bill banao')
  await assert.rejects(
    confirmDraft(
      user,
      f.memory.row.id,
      empty.draft.revision,
      'yes bill ko save kro',
      undefined,
      f.store,
    ),
  )
  assert.equal(f.memory.records.bills.length, 0)
  const added = await send('मेरे बिल में दो किलो चीनी पचास रुपये किलो जोड़ दो')
  assert.equal(added.draft.data.items[0].product, 'sugar')
  assert.equal(added.draft.data.items[0].quantity, 2)
  assert.equal(added.draft.data.items[0].unitPrice, 50)
  assert.equal(added.draft.missing.length, 0)
  const request = await send('yes bill ko save kro')
  assert.equal(request.confirmationRequested, true)
  assert.equal(request.saved, false)
  await confirmDraft(
    user,
    f.memory.row.id,
    added.draft.revision,
    'yes bill ko save kro',
    undefined,
    f.store,
  )
  assert.equal(f.memory.records.bills.length, 1)
})

test('queued voice edits finish before save and a rejected turn does not strand later commands', async () => {
  const { createVoiceCommandQueue } = await import('../src/lib/voice/command-queue')
  const queue = createVoiceCommandQueue()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let revision = 0
  const edit = queue(async () => {
    await gate
    revision = 1
  })
  const save = queue(async () => {
    assert.equal(revision, 1)
  })
  assert.equal(revision, 0)
  release()
  await Promise.all([edit, save])
  await assert.rejects(
    queue(async () => {
      throw new Error('Synthetic failed turn')
    }),
  )
  await queue(async () => {
    revision++
  })
  assert.equal(revision, 2)
})

test('dictation supports customer/product/expense/stock actions and test contexts still cannot save', async () => {
  const f = fixture(),
    requestId = randomUUID()
  const send = (text: string, mode: 'shop' | 'test' = 'shop') =>
    dictationTurn(
      user,
      {
        requestId,
        sessionId: f.memory.row.config.inputMode === 'dictation' ? f.memory.row.id : undefined,
        turnId: randomUUID(),
        text,
        mode,
      },
      f.store,
    ) as Promise<any>
  const customer = await send('add customer Sita phone +919000000004')
  assert.equal(customer.draft.resource, 'customers')
  const saved = await confirmDraft(
    user,
    customer.sessionId,
    customer.draft.revision,
    'हाँ',
    undefined,
    f.store,
  )
  assert.equal(saved.resource, 'customers')
  const product = await send('add product Salt sku SALT unit kg price 20 stock 4')
  assert.equal(product.draft.resource, 'products')
  await confirmDraft(user, product.sessionId, product.draft.revision, 'हाँ', undefined, f.store)
  const stock = await send('remove stock 1 kg salt')
  assert.equal(stock.draft.resource, 'inventory-movements')
  await confirmDraft(user, stock.sessionId, stock.draft.revision, 'हाँ', undefined, f.store)
  assert.equal((await send('200 rupees delivery ka kharcha')).draft.resource, 'expenses')
  f.memory.row.mode = 'test'
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, 1, 'हाँ', undefined, f.store),
    /tests cannot modify/,
  )
})

test('creating a missing customer preserves the bill and restores it after confirmation', async () => {
  const f = fixture()
  await f.command({ action: 'draft_bill', customerName: 'New customer' })
  await f.command({
    action: 'draft_customer',
    fields: { name: 'New customer', phone: '+919000000005' },
  })
  assert.equal(f.context.suspendedBill?.resource, 'bills')
  assert.equal(f.context.draft?.resource, 'customers')
  await f.save('save customer')
  const current = await import('../src/lib/voice/repository').then((m) =>
    m.readConversation(f.memory.row),
  )
  assert.equal(current.draft?.resource, 'bills')
  assert.equal(current.draft?.data.customerName, 'New customer')
  assert(current.draft?.data.customer)
})

test('custom items need explicit approval and cannot bypass review', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    items: [{ name: 'Custom service', quantity: 1, unitPrice: 25, unit: 'piece' }],
  })
  assert.equal(f.context.draft, undefined)
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Custom service', quantity: 1, unitPrice: 25, unit: 'piece' }],
  })
  assert.equal(
    (f.context.draft as import('../src/lib/voice/repository').Draft | undefined)?.resource,
    'bills',
  )
  assert.equal(f.memory.records.bills.length, 0)
  await f.save('save bill')
  assert.equal(f.memory.records.bills.length, 1)
})

test('confirmation edits do not inject defaults over reviewed product fields', async () => {
  const { applyDraftEdits } = await import('../src/lib/voice/draft-edits')
  const draft = {
    resource: 'products' as const,
    data: {
      name: 'Sugar',
      sku: 'SUG',
      unit: 'kg',
      salePrice: 50,
      stock: 20,
      lowStockAt: 9,
      active: false,
    },
    revision: 1,
    missing: [],
    summary: '',
  }
  assert.deepEqual(applyDraftEdits(draft, {}), draft.data)
  const edited = applyDraftEdits(draft, { name: 'Brown Sugar' })
  assert.equal(edited.unit, 'kg')
  assert.equal(edited.stock, 20)
})

test('expired dictation reply cache cannot replay a previously applied command', async () => {
  const f = fixture()
  const requestId = randomUUID(),
    turnId = randomUUID()
  const first = (await dictationTurn(
    user,
    { requestId, turnId, text: 'add product Sugar sku SUG unit kg price 50 stock 20' },
    f.store,
  )) as any
  for (let i = 0; i < 6; i++)
    await dictationTurn(
      user,
      { requestId, sessionId: first.sessionId, turnId: randomUUID(), text: 'calculate total' },
      f.store,
      async () => commandSchema.parse({ action: 'get_bill_total' }),
    )
  await assert.rejects(
    dictationTurn(
      user,
      {
        requestId,
        sessionId: first.sessionId,
        turnId,
        text: 'add product Sugar sku SUG unit kg price 50 stock 20',
      },
      f.store,
    ),
    /already processed/,
  )
})

test('expense follow-up preserves the reviewed payment method and category', async () => {
  const f = fixture()
  await f.command({
    action: 'draft_expense',
    query: 'Freight',
    amount: 80,
    fields: { category: 'delivery', paymentMethod: 'upi' },
  })
  await f.command({ action: 'draft_expense', amount: 90 })
  assert.equal(f.context.draft?.data.category, 'delivery')
  assert.equal(f.context.draft?.data.paymentMethod, 'upi')
})

test('test-only command contexts cannot open real invoice delivery', async () => {
  const { executeBusinessCommand } = await import('../src/lib/voice/assistant')
  const f = fixture()
  await assert.rejects(
    executeBusinessCommand(
      user,
      { action: 'send_bill_whatsapp', query: 'DKN-000001' },
      { ...f.context, mode: 'test' },
      f.store,
    ),
    /tests cannot start invoice delivery/,
  )
})

test('local analytics triggers distinguish IST calendar periods and preserve exact phone searches', () => {
  assert.equal(voiceTrigger('yesterday sales')?.period, 'Yesterday')
  assert.equal(voiceTrigger('this week sales')?.period, 'ThisWeek')
  assert.equal(voiceTrigger('this month sales')?.period, 'ThisMonth')
  assert.equal(voiceTrigger('today sales')?.period, 'Day')
})

test('a Hindi rate-only follow-up edits the existing line and still needs confirmation', async () => {
  const { textCommand } = await import('../src/lib/voice/text-command')
  const f = fixture()
  f.memory.records.products.push({
    id: 'sugar',
    shop: user.shop,
    name: 'Sugar',
    sku: 'SUG',
    unit: 'kg',
    salePrice: 50,
    stock: 20,
    active: true,
  })
  await f.command({ action: 'draft_bill', items: [{ name: 'Sugar', quantity: 2, unit: 'kg' }] })
  const command = textCommand('40 रुपये किलो।', f.context)
  assert.equal(command.action, 'update_bill_item')
  const result = await f.command(command)
  assert.equal((f.context.draft?.data.items as Row[])[0].unitPrice, 40)
  assert.equal(calculateBillAmounts(f.context.draft?.data.items as Row[]).total, 80)
  assert.match(result.response, /₹80/)
  assert.equal(f.memory.records.bills.length, 0)
  await f.save('हाँ')
  assert.equal(f.memory.records.bills[0].items[0].unitPrice, 40)
})

test('rate-only follow-ups ask for missing or ambiguous products and reject incompatible units', async () => {
  const { textCommand } = await import('../src/lib/voice/text-command')
  const f = fixture()
  const absent = textCommand('40 रुपये किलो।', f.context)
  assert.equal(absent.action, 'chat')
  assert.match(absent.response!, /किस सामान/)
  f.context.draft = {
    resource: 'bills',
    revision: 1,
    data: {
      items: [
        { name: 'Sugar', quantity: 2, unit: 'kg', unitPrice: 50 },
        { name: 'Flour', quantity: 1, unit: 'kg', unitPrice: 45 },
      ],
    },
    missing: [],
    summary: '',
  }
  const ambiguous = textCommand('40 rupees per kg', f.context)
  assert.equal(ambiguous.action, 'chat')
  assert.match(ambiguous.response!, /किस सामान/)
  const before = structuredClone(f.context.draft)
  await f.command(ambiguous)
  assert.deepEqual(f.context.draft, before)
  f.context.draft.data.items = [(before.data.items as Row[])[0]]
  const mismatch = textCommand('40 रुपये लीटर', f.context)
  assert.equal(mismatch.action, 'chat')
  assert.match(mismatch.response!, /इकाई/)
  for (const raw of ['1..25 रुपये किलो', '-40 रुपये किलो', '1,25 रुपये किलो'])
    assert.equal(textCommand(raw, f.context).action, 'chat')
  const converted = textCommand('0.05 rupees per gram', f.context)
  assert.equal(converted.items[0].unitPrice, 50)
  assert.equal(textCommand('40 rupees per kg.', f.context).items[0]?.unitPrice, 40)
  assert.match(textCommand('1..25 रुपये किलो', f.context).response!, /कीमत स्पष्ट/)
  const spoken = textCommand('चालीस रुपये किलो', f.context)
  assert.equal(spoken.items[0].unitPrice, 40)
})
