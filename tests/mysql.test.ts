import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const { getStore } = await import('../src/lib/mysql/store')
const { getPool } = await import('../src/lib/mysql/database')
const { ApiError } = await import('../src/lib/api-error')

const rollback = new Error('ROLLBACK_TEST_FIXTURES')
test('MySQL tenant, inventory, billing and payment invariants', async (t) => {
  const store = await getStore()
  try {
    await store.transaction(async (tx) => {
      const owner = randomUUID(),
        otherOwner = randomUUID()
      for (const id of [owner, otherOwner])
        await tx.createProfile('users', id, {
          email: `test-${id}@example.invalid`,
          name: 'Migration test',
          active: true,
        })
      const shop = await tx.create({
        collection: 'shops',
        data: { name: 'Rollback test', owner, phone: '+919000000001' },
        overrideAccess: true,
      })
      const otherShop = await tx.create({
        collection: 'shops',
        data: { name: 'Other rollback test', owner: otherOwner, phone: '+919000000002' },
        overrideAccess: true,
      })
      const plan = await tx.create({
        collection: 'plans',
        overrideAccess: true,
        data: {
          name: 'Test plan',
          code: `test-${randomUUID()}`,
          price: 0,
          currency: 'INR',
          billingCycle: 'trial',
          durationDays: 1,
          voiceMinutes: 10,
          aiRequests: 10,
          maxUsers: 1,
          maxShops: 1,
          maxProducts: 10,
          maxBills: 10,
          whatsappEnabled: false,
          reportsEnabled: true,
          active: true,
        },
      })
      for (const id of [shop.id, otherShop.id])
        await tx.create({
          collection: 'subscriptions',
          data: {
            shop: id,
            plan: plan.id,
            status: 'trial',
            startsAt: new Date(Date.now() - 1000).toISOString(),
            endsAt: new Date(Date.now() + 86400000).toISOString(),
            paymentStatus: 'waived',
          },
          overrideAccess: true,
        })
      const user = { id: owner, collection: 'users', shop: shop.id, active: true, role: 'owner' },
        other = { id: otherOwner, collection: 'users', shop: otherShop.id, active: true }
      const product = await tx.create({
        collection: 'products',
        user,
        overrideAccess: false,
        data: { name: 'Rice', sku: 'RICE', salePrice: 10, stock: 5 },
      })
      const customer = await tx.create({
        collection: 'customers',
        user,
        overrideAccess: false,
        data: { name: 'Customer', phone: '+919000000003' },
      })
      const item = { product: product.id, name: 'Rice', quantity: 2, unit: 'piece', unitPrice: 10 }
      await t.test('tenant scope and SQL allowlists', async () => {
        assert.equal(
          (await tx.find({ collection: 'products', user: other, overrideAccess: false })).totalDocs,
          0,
        )
        await assert.rejects(
          tx.findByID({
            collection: 'products',
            id: product.id,
            user: other,
            overrideAccess: false,
          }),
          (e: unknown) => e instanceof ApiError && e.status === 404,
        )
        await assert.rejects(
          tx.find({ collection: 'products', overrideAccess: false }),
          (e: unknown) => e instanceof ApiError && e.status === 401,
        )
        await assert.rejects(
          tx.find({ collection: 'products', user, sort: 'name;DROP TABLE users' }),
        )
        await assert.rejects(
          tx.create({
            collection: 'bills',
            user: other,
            data: {
              invoiceNumber: 'CROSS',
              paymentMethod: 'credit',
              paymentStatus: 'due',
              items: [item],
            },
          }),
        )
      })
      let billId: string
      await t.test('bill totals and stock are atomic', async () => {
        const bill = await tx.create({
          collection: 'bills',
          user,
          data: {
            invoiceNumber: 'TEST-1',
            customer: customer.id,
            paymentMethod: 'credit',
            paymentStatus: 'due',
            items: [item],
            discount: 1,
          },
        })
        billId = bill.id
        assert.equal(bill.total, 19)
        assert.equal(bill.balanceDue, 19)
        assert.equal(
          (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
          3,
        )
        await assert.rejects(
          tx.create({
            collection: 'bills',
            user,
            data: {
              invoiceNumber: 'TOO-MUCH',
              paymentMethod: 'cash',
              items: [{ ...item, quantity: 10 }],
            },
          }),
          (e: unknown) => e instanceof ApiError && e.code === 'INSUFFICIENT_STOCK',
        )
        assert.equal((await tx.count({ collection: 'bills', user })).totalDocs, 1)
        assert.equal(
          (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
          3,
        )
      })
      await t.test(
        'a failure after the first stock movement rolls back every bill line and movement',
        async () => {
          const before = await tx.count({ collection: 'inventory-movements', user })
          await assert.rejects(
            tx.create({
              collection: 'bills',
              user,
              data: {
                invoiceNumber: 'ROLLBACK-MULTI',
                paymentMethod: 'credit',
                paymentStatus: 'due',
                items: [
                  { ...item, quantity: 1 },
                  { ...item, quantity: 100000 },
                ],
              },
            }),
          )
          assert.equal(
            (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
            3,
          )
          assert.equal((await tx.count({ collection: 'bills', user })).totalDocs, 1)
          assert.equal(
            (await tx.count({ collection: 'inventory-movements', user })).totalDocs,
            before.totalDocs,
          )
        },
      )
      await t.test('editing bill notes preserves payment status', async () => {
        const bill = await tx.update({
          collection: 'bills',
          id: billId!,
          user,
          data: { notes: 'Payment expected tomorrow' },
        })
        assert.equal(bill.paymentStatus, 'due')
        assert.equal(bill.balanceDue, 19)
      })
      await t.test('payments, refunds, overpayments and immutable history', async () => {
        const payment = await tx.create({
          collection: 'payments',
          user,
          data: {
            customer: customer.id,
            bill: billId,
            amount: 5,
            method: 'cash',
            paidAt: new Date().toISOString(),
          },
        })
        let bill = await tx.findByID({ collection: 'bills', id: billId, user, depth: 0 })
        assert.equal(bill.balanceDue, 14)
        assert.equal(bill.paymentStatus, 'partial')
        await assert.rejects(
          tx.create({
            collection: 'payments',
            user,
            data: {
              customer: customer.id,
              bill: billId,
              amount: 20,
              method: 'cash',
              paidAt: new Date().toISOString(),
            },
          }),
        )
        assert.equal((await tx.count({ collection: 'payments', user })).totalDocs, 1)
        await tx.create({
          collection: 'payments',
          user,
          data: {
            customer: customer.id,
            bill: billId,
            amount: 14,
            method: 'upi',
            paidAt: new Date().toISOString(),
          },
        })
        bill = await tx.findByID({ collection: 'bills', id: billId, user, depth: 0 })
        assert.equal(bill.balanceDue, 0)
        assert.equal(bill.paymentStatus, 'paid')
        await tx.create({
          collection: 'payments',
          user,
          data: {
            customer: customer.id,
            bill: billId,
            amount: 3,
            direction: 'refunded',
            method: 'cash',
            paidAt: new Date().toISOString(),
          },
        })
        assert.equal(
          (await tx.findByID({ collection: 'bills', id: billId, user, depth: 0 })).balanceDue,
          3,
        )
        await assert.rejects(tx.delete({ collection: 'payments', id: payment.id, user }))
        await assert.rejects(
          tx.update({ collection: 'payments', id: payment.id, data: { amount: 1 }, user }),
        )
        await assert.rejects(tx.delete({ collection: 'bills', id: billId, user }))
      })
      await t.test('cancel and adjust stock with durable movement history', async () => {
        await assert.rejects(
          tx.update({
            collection: 'bills',
            id: billId,
            user,
            data: { paymentStatus: 'cancelled' },
          }),
          (e: unknown) => e instanceof ApiError && e.code === 'PAYMENT_WORKFLOW',
        )
        const eligible = await tx.create({
          collection: 'bills',
          user,
          data: {
            invoiceNumber: 'TEST-CANCEL',
            paymentStatus: 'due',
            paymentMethod: 'credit',
            items: [item],
          },
        })
        const cancelId = eligible.id
        await tx.update({
          collection: 'bills',
          id: cancelId,
          user,
          data: { paymentStatus: 'cancelled' },
        })
        assert.equal(
          (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
          3,
        )
        await tx.update({
          collection: 'bills',
          id: cancelId,
          user,
          data: { paymentStatus: 'cancelled' },
        })
        assert.equal(
          (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
          3,
        )
        await tx.create({
          collection: 'inventory-movements',
          user,
          data: { product: product.id, quantity: 2, type: 'purchase', reason: 'Restock' },
        })
        assert.equal(
          (await tx.findByID({ collection: 'products', id: product.id, user, depth: 0 })).stock,
          5,
        )
        assert.equal((await tx.count({ collection: 'inventory-movements', user })).totalDocs, 5)
      })
      await t.test('server-generated invoice numbers use shop settings', async () => {
        await tx.update({
          collection: 'shops',
          id: shop.id,
          data: { invoicePrefix: 'SHOP' },
          user,
          overrideAccess: false,
        })
        const bill = await tx.create({
          collection: 'bills',
          user,
          data: { paymentMethod: 'cash', items: [{ ...item, quantity: 1 }] },
        })
        assert.equal(bill.invoiceNumber, 'SHOP-000001')
      })
      await t.test('server fields, invalid data and expired-plan reads', async () => {
        await assert.rejects(
          tx.update({ collection: 'users', id: owner, user, data: { role: 'manager' } }),
        )
        await assert.rejects(
          tx.create({
            collection: 'products',
            user,
            data: { name: 'Bad', sku: 'BAD', salePrice: -1 },
          }),
        )
        await assert.rejects(
          tx.create({
            collection: 'inventory-movements',
            user,
            data: { product: product.id, quantity: -1, type: 'sale', reason: 'Forged sale' },
          }),
        )
        await tx.update({
          collection: 'plans',
          id: plan.id,
          overrideAccess: true,
          data: { active: false },
        })
        assert.equal((await tx.find({ collection: 'products', user })).totalDocs, 1)
        await assert.rejects(
          tx.create({
            collection: 'products',
            user,
            data: { name: 'Blocked', sku: 'BLOCK', salePrice: 1 },
          }),
          (e: unknown) => e instanceof ApiError && e.status === 402,
        )
      })
      await t.test(
        'backup preview refuses occupied shops and restore preserves balances and stock',
        async () => {
          await tx.update({
            collection: 'plans',
            id: plan.id,
            data: { active: true },
            overrideAccess: true,
          })
          const backup = await tx.exportSnapshot(user)
          await assert.rejects(
            tx.restoreSnapshot(user, backup, true),
            (error: unknown) =>
              error instanceof ApiError && error.code === 'RESTORE_REQUIRES_EMPTY_SHOP',
          )
          const cx = tx.getTransactionConnection()
          for (const table of [
            'bill_items',
            'inventory_movements',
            'payments',
            'bills',
            'expenses',
            'customers',
            'products',
          ])
            await cx.execute(`DELETE FROM dukaan_${table} WHERE shop=?`, [shop.id])
          const preview = await tx.restoreSnapshot(user, backup, true)
          assert.equal(preview.counts.products, 1)
          await tx.restoreSnapshot(user, backup, false)
          const productNow = await tx.findByID({
            collection: 'products',
            id: product.id,
            user,
            depth: 0,
          })
          assert.equal(productNow.stock, backup.data.products[0].stock)
          assert.equal(
            (await tx.count({ collection: 'bills', user })).totalDocs,
            backup.data.bills.length,
          )
          await assert.rejects(tx.restoreSnapshot(user, { ...backup, shop: otherShop.id }, true))
        },
      )
      throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw error
  } finally {
    await getPool().end()
  }
})
