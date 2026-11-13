import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { readFileSync } from 'node:fs'
import { randomUUID, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const { getPool } = await import('../src/lib/mysql/database')
const credentials = JSON.parse(readFileSync(0, 'utf8')) as {
  email: string
  password: string
  baseURL?: string
}
const base = credentials.baseURL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
let cookie = '',
  checks = 0,
  testId: string | undefined,
  testShop: string | undefined
async function request(path: string, body?: unknown, method?: string, session = cookie) {
  const response = await fetch(`${base}${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      Origin: base,
      ...(session ? { Cookie: session } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const cookies = response.headers
    .getSetCookie()
    .map((v) => v.split(';')[0])
    .join('; ')
  const data = await response.json().catch(() => null)
  return { status: response.status, data, cookies }
}
function checked(label: string) {
  checks++
  console.log(`PASS ${label}`)
}
try {
  let result = await request('/app-api/platform/auth', undefined, undefined, '')
  assert.equal(result.status, 401)
  checked('anonymous superadmin access rejected')
  result = await request(
    '/app-api/platform/auth',
    { email: credentials.email, password: randomBytes(16).toString('hex') },
    undefined,
    '',
  )
  assert.equal(result.status, 401)
  checked('invalid superadmin password rejected')
  result = await request(
    '/app-api/platform/auth',
    { email: credentials.email, password: credentials.password },
    undefined,
    '',
  )
  assert.equal(result.status, 200, `Platform login HTTP ${result.status}`)
  assert(result.cookies)
  cookie = result.cookies
  checked('requested superadmin login')
  result = await request('/app-api/platform/auth')
  assert.equal(result.data?.user?.email, credentials.email)
  checked('superadmin session persists')
  for (const resource of [
    'overview',
    'shops',
    'users',
    'plans',
    'subscriptions',
    'integrations',
    'audit',
    'usage',
    'settings',
  ]) {
    result = await request(`/app-api/platform/${resource}`)
    assert.equal(result.status, 200, resource)
    assert.equal(result.data?.ok, true)
    checked(`platform ${resource}`)
  }
  result = await request('/app-api/data/products')
  assert.equal(result.status, 401)
  checked('platform cookie cannot access shop APIs')
  const email = `verify-${randomUUID()}@example.invalid`,
    password = randomBytes(18).toString('base64url')
  result = await request(
    '/app-api/auth/register',
    {
      name: 'HTTP migration test',
      shopName: 'Temporary migration test',
      phone: '+919876543210',
      email,
      password,
    },
    undefined,
    '',
  )
  assert.equal(
    result.status,
    201,
    `Registration HTTP ${result.status}: ${JSON.stringify(result.data)}`,
  )
  testId = result.data.user.id
  const shopCookie = result.cookies
  checked('shop registration with MySQL trial assignment')
  result = await request('/app-api/auth/me', undefined, undefined, shopCookie)
  assert.equal(result.status, 200)
  testShop =
    typeof result.data.user.shop === 'object' ? result.data.user.shop.id : result.data.user.shop
  checked('shop session persists')
  result = await request('/app-api/account', undefined, undefined, shopCookie)
  assert.equal(result.status, 200)
  assert.equal(result.data.plan?.code, 'free-trial')
  checked('account and active trial')
  result = await request('/app-api/platform/overview', undefined, undefined, shopCookie)
  assert.equal(result.status, 401)
  checked('shop cookie cannot access superadmin APIs')
  const product = await request(
    '/app-api/data/products',
    { name: 'Concurrent test rice', sku: 'HTTP-RICE', salePrice: 10, stock: 5 },
    undefined,
    shopCookie,
  )
  assert.equal(product.status, 201)
  const customer = await request(
    '/app-api/data/customers',
    { name: 'HTTP Customer', phone: '+919000000003' },
    undefined,
    shopCookie,
  )
  assert.equal(customer.status, 201)
  const billBody = {
    customer: customer.data.doc.id,
    paymentMethod: 'credit',
    paymentStatus: 'due',
    items: [
      { product: product.data.doc.id, name: 'Rice', quantity: 4, unit: 'piece', unitPrice: 10 },
    ],
  }
  const concurrent = await Promise.all(
    ['HTTP-A', 'HTTP-B'].map((invoiceNumber) =>
      request('/app-api/data/bills', { ...billBody, invoiceNumber }, undefined, shopCookie),
    ),
  )
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409])
  const bill = concurrent.find((r) => r.status === 201)!.data.doc
  result = await request(
    `/app-api/data/products/${product.data.doc.id}`,
    undefined,
    undefined,
    shopCookie,
  )
  assert.equal(result.data.doc.stock, 1)
  checked('concurrent bills cannot oversell stock')
  result = await request(
    '/app-api/data/payments',
    {
      customer: customer.data.doc.id,
      bill: bill.id,
      amount: 15,
      method: 'cash',
      paidAt: new Date().toISOString(),
    },
    undefined,
    shopCookie,
  )
  assert.equal(result.status, 201)
  result = await request(`/app-api/data/bills/${bill.id}`, undefined, undefined, shopCookie)
  assert.equal(result.data.doc.balanceDue, 25)
  assert.equal(result.data.doc.paymentStatus, 'partial')
  checked('HTTP partial payment reconciles bill')
  result = await request('/app-api/reports/summary', undefined, undefined, shopCookie)
  assert.equal(result.status, 200)
  assert.equal(result.data.sales, 40)
  assert.equal(result.data.dues, 25)
  checked('report reflects MySQL financial records')
  result = await request(`/app-api/invoices/${bill.id}/pdf`, undefined, undefined, shopCookie)
  assert.equal(result.status, 200)
  checked('invoice PDF generation')
  result = await request('/app-api/auth/logout', undefined, 'POST', shopCookie)
  assert.equal(result.status, 200)
  result = await request('/app-api/auth/me', undefined, undefined, shopCookie)
  assert.equal(result.status, 401)
  checked('shop logout revokes session')
  result = await request('/app-api/auth/login', { email, password }, undefined, '')
  assert.equal(result.status, 200)
  checked('shop password login')
  result = await request('/app-api/auth/logout', undefined, 'POST', result.cookies)
  assert.equal(result.status, 200)
  result = await request('/app-api/platform/auth', undefined, 'DELETE')
  assert.equal(result.status, 200)
  result = await request('/app-api/platform/auth')
  assert.equal(result.status, 401)
  checked('platform logout revokes session')
  console.log(`${checks} HTTP checks passed; no session cookies or passwords displayed.`)
} finally {
  const db = getPool()
  // Remove only the fixtures created by this verification; keep the real superadmin.
  if (testId) {
    if (!testShop) {
      const [rows] = await db.query<any[]>('SELECT id FROM dukaan_shops WHERE owner=?', [testId])
      testShop = rows[0]?.id
    }
    if (testShop) {
      for (const table of [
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
      ])
        await db.execute(`DELETE FROM dukaan_${table} WHERE shop=?`, [testShop])
      await db.execute('UPDATE dukaan_users SET shop=NULL WHERE id=?', [testId])
      await db.execute('DELETE FROM dukaan_shops WHERE id=? AND owner=?', [testShop, testId])
    }
    await db.execute('DELETE FROM dukaan_users WHERE id=?', [testId])
    await db.execute('DELETE FROM dukaan_shop_auth_user WHERE id=?', [testId])
  }
  await db.end()
}
