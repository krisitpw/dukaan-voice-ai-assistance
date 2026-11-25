// These tests use memory only. They never load .env.local, open MySQL, or call providers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { commandSchema, runCommand } from '../src/lib/voice/commands'
import {
  confirmDraft,
  saveConversation,
  updateConversationDraft,
  readConversation,
  restoreDraftIntoSession,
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
import { calculateBillAmounts } from '../src/lib/bill-calculations'
import { customerPhone } from '../src/lib/customer-phone'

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
  assert.equal(f.context.draft!.data.phone, '+919876543210')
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
      assert.equal(
        f.memory.records[resource][0][key],
        key === 'phone' ? customerPhone(String(value)) : value,
      )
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

test('asking whose bill was saved reads the persisted invoice without starting another draft', async () => {
  const { textCommand } = await import('../src/lib/voice/text-command')
  const f = fixture()
  f.memory.records.bills.push({
    id: 'saved-bill',
    shop: user.shop,
    invoiceNumber: 'DKN-000004',
    customerName: 'Ramesh',
    total: 100,
  })
  f.context.lastSaved = { resource: 'bills', recordId: 'saved-bill', message: 'Saved' }
  for (const text of [
    'किसके नाम से बिल बनाया?',
    'kiske naam se bill banaya',
    'Who was the bill made for?',
  ]) {
    const command = textCommand(text, f.context)
    assert.equal(command.action, 'get_bill_summary')
    const result = await f.command(command)
    assert.match(result.response, /Ramesh/)
    assert.match(result.response, /DKN-000004/)
    assert.equal(f.context.draft, undefined)
    assert.equal(f.context.revision, 0)
    assert.equal(f.memory.records.bills.length, 1)
  }
  f.context.lastSaved.recordId = 'foreign-bill'
  f.memory.records.bills.push({
    id: 'foreign-bill',
    shop: 'another-shop',
    customerName: 'Other tenant',
    total: 999,
  })
  await assert.rejects(f.command({ action: 'get_bill_summary', query: 'last' }), /not found/i)
})

test('phone formats resolve a single customer and keep ambiguous matches out of bills', async () => {
  const f = fixture()
  f.memory.records.customers.push({
    id: 'phone-customer',
    name: 'Ramesh',
    phone: '+919876543210',
    shop: 'shop-one',
  })
  for (const query of [
    '9876543210',
    '919876543210',
    '+91 98765 43210',
    '09876543210',
    '९८७६५४३२१०',
  ]) {
    const result = await f.command({ action: 'search_customer', query })
    assert.equal((result.data as Row[])[0]?.id, 'phone-customer', query)
    await f.command({ action: 'set_bill_customer', query })
    assert.equal(f.context.draft?.data.customer, 'phone-customer')
  }
  f.memory.records.customers.push({
    id: 'ambiguous',
    name: 'Ramesh',
    phone: '+919876543210',
    shop: 'shop-one',
  })
  const before = structuredClone(f.context.draft)
  const ambiguous = await f.command({ action: 'set_bill_customer', query: '9876543210' })
  assert.match(ambiguous.response, /एक से अधिक/)
  assert.deepEqual(f.context.draft, before)
})

test('catalog SKU and barcode prepare bill and Hindi stock drafts with converted rates', async () => {
  const f = fixture()
  f.memory.records.products.push({
    id: 'sugar',
    name: 'Sugar',
    sku: 'SUG-1',
    barcode: '890123',
    unit: 'kg',
    salePrice: 50,
    active: true,
    shop: 'shop-one',
  })
  await f.command({
    action: 'draft_bill',
    items: [{ name: 'SUG-1', quantity: 'आधा किलो', unit: 'kg' }],
  })
  assert.equal((f.context.draft!.data.items as Row[])[0].product, 'sugar')
  await f.command({
    action: 'update_bill_item',
    query: 'Sugar',
    items: [{ name: 'Sugar', unit: 'g', unitPrice: 0.06 }],
  })
  assert.equal((f.context.draft!.data.items as Row[])[0].unitPrice, 60)
  assert.match((await f.command({ action: 'get_bill_total' })).response, /30/)
  await f.command({ action: 'cancel_draft' })
  await f.command({
    action: 'draft_stock',
    direction: 'remove',
    items: [{ name: '890123', quantity: 'डेढ़ किलो', unit: 'kg' }],
  })
  assert.equal(f.context.draft!.data.quantity, -1.5)
  assert.equal(f.context.draft!.data.product, 'sugar')
  assert.equal(f.memory.records['inventory-movements'].length, 0)
})

test('confirmation replay retains a restored bill and a newer state version', async () => {
  const f = fixture()
  await f.command({ action: 'open_create_bill' })
  await f.command({
    action: 'draft_customer',
    fields: { name: 'New customer', phone: '9876543210' },
  })
  const revision = f.context.draft!.revision
  const saved = await f.save()
  const replayed = await confirmDraft(user, f.memory.row.id, revision, 'हाँ', undefined, f.store)
  assert(replayed.replayed)
  assert.deepEqual(replayed.draft, saved.draft)
  assert.equal(replayed.turnVersion, saved.turnVersion)
  assert(replayed.contextRevision > revision)
  assert.equal(replayed.draft?.data.customer, saved.recordId)
  assert.equal(f.memory.records.customers.length, 1)
})

test('local Agora turns reject changed content and evicted replays without applying twice', async () => {
  const { conversationTurn } = await import('../src/lib/voice/conversation')
  const f = fixture()
  f.memory.row.config.engine = 'agora'
  f.memory.row.config.localToolFallback = true
  f.memory.row.transport = 'agora'
  const firstId = randomUUID()
  const understand = async () => commandSchema.parse({ action: 'open_create_bill' })
  const turn = (turnId: string, text = 'bill banao') =>
    conversationTurn(user, { sessionId: f.memory.row.id, turnId, text }, f.store, understand)
  const first = await turn(firstId)
  const repeated = await turn(firstId)
  assert.equal((repeated as any).replayed, true)
  assert.deepEqual((first as any).draft, (repeated as any).draft)
  await assert.rejects(turn(firstId, 'different'), (e: any) => e.code === 'TURN_REQUEST_CHANGED')
  for (let i = 0; i < 7; i++) await turn(randomUUID())
  const before = structuredClone(f.memory.row.context)
  await assert.rejects(turn(firstId), (e: any) => e.code === 'TURN_REPLAY_EXPIRED')
  assert.deepEqual(f.memory.row.context, before)
})

test('confirmation form edits cannot save a bill against an unresolved named customer', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    customerName: 'Missing customer',
    items: [{ name: 'Custom service', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  await saveConversation(f.store, f.memory.row, f.context)
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, f.context.draft!.revision, 'हाँ', {}, f.store),
    (error: any) => error.code === 'CUSTOMER_NOT_FOUND',
  )
  assert.equal(f.memory.records.bills.length, 0)
  assert.equal(f.memory.actions.length, 0)
})

