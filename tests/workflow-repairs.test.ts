import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHmac } from 'node:crypto'
import { getStore } from '../src/lib/mysql/store'
import { getPool } from '../src/lib/mysql/database'
import { getAuth } from '../src/lib/mysql/auth'
import { saveBillRequest } from '../src/lib/bill-request'
import { commandSchema, runCommand } from '../src/lib/voice/commands'
import { executeAgoraTool } from '../src/lib/voice/agora-tool'
import { textCommand } from '../src/lib/voice/text-command'
import {
  withConversation,
  saveConversation,
  saveOrdinaryBill,
  confirmDraft,
  readConversation,
  loadSession,
  type VoiceUser,
} from '../src/lib/voice/repository'
import { executeVoiceCommand } from '../src/lib/voice/assistant'
import {
  prepareInvoiceDelivery,
  confirmInvoiceDelivery,
  invoiceDeliveryStatus,
} from '../src/lib/invoice-delivery'
import { saveProviderCredentials } from '../src/lib/provider-credentials'
import { ApiError } from '../src/lib/api-error'
const originalFetch = globalThis.fetch
const base = process.env.DUKAAN_TEST_BASE_URL!
const store = await getStore(),
  db = getPool()

async function fixture() {
  const password = randomUUID() + 'Safe12!',
    email = `workflow-${randomUUID()}@example.invalid`
  const account = await getAuth('shop').api.signUpEmail({
    body: { email, name: 'Workflow owner', password },
  })
  const profile = await store.createProfile('users', account.user.id, {
    name: 'Workflow owner',
    email,
    active: true,
  })
  const shop = await store.create({
    collection: 'shops',
    overrideAccess: true,
    data: { name: 'Disposable workflow shop', owner: profile.id, phone: '+919000000001' },
  })
  await store.update({
    collection: 'users',
    id: profile.id,
    data: { shop: shop.id },
    overrideAccess: true,
  })
  const user = { ...profile, shop: shop.id, collection: 'users' } as VoiceUser
  const plan = await store.create({
    collection: 'plans',
    overrideAccess: true,
    data: {
      name: 'Workflow plan',
      code: `wf-${randomUUID()}`,
      price: 0,
      currency: 'INR',
      billingCycle: 'trial',
      durationDays: 30,
      voiceMinutes: 1000,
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
  const subscription = await store.create({
    collection: 'subscriptions',
    overrideAccess: true,
    data: {
      shop: shop.id,
      plan: plan.id,
      status: 'trial',
      startsAt: new Date(Date.now() - 1000).toISOString(),
      endsAt: new Date(Date.now() + 86400000).toISOString(),
      paymentStatus: 'waived',
    },
  })
  const product = await store.create({
    collection: 'products',
    user,
    overrideAccess: false,
    data: { name: 'Sugar', sku: 'SUGAR', unit: 'kg', salePrice: 50, stock: 100 },
  })
  const customer = await store.create({
    collection: 'customers',
    user,
    overrideAccess: false,
    data: {
      name: 'Ramesh',
      phone: '+919000000003',
      address: 'Preserve address',
      whatsappOptIn: true,
    },
  })
  const item = { name: 'Sugar', product: product.id, unit: 'kg', quantity: 2, unitPrice: 50 }
  const bill = () =>
    store.create({
      collection: 'bills',
      user,
      overrideAccess: false,
      data: { customer: customer.id, paymentMethod: 'credit', paymentStatus: 'due', items: [item] },
    })
  const login = await getAuth('shop').api.signInEmail({
    body: { email, password },
    asResponse: true,
  })
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return { user, shop, plan, subscription, product, customer, item, bill, cookie }
}
async function session(
  f: Awaited<ReturnType<typeof fixture>>,
  engine: 'agora' | 'sarvam',
  enabled = true,
  mode = 'shop',
) {
  const id = randomUUID()
  await db.execute(
    "INSERT INTO dukaan_voice_sessions (id,shop,userId,requestId,transport,mode,status,config,channel,clientUid,agentUid,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?,'active',?,?,?, ?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 30 MINUTE),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
    [
      id,
      f.shop.id,
      f.user.id,
      randomUUID(),
      engine === 'agora' ? 'agora' : 'browser',
      mode,
      JSON.stringify({
        engine,
        autoSaveOrdinaryBills: enabled,
        settings: {},
        language: 'hinglish',
      }),
      'test_' + id,
      'u_test',
      'a_test',
    ],
  )
  return id
}
const stock = async (f: Awaited<ReturnType<typeof fixture>>) =>
  (
    await store.findByID({
      collection: 'products',
      id: f.product.id,
      user: f.user,
      overrideAccess: false,
      depth: 0,
    })
  ).stock
test('critical workflow repairs use durable transactions and real isolated HTTP', async (t) => {
  try {
    await t.test(
      'concurrent and repeated cancellation restores stock and ledger exactly once',
      async () => {
        const f = await fixture(),
          bill = await f.bill(),
          before = await stock(f)
        const results = await Promise.all(
          [0, 1].map(() =>
            store.update({
              collection: 'bills',
              id: bill.id,
              user: f.user,
              overrideAccess: false,
              data: { paymentStatus: 'cancelled' },
            }),
          ),
        )
        assert(results.every((r) => r.paymentStatus === 'cancelled'))
        assert.equal(await stock(f), before + 2)
        assert.equal(
          (
            await store.find({
              collection: 'inventory-movements',
              user: f.user,
              overrideAccess: false,
              where: { bill: { equals: bill.id }, type: { equals: 'return' } },
            })
          ).totalDocs,
          1,
        )
        assert.equal((await store.customerOutstanding(f.user, f.customer.id))[0].balance, 0)
        await store.update({
          collection: 'bills',
          id: bill.id,
          overrideAccess: true,
          data: { paymentStatus: 'cancelled' },
        })
        assert.equal(await stock(f), before + 2)
      },
    )
    await t.test(
      'cancellation reverses recorded net sales, never imported lines or already returned stock',
      async () => {
        const f = await fixture(),
          bill = await f.bill()
        await store.create({
          collection: 'inventory-movements',
          overrideAccess: true,
          data: {
            shop: f.shop.id,
            product: f.product.id,
            bill: bill.id,
            type: 'return',
            quantity: 1,
            reason: 'Previously returned',
          },
        })
        const before = await stock(f)
        await store.update({
          collection: 'bills',
          id: bill.id,
          user: f.user,
          overrideAccess: false,
          data: { paymentStatus: 'cancelled' },
        })
        assert.equal(await stock(f), before + 1)
        const imported = await store.create({
          collection: 'bills',
          user: f.user,
          overrideAccess: false,
          data: {
            customer: f.customer.id,
            paymentMethod: 'credit',
            paymentStatus: 'cancelled',
            items: [f.item],
          },
        })
        // Fixture represents a historical imported due invoice without any recorded sale.
        await db.execute(
          "UPDATE dukaan_bills SET paymentStatus='due',balanceDue=total WHERE id=?",
          [imported.id],
        )
        const importedBefore = await stock(f)
        await store.update({
          collection: 'bills',
          id: imported.id,
          user: f.user,
          overrideAccess: false,
          data: { paymentStatus: 'cancelled' },
        })
        assert.equal(await stock(f), importedBefore)
      },
    )
    await t.test(
      'expired plans can cancel eligible history but cannot create new sales; payments remain protected',
      async () => {
        const f = await fixture(),
          bill = await f.bill()
        const paid = await store.create({
          collection: 'bills',
          user: f.user,
          overrideAccess: false,
          data: {
            customer: f.customer.id,
            paymentMethod: 'cash',
            paymentStatus: 'paid',
            items: [f.item],
          },
        })
        await store.update({
          collection: 'subscriptions',
          id: f.subscription.id,
          overrideAccess: true,
          data: {
            endsAt: new Date(Date.now() - 100).toISOString(),
            startsAt: new Date(Date.now() - 86400000).toISOString(),
          },
        })
        await store.update({
          collection: 'bills',
          id: bill.id,
          user: f.user,
          overrideAccess: false,
          data: { paymentStatus: 'cancelled' },
        })
        await assert.rejects(
          f.bill(),
          (e: unknown) => e instanceof ApiError && e.code === 'SUBSCRIPTION_REQUIRED',
        )
        const before = await stock(f)
        await assert.rejects(
          store.update({
            collection: 'bills',
            id: paid.id,
            user: f.user,
            overrideAccess: false,
            data: { paymentStatus: 'cancelled' },
          }),
          (e: unknown) => e instanceof ApiError && e.code === 'PAYMENT_WORKFLOW',
        )
        assert.equal(await stock(f), before)
      },
    )
    await t.test(
      'authenticated manual retries create one linked customer and invoice, including concurrent lost-response retry',
      async () => {
        const f = await fixture(),
          requestId = randomUUID(),
          data = {
            customerDetails: {
              name: 'New draft customer',
              phone: '9000000004',
              address: 'Draft address',
            },
            items: [f.item],
            discount: 0,
            paymentMethod: 'credit',
            paymentStatus: 'due',
            requestId,
          }
        async function save(body: unknown) {
          const response = await originalFetch(base + '/app-api/data/bills', {
            method: 'POST',
            headers: { Cookie: f.cookie, Origin: base, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
          return { response, data: await response.json() }
        }
        const [a, b] = await Promise.all([save(data), save(data)])
        assert.equal(a.response.status, 201)
        assert.equal(b.response.status, 201)
        assert.equal(a.data.doc.id, b.data.doc.id)
        assert(a.data.replayed || b.data.replayed)
        assert.equal(a.data.customer.id, a.data.doc.customer)
        assert.equal(
          (await store.count({ collection: 'customers', user: f.user, overrideAccess: false }))
            .totalDocs,
          2,
        )
        assert.equal((await save({ ...data, discount: 1 })).response.status, 409)
        const failedId = randomUUID(),
          failed = {
            ...data,
            requestId: failedId,
            customerDetails: { name: 'Rollback customer', phone: '9000000005' },
            items: [{ ...f.item, quantity: 10000 }],
          }
        assert.equal((await save(failed)).response.status, 409)
        assert.equal(
          (
            await store.find({
              collection: 'customers',
              user: f.user,
              overrideAccess: false,
              where: { name: { equals: 'Rollback customer' } },
            })
          ).totalDocs,
          0,
        )
        assert.equal((await save({ ...failed, items: [f.item] })).response.status, 201)
        const reused = await save({
          ...data,
          requestId: randomUUID(),
          customerDetails: { name: 'Ramesh', phone: '9000000003', address: '' },
        })
        assert.equal(reused.data.doc.customer, f.customer.id)
        assert.equal(reused.data.customer.address, 'Preserve address')
        const other = await fixture()
        await assert.rejects(
          saveBillRequest(
            other.user,
            { items: [f.item], paymentMethod: 'credit', paymentStatus: 'due' },
            requestId,
          ),
        )
      },
    )
    await t.test(
      'new customer details survive voice item additions and remain transactional until explicit save',
      async () => {
        const f = await fixture(),
          id = await session(f, 'sarvam')
        await withConversation(f.user, id, async (tx, row, context) => {
          context.draft = {
            resource: 'bills',
            revision: ++context.revision,
            missing: [],
            summary: '',
            data: {
              customerName: 'New voice owner',
              customerDetails: {
                name: 'New voice owner',
                phone: '9000000006',
                address: 'Retain typed address',
              },
              items: [],
              discount: 0,
              paymentMethod: 'credit',
              paymentStatus: 'due',
            },
          }
          await runCommand(
            f.user,
            commandSchema.parse({
              action: 'add_bill_items',
              customerName: 'New voice owner',
              items: [{ name: 'Sugar', quantity: 1, unit: 'kg', unitPrice: 50 }],
            }),
            context,
            tx,
          )
          assert.equal(
            (context.draft!.data.customerDetails as { phone: string }).phone,
            '9000000006',
          )
          assert.equal(
            (context.draft!.data.customerDetails as { address: string }).address,
            'Retain typed address',
          )
          await saveConversation(tx, row, context)
        })
        const context = await withConversation(f.user, id, async (_tx, _row, context) => context)
        const saved = await confirmDraft(f.user, id, context.draft!.revision, 'हाँ')
        const bill = await store.findByID({
          collection: 'bills',
          id: saved.recordId,
          user: f.user,
          overrideAccess: false,
          depth: 1,
        })
        assert.equal(
          typeof bill.customer === 'object' ? bill.customer?.name : '',
          'New voice owner',
        )
      },
    )
    await t.test(
      'Hindi/Hinglish/English ordinary bills save once through both engine boundaries',
      async () => {
        const f = await fixture()
        await store.create({
          collection: 'customers',
          user: f.user,
          overrideAccess: false,
          data: { name: 'रमेश', phone: '+919000000007' },
        })
        for (const [engine, text] of [
          ['agora', 'Ramesh ke liye 2 kilo chini add karo, 50 rupaye kilo.'],
          ['sarvam', 'रमेश के लिए 2 किलो चीनी जोड़ो, 50 रुपये किलो'],
          ['sarvam', 'Add 2 kg sugar at 50 rupees per kg for Ramesh'],
        ] as const) {
          const id = await session(f, engine),
            command = textCommand(text)
          let saved: any
          if (engine === 'agora') {
            const body = { arguments: command, draftRevision: 0, toolCallId: randomUUID() }
            const [a, b] = await Promise.all([
              executeAgoraTool(f.user, id, body),
              executeAgoraTool(f.user, id, body),
            ])
            assert.equal(a.saved, true)
            assert.equal(b.saved, true)
            assert.equal(a.lastConfirmed!.recordId, b.lastConfirmed!.recordId)
            saved = a
          } else
            saved = await withConversation(f.user, id, async (tx, row, context) => {
              await executeVoiceCommand(engine, f.user, command, context, tx)
              return saveOrdinaryBill(f.user, tx, row, context, command)
            })
          assert.equal(saved.saved, true)
          assert.equal(saved.total, 100)
          assert.equal(
            (await withConversation(f.user, id, async (_tx, _row, context) => context)).draft,
            undefined,
          )
          assert.equal((await confirmDraft(f.user, id, 1, 'हाँ')).recordId, saved.recordId)
        }
        assert.equal(
          (await store.count({ collection: 'bills', user: f.user, overrideAccess: false }))
            .totalDocs,
          3,
        )
      },
    )
    await t.test(
      'automatic-save validation failures preserve drafts and unsafe/test/legacy operations stay review-only',
      async () => {
        const f = await fixture(),
          id = await session(f, 'agora')
        const command = textCommand('Ramesh ke liye 1000 kilo chini add karo, 50 rupaye kilo')
        const result = await executeAgoraTool(f.user, id, {
          arguments: command,
          draftRevision: 0,
          toolCallId: randomUUID(),
        })
        assert.equal(result.saved, false)
        assert(result.draft)
        assert.equal(
          (await store.count({ collection: 'bills', user: f.user, overrideAccess: false }))
            .totalDocs,
          0,
        )
        for (const [enabled, mode] of [
          [false, 'shop'],
          [true, 'test'],
        ] as const) {
          const guarded = await session(f, 'sarvam', enabled, mode)
          const value = await withConversation(f.user, guarded, async (tx, row, context) => {
            const c = textCommand('Add 2 kg sugar at 50 rupees per kg for Ramesh')
            await executeVoiceCommand('sarvam', f.user, c, context, tx)
            return saveOrdinaryBill(f.user, tx, row, context, c)
          })
          assert.equal(value, null)
        }
      },
    )
    await t.test(
      'WhatsApp distinguishes pre-send failures, uncertain submissions and verified delivery without real messages',
      async () => {
        const f = await fixture(),
          adminId = randomUUID()
        await store.createProfile('superadmins', adminId, {
          name: 'Synthetic provider admin',
          email: `wa-${adminId}@example.invalid`,
          active: true,
        })
        await store.transaction(async (tx) => {
          await saveProviderCredentials(
            'whatsapp',
            {
              WHATSAPP_ACCESS_TOKEN: 'synthetic-token',
              WHATSAPP_PHONE_NUMBER_ID: '999999',
              WHATSAPP_BUSINESS_ACCOUNT_ID: '111111',
              WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify',
              WHATSAPP_APP_SECRET: 'a'.repeat(32),
            },
            adminId,
            tx.getTransactionConnection(),
          )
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
        let scenario: 'upload-fail' | 'send-timeout' | 'success' = 'upload-fail',
          messages = 0
        const mocked = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL) => {
          if (String(url).endsWith('/media'))
            return scenario === 'upload-fail'
              ? Response.json(
                  { error: { code: 100, message: 'private-upstream-sentinel' } },
                  { status: 400 },
                )
              : Response.json({ id: 'synthetic-media' })
          if (String(url).endsWith('/messages')) {
            messages++
            if (scenario === 'send-timeout')
              throw new DOMException('Synthetic timeout', 'TimeoutError')
            return Response.json({ messages: [{ id: 'synthetic-wamid-' + messages }] })
          }
          throw new Error('Unexpected provider request')
        })
        try {
          const bill = await f.bill(),
            review = await prepareInvoiceDelivery(f.user, {
              billId: bill.id,
              requestId: randomUUID(),
            })
          await assert.rejects(
            confirmInvoiceDelivery(f.user, {
              deliveryId: review.deliveryId,
              confirmation: 'send invoice',
            }),
            (e: unknown) =>
              e instanceof ApiError &&
              e.code === 'DELIVERY_FAILED' &&
              !e.message.includes('private-upstream-sentinel'),
          )
          assert.equal((await invoiceDeliveryStatus(f.user, review.deliveryId)).status, 'failed')
          assert.equal(messages, 0)
          const retry = await prepareInvoiceDelivery(f.user, {
            billId: bill.id,
            requestId: randomUUID(),
          })
          scenario = 'success'
          const accepted = await confirmInvoiceDelivery(f.user, {
            deliveryId: retry.deliveryId,
            confirmation: 'send invoice',
          })
          assert.equal(accepted.status, 'accepted')
          assert.equal(messages, 1)
          await confirmInvoiceDelivery(f.user, {
            deliveryId: retry.deliveryId,
            confirmation: 'send invoice',
          })
          assert.equal(messages, 1)
          const body = JSON.stringify({
            object: 'whatsapp_business_account',
            entry: [
              {
                changes: [
                  {
                    value: {
                      metadata: { phone_number_id: '999999' },
                      statuses: [{ id: accepted.messageId, status: 'delivered' }],
                    },
                  },
                ],
              },
            ],
          })
          const receipt = await originalFetch(base + '/app-api/whatsapp/webhook', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-hub-signature-256':
                'sha256=' + createHmac('sha256', 'a'.repeat(32)).update(body).digest('hex'),
            },
            body,
          })
          assert.equal(receipt.status, 200)
          assert.equal((await invoiceDeliveryStatus(f.user, retry.deliveryId)).status, 'delivered')
          scenario = 'send-timeout'
          const other = await f.bill(),
            pending = await prepareInvoiceDelivery(f.user, {
              billId: other.id,
              requestId: randomUUID(),
            })
          await assert.rejects(
            confirmInvoiceDelivery(f.user, {
              deliveryId: pending.deliveryId,
              confirmation: 'send invoice',
            }),
            (e: unknown) => e instanceof ApiError && e.code === 'SEND_UNCERTAIN',
          )
          await assert.rejects(
            prepareInvoiceDelivery(f.user, { billId: other.id, requestId: randomUUID() }),
            (e: unknown) => e instanceof ApiError && e.code === 'DELIVERY_UNRESOLVED',
          )
        } finally {
          mocked.mock.restore()
        }
      },
    )
  } finally {
    await db.end()
  }
})
