import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { assertTestDatabase } from './assert-test-database'
assertTestDatabase()
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { getAuth } from '../src/lib/mysql/auth'
import { getStore } from '../src/lib/mysql/store'
import { getPool } from '../src/lib/mysql/database'
import type { RowDataPacket } from 'mysql2/promise'
const base = process.env.DUKAAN_TEST_BASE_URL!
if (!base) throw new Error('Use pnpm test:disposable for platform acceptance.')
test('platform management, secure provisioning, setup, subscriptions and tenant boundaries', async (t) => {
  const store = await getStore(),
    db = getPool(),
    email = `admin-${randomUUID()}@example.invalid`,
    password = randomUUID() + 'Aa1!'
  let cookie = '',
    shopCookie = '',
    checks = 0
  async function request(
    path: string,
    body?: unknown,
    options: { cookie?: string; method?: string; origin?: string } = {},
  ) {
    const response = await fetch(base + '/app-api/' + path, {
      method: options.method || (body ? 'POST' : 'GET'),
      headers: {
        Origin: options.origin || base,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...((options.cookie ?? cookie) ? { Cookie: options.cookie ?? cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await response.json()
    checks++
    return { response, data }
  }
  async function countAuth(ownerEmail: string) {
    const [r] = await db.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS total FROM dukaan_shop_auth_user WHERE email=?',
      [ownerEmail],
    )
    return Number(r[0].total)
  }
  try {
    const created = await getAuth('platform').api.signUpEmail({
      body: { name: 'Actual test administrator', email, password },
    })
    await store.createProfile('superadmins', created.user.id, {
      name: 'Actual test administrator',
      email,
      active: true,
      canReadBusinessRecords: false,
    })
    const plan = await store.create({
      collection: 'plans',
      overrideAccess: true,
      data: {
        name: 'Platform acceptance plan',
        code: `console-${randomUUID()}`,
        price: 499,
        currency: 'INR',
        billingCycle: 'monthly',
        durationDays: 30,
        voiceMinutes: 100,
        aiRequests: 500,
        maxUsers: 1,
        maxShops: 1,
        maxProducts: 100,
        maxBills: 100,
        whatsappEnabled: true,
        reportsEnabled: true,
        active: true,
      },
    })
    await t.test(
      'platform auth rejects anonymous, invalid credentials and inactive administrators',
      async () => {
        assert.equal(
          (await request('platform/console-shops', undefined, { cookie: '' })).response.status,
          401,
        )
        const bad = await request(
          'platform/auth',
          { email, password: 'bad-password' },
          { cookie: '' },
        )
        assert.equal(bad.response.status, 401)
        assert.equal(bad.data.error.message, 'Invalid administrator credentials.')
        await store.update({
          collection: 'superadmins',
          id: created.user.id,
          overrideAccess: true,
          data: { active: false },
        })
        assert.equal(
          (await request('platform/auth', { email, password }, { cookie: '' })).response.status,
          401,
        )
        await store.update({
          collection: 'superadmins',
          id: created.user.id,
          overrideAccess: true,
          data: { active: true },
        })
        const login = await request('platform/auth', { email, password }, { cookie: '' })
        assert.equal(login.response.status, 200)
        cookie = login.response.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; ')
        assert(cookie.includes('dukaan-platform'))
        assert(!cookie.includes('dukaan-shop'))
        assert.equal((await request('platform/auth')).data.user.id, created.user.id)
        assert.equal((await request('auth/me')).response.status, 401)
      },
    )
    const ownerEmail = `owner-${randomUUID()}@example.invalid`
    const input = {
      ownerName: 'Provisioned owner',
      email: ownerEmail,
      ownerPhone: '+919876543201',
      shopName: 'Unique Console Shop',
      shopPhone: '+919876543202',
      address: 'Shop 1, Delhi 110092',
      gstin: '',
      businessType: 'kirana',
      plan: plan.id,
      startsAt: new Date().toISOString(),
      paymentStatus: 'waived',
      amountPaid: 0,
      paymentReference: 'Approved disposable test',
      delivery: 'manual',
      confirmed: true,
    }
    let shopId = '',
      subId = '',
      setupURL = ''
    await t.test(
      'provisioning requires confirmation, prevents field injection and compensates failed signup',
      async () => {
        assert.equal(
          (await request('platform/provision-shop', { ...input, confirmed: false })).response
            .status,
          422,
        )
        assert.equal(
          (await request('platform/provision-shop', { ...input, role: 'superadmin' })).response
            .status,
          422,
        )
        const failEmail = `rollback-${randomUUID()}@example.invalid`
        const failure = await request('platform/provision-shop', {
          ...input,
          email: failEmail,
          plan: 'missing-plan',
        })
        assert.equal(failure.response.status, 404)
        assert.equal(await countAuth(failEmail), 0)
        const emailFailure = `email-rollback-${randomUUID()}@example.invalid`
        assert.equal(
          (
            await request('platform/provision-shop', {
              ...input,
              email: emailFailure,
              delivery: 'email',
            })
          ).response.status,
          503,
        )
        assert.equal(await countAuth(emailFailure), 0)
        assert.equal(
          (
            await store.count({
              collection: 'users',
              overrideAccess: true,
              where: { email: { equals: failEmail } },
            })
          ).totalDocs,
          0,
        )
        const success = await request('platform/provision-shop', input)
        assert.equal(success.response.status, 200, JSON.stringify(success.data))
        assert.match(success.response.headers.get('cache-control') || '', /no-store/)
        shopId = success.data.doc.shopId
        subId = success.data.doc.subscriptionId
        setupURL = success.data.doc.access.setupURL
        assert(shopId && subId && setupURL)
        assert.equal(success.response.headers.getSetCookie().length, 0)
        assert(!JSON.stringify(success.data).includes('password'))
        assert.equal((await request('platform/provision-shop', input)).response.status, 409)
        assert.equal(
          (
            await request('platform/provision-shop', {
              ...input,
              email: `duplicate-${randomUUID()}@example.invalid`,
            })
          ).response.status,
          409,
        )
        const detail = await request(`platform/shop-detail?id=${shopId}`)
        assert.equal(detail.data.shop.ownerEmail, ownerEmail)
        assert.equal(detail.data.shop.planId, plan.id)
        const [sessions] = await db.query<RowDataPacket[]>(
          'SELECT COUNT(*) AS total FROM dukaan_shop_auth_session WHERE userId=?',
          [detail.data.shop.owner],
        )
        assert.equal(Number(sessions[0].total), 0)
        const audit = await request(`platform/console-audit?shop=${shopId}`)
        assert(audit.data.docs.some((r: { action: string }) => r.action === 'shop.provision'))
        assert(
          !JSON.stringify(audit.data).includes(new URL(setupURL).searchParams.get('resetToken')!),
        )
      },
    )
    await t.test(
      'framework setup link sets owner password once without becoming a platform session',
      async () => {
        const token = new URL(setupURL).searchParams.get('resetToken')!,
          newPassword = randomUUID() + 'Owner12!'
        assert.equal(
          (
            await request(
              'auth/password',
              { action: 'reset', token, password: newPassword },
              { cookie: '' },
            )
          ).response.status,
          200,
        )
        assert.notEqual(
          (
            await request(
              'auth/password',
              { action: 'reset', token, password: newPassword },
              { cookie: '' },
            )
          ).response.status,
          200,
        )
        const ownerLogin = await request(
          'auth/login',
          { email: ownerEmail, password: newPassword },
          { cookie: '' },
        )
        assert.equal(ownerLogin.response.status, 200)
        shopCookie = ownerLogin.response.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; ')
        assert(shopCookie.includes('dukaan-shop'))
        assert(!shopCookie.includes('dukaan-platform'))
        assert.equal(
          (await request('platform/console-overview', undefined, { cookie: shopCookie })).response
            .status,
          401,
        )
        assert.equal(
          (await request('platform/provision-shop', input, { cookie: shopCookie })).response.status,
          401,
        )
      },
    )
    await t.test(
      'search/filter/detail and profile updates are real, bounded and audited',
      async () => {
        for (const search of ['Unique Console', 'Provisioned owner', ownerEmail, '9876543202']) {
          const list = await request(
            `platform/console-shops?search=${encodeURIComponent(search)}&plan=${plan.id}`,
          )
          assert.equal(list.response.status, 200)
          assert(list.data.docs.some((r: { id: string }) => r.id === shopId))
        }
        const detail = (await request(`platform/shop-detail?id=${shopId}`)).data
        assert(!Object.hasOwn(detail, 'bills'))
        assert(!Object.hasOwn(detail, 'customers'))
        assert.equal(detail.counts.bills, 0)
        assert.equal(
          (
            await request('platform/shop-profile', {
              id: shopId,
              name: 'Updated Console Shop',
              phone: '+919876543202',
              address: 'New address',
              gstin: '',
              businessType: 'general',
            })
          ).response.status,
          200,
        )
        assert.equal(
          (await request(`platform/shop-detail?id=${shopId}`)).data.shop.name,
          'Updated Console Shop',
        )
        assert.equal(
          (
            await request('platform/shop-profile', {
              id: shopId,
              name: 'Bad',
              phone: '+919876543202',
              address: '',
              gstin: '',
              businessType: 'kirana',
              owner: 'other',
            })
          ).response.status,
          422,
        )
        assert.equal((await request('platform/console-shops?page=Infinity')).response.status, 422)
        assert.equal(
          (
            await request('platform/business-access', {
              shop: shopId,
              reason: 'Support inspection request',
              resource: 'bills',
            })
          ).response.status,
          403,
        )
        assert.equal(
          (
            await request(
              'platform/shop-profile',
              { id: shopId },
              { origin: 'https://untrusted.invalid' },
            )
          ).response.status,
          403,
        )
      },
    )
    await t.test(
      'subscription extension and cancellation require explicit operations and preserve payment history',
      async () => {
        const before = await store.findByID({
          collection: 'subscriptions',
          id: subId,
          overrideAccess: true,
          depth: 0,
        })
        const endsAt = new Date(Date.parse(before.endsAt) + 86400000).toISOString()
        assert.equal(
          (
            await request('platform/subscription-action', {
              action: 'extend',
              id: subId,
              endsAt,
              expectedEndsAt: before.endsAt,
              reason: 'Approved one-day extension',
              confirmed: true,
            })
          ).response.status,
          200,
        )
        assert.equal(
          (
            await request('platform/subscription-action', {
              action: 'extend',
              id: subId,
              endsAt,
              expectedEndsAt: before.endsAt,
              reason: 'Stale extension request',
              confirmed: true,
            })
          ).response.status,
          409,
        )
        assert.equal(
          (
            await request('platform/subscription-action', {
              action: 'cancel',
              id: subId,
              reason: 'Explicit test cancellation',
              confirmed: true,
            })
          ).response.status,
          200,
        )
        const after = await store.findByID({
          collection: 'subscriptions',
          id: subId,
          overrideAccess: true,
          depth: 0,
        })
        assert.equal(after.status, 'cancelled')
        assert.equal(after.paymentStatus, before.paymentStatus)
        assert.equal(after.amountPaid, before.amountPaid)
        assert.equal(
          (
            await request('platform/subscription-action', {
              action: 'extend',
              id: subId,
              endsAt,
              expectedEndsAt: after.endsAt,
              reason: 'Cannot revive cancellation',
              confirmed: true,
            })
          ).response.status,
          409,
        )
        assert.equal(
          (
            await request('platform/subscription-action', {
              action: 'assign',
              shop: shopId,
              plan: plan.id,
              startsAt: new Date().toISOString(),
              paymentStatus: 'waived',
              amountPaid: 100,
              paymentReference: 'Invalid waiver',
              confirmed: true,
            })
          ).response.status,
          422,
        )
        const assigned = await request('platform/subscription-action', {
          action: 'assign',
          shop: shopId,
          plan: plan.id,
          startsAt: new Date().toISOString(),
          paymentStatus: 'paid',
          amountPaid: 499,
          paymentReference: 'Recorded test payment',
          confirmed: true,
        })
        assert.equal(assigned.response.status, 200)
        const list = await request(`platform/console-subscriptions?shop=${shopId}&plan=${plan.id}`)
        const scheduledStart = new Date(Date.now() + 86400000).toISOString()
        const scheduled = await request('platform/subscription-action', {
          action: 'assign',
          shop: shopId,
          plan: plan.id,
          startsAt: scheduledStart,
          paymentStatus: 'waived',
          amountPaid: 0,
          paymentReference: 'Approved future change',
          confirmed: true,
        })
        assert.equal(scheduled.response.status, 200)
        const retained = await store.findByID({
          collection: 'subscriptions',
          id: assigned.data.doc.id,
          overrideAccess: true,
          depth: 0,
        })
        assert.equal(retained.status, 'active')
        assert.equal(retained.endsAt, scheduledStart)
        const futureList = await request(
          `platform/console-subscriptions?shop=${shopId}&status=scheduled`,
        )
        assert.equal(futureList.data.docs[0].id, scheduled.data.doc.id)
        assert(list.data.docs.length >= 2)
        assert(
          list.data.docs.some(
            (r: { effectiveStatus: string }) => r.effectiveStatus === 'cancelled',
          ),
        )
      },
    )
    await t.test(
      'shop suspension blocks existing owner access and safely restores the shop',
      async () => {
        assert.equal(
          (await request('platform/shops', { id: shopId, status: 'suspended' })).response.status,
          200,
        )
        assert.equal(
          (await request('data/products', undefined, { cookie: shopCookie })).response.status,
          403,
        )
        assert.equal(
          (await request('platform/shops', { id: shopId, status: 'active' })).response.status,
          200,
        )
        assert.equal(
          (await request('data/products', undefined, { cookie: shopCookie })).response.status,
          200,
        )
        const reset = await request('platform/shop-access', {
          id: shopId,
          delivery: 'manual',
          confirmed: true,
        })
        assert.equal(reset.response.status, 200)
        assert(reset.data.access.setupURL)
        const token = new URL(reset.data.access.setupURL).searchParams.get('resetToken')!
        const context = await getAuth('shop').$context
        const verification = await context.internalAdapter.findVerificationValue(
          `reset-password:${token}`,
        )
        assert(verification)
        assert(
          verification.expiresAt.getTime() > Date.now() &&
            verification.expiresAt.getTime() <= Date.now() + 3600000,
        )
        await context.internalAdapter.updateVerificationByIdentifier(`reset-password:${token}`, {
          expiresAt: new Date(Date.now() - 1000),
        })
        assert.notEqual(
          (
            await request(
              'auth/password',
              { action: 'reset', token, password: randomUUID() + 'Expired12!' },
              { cookie: '' },
            )
          ).response.status,
          200,
        )
        assert.equal(
          (
            await request(
              `platform/console-shops?shop=${shopId}&accountStatus=active&status=active`,
            )
          ).data.totalDocs,
          1,
        )
        assert.equal(
          (await request(`platform/console-shops?shop=${shopId}&accountStatus=suspended`)).data
            .totalDocs,
          0,
        )
      },
    )
    await t.test(
      'analytics aggregates units by capability, audit stays read-only, and legacy contracts remain',
      async () => {
        for (const data of [
          { capability: 'llm', provider: 'openai', units: 2, success: true, latencyMs: 10 },
          { capability: 'tts', provider: 'murf', units: 60, success: false, latencyMs: 20 },
        ])
          await store.create({
            collection: 'usage-events',
            overrideAccess: true,
            data: { shop: shopId, ...data },
          })
        const analytics = await request(`platform/console-usage?shop=${shopId}`)
        assert.equal(analytics.data.analytics.requests, 2)
        assert.equal(analytics.data.analytics.aiRequests, 2)
        assert.equal(analytics.data.analytics.voiceSeconds, 60)
        assert.equal(analytics.data.analytics.failures, 1)
        assert.equal(
          (await request(`platform/console-usage?shop=${shopId}&provider=openai&capability=llm`))
            .data.totalDocs,
          1,
        )
        assert.equal((await request('platform/console-overview')).response.status, 200)
        assert.equal((await request('platform/console-overview?from=bad')).response.status, 422)
        assert.equal((await request('platform/audit', { action: 'tamper' })).response.status, 405)
        assert.equal(
          (await request('platform/audit', {}, { method: 'DELETE' })).response.status,
          405,
        )
        for (const path of [
          'overview',
          'shops',
          'plans',
          'subscriptions',
          'integrations',
          'usage',
          'audit',
          'settings',
          'whatsapp-activity',
        ])
          assert.equal((await request(`platform/${path}`)).response.status, 200, path)
        const audit = await request(`platform/console-audit?shop=${shopId}&action=subscription`)
        assert(audit.data.docs.length >= 3)
        for (const log of audit.data.docs)
          assert(!JSON.stringify(log.metadata).match(/resetToken|password|API_KEY/))
      },
    )
    await t.test(
      'plan/settings/provider changes retain their contracts and audited validation',
      async () => {
        const { id, createdAt, updatedAt, ...planData } = plan
        const savedSub = await store.findByID({
          collection: 'subscriptions',
          id: subId,
          overrideAccess: true,
          depth: 0,
        })
        assert.equal(
          (await request('platform/plans', { ...planData, id, price: 599, maxBills: 150 })).response
            .status,
          200,
        )
        assert.equal(
          (await store.findByID({ collection: 'plans', id, overrideAccess: true, depth: 0 })).price,
          599,
        )
        assert.equal(
          (
            await store.findByID({
              collection: 'subscriptions',
              id: subId,
              overrideAccess: true,
              depth: 0,
            })
          ).endsAt,
          savedSub.endsAt,
        )
        assert.equal(
          (await request('platform/plans', { ...planData, id, price: -1 })).response.status,
          422,
        )
        assert.equal(
          (
            await request('platform/settings', {
              registrationEnabled: true,
              supportEmail: 'support@example.invalid',
              maintenanceMessage: 'Disposable status message',
            })
          ).response.status,
          200,
        )
        assert.equal(
          (await request('platform/settings')).data.docs[0].supportEmail,
          'support@example.invalid',
        )
        assert.equal(
          (
            await request('platform/integrations', {
              provider: 'openai',
              capability: 'llm',
              model: 'gpt-4o-mini',
              enabled: false,
              isDefault: false,
            })
          ).response.status,
          200,
        )
        const openai = await request('platform/integrations?provider=openai')
        assert(openai.data.docs.every((r: { provider: string }) => r.provider === 'openai'))
        assert.equal((await request('platform/integrations?provider=whatsapp')).data.totalDocs, 0)
        const logs = await request('platform/console-audit?action=plans.update')
        assert(logs.data.docs.some((r: { metadata: { id: string } }) => r.metadata.id === id))
        await store.update({
          collection: 'superadmins',
          id: created.user.id,
          overrideAccess: true,
          data: { active: false },
        })
        assert.equal((await request('platform/console-overview')).response.status, 403)
        await store.update({
          collection: 'superadmins',
          id: created.user.id,
          overrideAccess: true,
          data: { active: true },
        })
      },
    )
    await t.test(
      'logout revokes the platform session while leaving the owner realm isolated',
      async () => {
        assert.equal(
          (await request('platform/auth', undefined, { method: 'DELETE' })).response.status,
          200,
        )
        assert.equal((await request('platform/auth')).response.status, 401)
        assert.equal(
          (await request('auth/me', undefined, { cookie: shopCookie })).response.status,
          200,
        )
      },
    )
    console.log(
      'PLATFORM_ACCEPTANCE',
      JSON.stringify({
        httpChecks: checks,
        disposable: true,
        realEmailRequests: 0,
        realProviderRequests: 0,
      }),
    )
  } finally {
    await db.end()
  }
})