test('oversized multi-turn bill additions preserve the current bounded draft', async () => {
  const f = fixture()
  f.context.draft = {
    resource: 'bills',
    revision: 1,
    summary: 'Reviewed lines',
    missing: [],
    data: {
      items: Array.from({ length: 300 }, () => ({
        name: 'Bag',
        quantity: 1,
        unit: 'piece',
        unitPrice: 1,
      })),
    },
  }
  f.context.revision = 1
  const before = structuredClone(f.context.draft)
  const result = await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Extra bag', quantity: 1, unit: 'piece', unitPrice: 1 }],
  })
  assert.match(result.response, /300/)
  assert.deepEqual(f.context.draft, before)
  assert.equal(f.context.revision, 1)
})

test('every managed command has a structured handler and prepares changes without business writes', async () => {
  const items = [{ name: 'Sugar', quantity: 1, unit: 'kg', unitPrice: 50 }]
  const inputs: Record<string, Record<string, unknown>> = {
    chat: { response: 'जी' },
    open_create_bill: {},
    open_billing_module: {},
    open_bill_history: {},
    draft_bill: { items },
    add_bill_items: { items },
    add_custom_item: {
      customApproved: true,
      items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 1 }],
    },
    remove_bill_item: { query: 'Sugar' },
    update_bill_item: { query: 'Sugar', items },
    set_bill_customer: { query: 'Ramesh' },
    apply_bill_discount: { amount: 5 },
    remove_bill_discount: {},
    get_bill_total: {},
    get_bill_summary: {},
    clear_bill: {},
    draft_expense: { query: 'Delivery', amount: 10 },
    draft_payment: { customerName: 'Ramesh', amount: 10 },
    draft_stock: { items },
    search_customer: { query: 'Ramesh' },
    search_product: { query: 'Sugar' },
    stock: { query: 'Sugar' },
    dues: { query: 'Ramesh' },
    report: {},
    low_stock: {},
    navigate: { screen: 'stock' },
    insights: {},
    draft_customer: { fields: { name: 'New', phone: '9876543210' } },
    draft_product: { fields: { name: 'Rice', sku: 'RICE', salePrice: 60 } },
    edit_record: { resource: 'products', query: 'Sugar', fields: { salePrice: 55 } },
    update_draft: { fields: { notes: 'Reviewed note' } },
    request_save: {},
    cancel_draft: {},
    cancel_bill: { query: 'DKN-MATRIX' },
    send_bill_whatsapp: { query: 'DKN-MATRIX' },
  }
  assert.deepEqual(Object.keys(inputs).sort(), [...commandSchema.shape.action.options].sort())
  for (const [action, values] of Object.entries(inputs)) {
    const f = fixture()
    f.memory.records.products.push({
      id: 'sugar',
      name: 'Sugar',
      sku: 'SUG',
      barcode: '890',
      unit: 'kg',
      salePrice: 50,
      stock: 10,
      active: true,
      shop: 'shop-one',
      updatedAt: '2026-11-01T00:00:00.000Z',
    })
    f.memory.records.customers.push({
      id: 'ramesh',
      name: 'Ramesh',
      phone: '+919876543210',
      shop: 'shop-one',
    })
    f.memory.records.bills.push({
      id: 'bill',
      invoiceNumber: 'DKN-MATRIX',
      paymentStatus: 'due',
      items,
      total: 50,
      shop: 'shop-one',
      updatedAt: '2026-11-01T00:00:00.000Z',
    })
    f.store.customerOutstanding = async () => [
      { id: 'ramesh', name: 'Ramesh', phone: '+919876543210', balance: 50 },
    ]
    f.store.businessInsights = async () =>
      ({
        sales: 50,
        billCount: 1,
        collections: 0,
        expenses: 0,
        dues: 50,
        averageBill: 50,
        salesLessExpenses: 50,
        lowStock: [],
        lowStockCount: 0,
        topProducts: [],
        productSales: [],
        customerBalances: [],
      }) as any
    if (
      [
        'remove_bill_item',
        'update_bill_item',
        'set_bill_customer',
        'apply_bill_discount',
        'remove_bill_discount',
        'get_bill_total',
        'get_bill_summary',
        'clear_bill',
        'update_draft',
        'request_save',
        'cancel_draft',
      ].includes(action)
    )
      await f.command({ action: 'draft_bill', items })
    const before = structuredClone(f.memory.records)
    const result = await f.command({ action, ...values })
    assert.equal(typeof result.response, 'string', action)
    assert(result.response.length > 0, action)
    assert.deepEqual(
      f.memory.records,
      before,
      `${action} must never directly write business records`,
    )
    assert.equal(f.memory.actions.length, 0, action)
  }
})

