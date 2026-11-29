import test from 'node:test'
import assert from 'node:assert/strict'
import type { PoolConnection } from 'mysql2/promise'
import { MySQLStore } from '../src/lib/mysql/store'

function fixture(total = 30) {
  const queries: { sql: string; args: unknown[] }[] = []
  const rows = Array.from({ length: total }, (_, i) => ({
    id: `bill-${i}`,
    customer: `customer-${i % 3}`,
    initialPaid: 5,
    createdAt: new Date('2026-11-29T00:00:00Z'),
  }))
  const customers = Array.from({ length: 3 }, (_, i) => ({
    id: `customer-${i}`,
    name: `Customer ${i}`,
    whatsappOptIn: 0,
  }))
  const connection = {
    query: async (sql: string, args: unknown[] = []) => {
      queries.push({ sql, args })
      if (sql.startsWith('SELECT COUNT')) return [[{ total: rows.length }]]
      if (sql.includes('dukaan_bill_items'))
        return [[{ id: 'line-1', bill: rows[0].id, name: 'Rice', quantity: 1 }]]
      if (sql.includes('dukaan_customers'))
        return [customers.filter((row) => args.includes(row.id))]
      if (sql.includes('dukaan_bills')) return [rows.map((row) => ({ ...row }))]
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as PoolConnection
  return { store: new MySQLStore(connection), queries, rows, customers }
}

test('bill lists batch related reads while preserving rows, items and independent objects', async () => {
  const { store, queries } = fixture()
  const result = await store.find({ collection: 'bills', overrideAccess: true, depth: 1 })
  assert.equal(result.docs.length, 30)
  assert.equal(queries.length, 4, 'count + bills + bill items + one customer batch')
  assert.deepEqual(queries.at(-1)?.args, ['customer-0', 'customer-1', 'customer-2'])
  assert.match(queries.at(-1)!.sql, /WHERE id IN \(\?,\?,\?\)/)
  assert.equal(result.docs[0].createdAt, '2026-11-29T00:00:00.000Z')
  assert.equal(result.docs[0].items[0].name, 'Rice')
  assert.deepEqual(result.docs[1].items, [])
  assert.equal(Object.hasOwn(result.docs[0], 'initialPaid'), false)
  const customer = result.docs[0].customer
  assert(customer && typeof customer === 'object')
  assert.equal(customer.whatsappOptIn, false)
  customer.name = 'Changed locally'
  assert.equal((result.docs[3].customer as typeof customer).name, 'Customer 0')
})

test('missing relationships and depth zero retain their original representation', async () => {
  const { store, rows, queries } = fixture()
  rows[0].customer = 'missing'
  const hydrated = await store.find({ collection: 'bills', overrideAccess: true, depth: 1 })
  assert.equal(hydrated.docs[0].customer, 'missing')
  queries.length = 0
  const shallow = await store.find({ collection: 'bills', overrideAccess: true, depth: 0 })
  assert.equal(shallow.docs[1].customer, 'customer-1')
  assert.equal(queries.length, 3)
})

test('large relationship lists use bounded batches and do not cache across reads', async () => {
  const { store, rows, customers, queries } = fixture(501)
  for (let i = 0; i < rows.length; i++) {
    rows[i].customer = `customer-${i}`
    if (i >= customers.length)
      customers.push({ id: `customer-${i}`, name: `Customer ${i}`, whatsappOptIn: 1 })
  }
  await store.find({ collection: 'bills', overrideAccess: true, pagination: false, depth: 1 })
  const batches = queries.filter(({ sql }) => sql.includes('dukaan_customers'))
  assert.deepEqual(
    batches.map(({ args }) => args.length),
    [500, 1],
  )
  customers[0].name = 'Updated name'
  const next = await store.find({ collection: 'bills', overrideAccess: true, depth: 1 })
  assert.equal((next.docs[0].customer as { name: string }).name, 'Updated name')
})

test('batched recursive relationships retain public field redaction and depth limits', async () => {
  const calls: string[] = []
  const connection = {
    query: async (sql: string) => {
      calls.push(sql)
      if (sql.startsWith('SELECT COUNT')) return [[{ total: 1 }]]
      if (sql.includes('dukaan_shops')) return [[{ id: 'shop', owner: 'owner' }]]
      if (sql.includes('dukaan_users'))
        return [[{ id: 'owner', shop: 'shop', firebaseUid: 'private-uid' }]]
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as PoolConnection
  const store = new MySQLStore(connection)
  const result = await store.find({ collection: 'shops', overrideAccess: true, depth: 2 })
  const owner = result.docs[0].owner
  assert(owner && typeof owner === 'object')
  assert.equal(Object.hasOwn(owner, 'firebaseUid'), false)
  assert(owner.shop && typeof owner.shop === 'object')
  assert.equal(owner.shop.owner, 'owner')
  assert.equal(calls.length, 4)
})