test('a callback executing against a displayed draft blocks confirmation until its result can be reviewed', async () => {
  const f = fixture()
  await f.command({
    action: 'draft_customer',
    fields: { name: 'Reviewed customer', phone: '9876543210' },
  })
  f.memory.row.config.toolActivity = { toolCallId: 'in-flight', startedAt: Date.now() }
  const revision = f.context.draft!.revision
  await assert.rejects(f.save(), (error: any) => error.code === 'TOOL_EXECUTING')
  assert.equal(f.memory.records.customers.length, 0)
  assert.equal(f.memory.actions.length, 0)
  delete f.memory.row.config.toolActivity
  const saved = await confirmDraft(user, f.memory.row.id, revision, 'हाँ', undefined, f.store)
  assert(saved.saved)
  assert.equal(f.memory.records.customers.length, 1)
})

test('customer autosave preserves incomplete edits without creating a business record, then explicit confirmation saves once', async () => {
  const f = fixture()
  await f.command({ action: 'draft_customer', fields: { name: 'Original', phone: '9876543210' } })
  await saveConversation(f.store, f.memory.row, f.context)
  const revision = f.context.draft!.revision
  const incomplete = await updateConversationDraft(
    user,
    f.memory.row.id,
    revision,
    { name: '', address: 'Typed address' },
    f.store,
  )
  assert(incomplete.draft!.missing.length)
  assert.equal(readConversation(f.memory.row).draft!.data.address, 'Typed address')
  assert.equal(f.memory.records.customers.length, 0)
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, incomplete.draft!.revision, 'हाँ', undefined, f.store),
    (e: any) => e.code === 'DRAFT_INCOMPLETE',
  )
  await assert.rejects(
    updateConversationDraft(user, f.memory.row.id, revision, { name: 'Stale' }, f.store),
    (e: any) => e.code === 'DRAFT_CHANGED',
  )
  await assert.rejects(
    updateConversationDraft(
      { ...user, id: 'other' },
      f.memory.row.id,
      incomplete.draft!.revision,
      { name: 'Other owner' },
      f.store,
    ),
    (e: any) => e.code === 'SESSION_NOT_FOUND',
  )
  await assert.rejects(
    updateConversationDraft(
      user,
      f.memory.row.id,
      incomplete.draft!.revision,
      { shop: 'other' },
      f.store,
    ),
    (e: any) => e.code === 'DRAFT_FIELD_FORBIDDEN',
  )
  const complete = await updateConversationDraft(
    user,
    f.memory.row.id,
    incomplete.draft!.revision,
    { name: 'Corrected' },
    f.store,
  )
  assert.equal(complete.draft!.missing.length, 0)
  const saved = await confirmDraft(
    user,
    f.memory.row.id,
    complete.draft!.revision,
    'हाँ',
    undefined,
    f.store,
  )
  const replay = await confirmDraft(
    user,
    f.memory.row.id,
    complete.draft!.revision,
    'हाँ',
    undefined,
    f.store,
  )
  assert.equal(saved.recordId, replay.recordId)
  assert.equal(f.memory.records.customers.length, 1)
  assert.equal(f.memory.records.customers[0].address, 'Typed address')
})

test('bill autosave allows unfinished quantities but final validation and line allowlists remain enforced', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  await saveConversation(f.store, f.memory.row, f.context)
  const first = await updateConversationDraft(
    user,
    f.memory.row.id,
    f.context.draft!.revision,
    { items: [{ name: 'Bag', product: null, quantity: null, unit: 'piece', unitPrice: 12 }] },
    f.store,
  )
  assert(first.draft!.missing.length)
  assert.equal(f.memory.records.bills.length, 0)
  await assert.rejects(
    updateConversationDraft(
      user,
      f.memory.row.id,
      first.draft!.revision,
      { items: [{ name: 'Bag', shop: 'other' }] },
      f.store,
    ),
    (e: any) => e.code === 'DRAFT_FIELD_FORBIDDEN',
  )
  const latest = await updateConversationDraft(
    user,
    f.memory.row.id,
    first.draft!.revision,
    { items: [{ name: 'Bag', product: null, quantity: 2, unit: 'piece', unitPrice: 12 }] },
    f.store,
  )
  assert.equal(calculateBillAmounts(latest.draft!.data.items as any[], 0).total, 24)
  const saved = await confirmDraft(
    user,
    f.memory.row.id,
    latest.draft!.revision,
    'हाँ',
    undefined,
    f.store,
  )
  assert(saved.saved)
  assert.equal(f.memory.records.bills.length, 1)
})

test('an expired voice transport does not prevent authenticated editing and explicit saving of its preserved draft', async () => {
  const f = fixture()
  await f.command({ action: 'draft_customer', fields: { name: 'Preserved', phone: '9876543210' } })
  await saveConversation(f.store, f.memory.row, f.context)
  f.memory.row.expiresAt = new Date(Date.now() - 10000)
  f.memory.row.status = 'stopped'
  const updated = await updateConversationDraft(
    user,
    f.memory.row.id,
    f.context.draft!.revision,
    { address: 'Preserved after expiry' },
    f.store,
  )
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, updated.draft!.revision, 'नहीं', undefined, f.store),
    (e: any) => e.code === 'CONFIRMATION_REQUIRED',
  )
  const saved = await confirmDraft(
    user,
    f.memory.row.id,
    updated.draft!.revision,
    'हाँ',
    undefined,
    f.store,
  )
  assert(saved.saved)
  assert.equal(f.memory.records.customers[0].address, 'Preserved after expiry')
  assert.equal(
    f.memory.row.status,
    'stopped',
    'Saving a draft must not restart or bill a voice provider',
  )
})

test('restoration moves an owned expired customer draft and its suspended bill only once', async () => {
  const f = fixture()
  await f.command({ action: 'open_create_bill' })
  await f.command({
    action: 'draft_customer',
    fields: { name: 'Pending customer', phone: '9876543210' },
  })
  await saveConversation(f.store, f.memory.row, f.context)
  const source = f.memory.row
  source.status = 'stopped'
  source.expiresAt = new Date(Date.now() - 10000)
  const target = {
    ...source,
    id: randomUUID(),
    context: null,
    status: 'active',
    expiresAt: new Date(Date.now() + 60000),
  }
  const rows = new Map([
    [source.id, source],
    [target.id, target],
  ])
  const store = {
    getTransactionConnection: () => ({
      query: async (_sql: string, args: unknown[]) => {
        const row = rows.get(String(args[0]))
        return [row && args[1] === row.shop && args[2] === row.userId ? [row] : []]
      },
      execute: async (_sql: string, args: unknown[]) => {
        const row = rows.get(String(args[2]))!
        row.context = JSON.parse(String(args[0]))
        return [{}]
      },
    }),
  } as unknown as MySQLStore
  const restored = await restoreDraftIntoSession(user, source.id, target, store)
  assert.equal(restored.draft?.resource, 'customers')
  assert.equal(restored.suspendedBill?.resource, 'bills')
  assert.equal(readConversation(source).draft, undefined)
  assert.equal(readConversation(target).draft?.data.name, 'Pending customer')
  await assert.rejects(
    restoreDraftIntoSession(user, source.id, target, store),
    (e: any) => e.code === 'DRAFT_ALREADY_RESTORED',
  )
  await assert.rejects(
    restoreDraftIntoSession({ ...user, id: 'other' }, target.id, source, store),
    (e: any) => e.code === 'SESSION_NOT_FOUND',
  )
})

test('new bill customer details autosave incomplete and finalize atomically once', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  await saveConversation(f.store, f.memory.row, f.context)
  const incomplete = await updateConversationDraft(
    user,
    f.memory.row.id,
    f.context.draft!.revision,
    {
      customer: null,
      customerName: 'New buyer',
      customerDetails: { name: 'New buyer', phone: '' },
    },
    f.store,
  )
  assert(incomplete.draft!.missing.length)
  assert.equal(f.memory.records.customers.length, 0)
  assert.equal(f.memory.records.bills.length, 0)
  const completed = await updateConversationDraft(
    user,
    f.memory.row.id,
    incomplete.draft!.revision,
    {
      customerDetails: {
        name: 'New buyer',
        phone: '9876543210',
        address: 'Jaipur',
        notes: 'Delivery',
        openingBalance: 0,
      },
    },
    f.store,
  )
  assert.deepEqual(completed.draft!.missing, [])
  const revision = completed.draft!.revision
  const result = await confirmDraft(user, f.memory.row.id, revision, 'save', undefined, f.store)
  assert.equal(f.memory.records.customers.length, 1)
  assert.equal(f.memory.records.customers[0].phone, '+919876543210')
  assert.equal(f.memory.records.bills[0].customer, f.memory.records.customers[0].id)
  assert.equal(f.memory.records.bills[0].customerDetails, undefined)
  assert.equal(
    (await confirmDraft(user, f.memory.row.id, revision, 'yes', undefined, f.store)).recordId,
    result.recordId,
  )
  assert.equal(f.memory.records.customers.length, 1)
  assert.equal(f.memory.records.bills.length, 1)
})
test('bill customer creation rolls back with bill failure and rejects customer field injection', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  await saveConversation(f.store, f.memory.row, f.context)
  const revision = f.context.draft!.revision
  await assert.rejects(
    updateConversationDraft(
      user,
      f.memory.row.id,
      revision,
      { customerDetails: { name: 'New', phone: '9876543210', shop: 'other' } },
      f.store,
    ),
    (e: any) => e.code === 'DRAFT_FIELD_FORBIDDEN',
  )
  const ready = await updateConversationDraft(
    user,
    f.memory.row.id,
    revision,
    { customerDetails: { name: 'New', phone: '9876543210' } },
    f.store,
  )
  f.memory.failBillCreate = true
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, ready.draft!.revision, 'save', undefined, f.store),
    /Synthetic create failure/,
  )
  assert.equal(f.memory.records.customers.length, 0)
  assert.equal(f.memory.records.bills.length, 0)
  assert.equal(f.memory.actions.length, 0)
})
test('new bill customer with existing mobile reuses matching identity and rejects different identity', async () => {
  const f = fixture()
  f.memory.records.customers.push({
    id: 'existing',
    shop: 'shop-one',
    name: 'Buyer',
    phone: '+919876543210',
    address: 'Original',
  })
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  await saveConversation(f.store, f.memory.row, f.context)
  const ready = await updateConversationDraft(
    user,
    f.memory.row.id,
    f.context.draft!.revision,
    { customerDetails: { name: 'Other buyer', phone: '9876543210' } },
    f.store,
  )
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, ready.draft!.revision, 'save', undefined, f.store),
    (e: any) => e.code === 'CUSTOMER_PHONE_EXISTS',
  )
  const corrected = await updateConversationDraft(
    user,
    f.memory.row.id,
    ready.draft!.revision,
    { customerDetails: { name: 'Buyer', phone: '9876543210', address: 'Do not overwrite' } },
    f.store,
  )
  await confirmDraft(user, f.memory.row.id, corrected.draft!.revision, 'save', undefined, f.store)
  assert.equal(f.memory.records.customers.length, 1)
  assert.equal(f.memory.records.customers[0].address, 'Original')
  assert.equal(f.memory.records.bills[0].customer, 'existing')
})

test('editing an unpaid existing bill can add a new customer without changing replacement safeguards', async () => {
  const f = fixture()
  f.memory.records.bills.push({
    id: 'original',
    shop: 'shop-one',
    invoiceNumber: 'DKN-EDIT-CUSTOMER',
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
    discount: 0,
    paymentMethod: 'cash',
    paymentStatus: 'due',
    updatedAt: '2026-11-01T00:00:00.000Z',
  })
  await f.command({ action: 'edit_record', resource: 'bills', query: 'DKN-EDIT-CUSTOMER' })
  assert.equal(f.context.draft!.operation, 'replace_bill')
  await saveConversation(f.store, f.memory.row, f.context)
  const ready = await updateConversationDraft(
    user,
    f.memory.row.id,
    f.context.draft!.revision,
    {
      customer: null,
      customerName: 'New buyer',
      customerDetails: { name: 'New buyer', phone: '9876543210' },
    },
    f.store,
  )
  f.memory.failBillCreate = true
  await assert.rejects(
    confirmDraft(user, f.memory.row.id, ready.draft!.revision, 'save', undefined, f.store),
    /Synthetic create failure/,
  )
  assert.equal(f.memory.records.bills[0].paymentStatus, 'due')
  assert.equal(f.memory.records.customers.length, 0)
  f.memory.failBillCreate = false
  await confirmDraft(user, f.memory.row.id, ready.draft!.revision, 'save', undefined, f.store)
  assert.equal(f.memory.records.bills[0].paymentStatus, 'cancelled')
  assert.equal(f.memory.records.bills[1].customer, f.memory.records.customers[0].id)
  assert.equal(calculateBillAmounts(f.memory.records.bills[1].items, 0).total, 10)
})
test('switching a typed new bill customer to walk-in clears pending identity details', async () => {
  const f = fixture()
  await f.command({
    action: 'add_custom_item',
    customApproved: true,
    items: [{ name: 'Bag', quantity: 1, unit: 'piece', unitPrice: 10 }],
  })
  f.context.draft!.data.customerDetails = { name: 'Unfinished', phone: '' }
  await f.command({ action: 'set_bill_customer', query: 'walk-in' })
  assert.equal(f.context.draft!.data.customerDetails, null)
  await f.save()
  assert.equal(f.memory.records.customers.length, 0)
  assert.equal(f.memory.records.bills[0].customer, null)
})
