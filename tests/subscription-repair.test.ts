// In-memory and rendered-markup tests only. Never loads .env or connects to a database.
import test from 'node:test'
import assert from 'node:assert/strict'
import { subscriptionState } from '../src/lib/subscription-status'
import { extendSubscriptionDuration } from '../src/lib/subscription-maintenance'
import { getEntitlement, getSubscriptionOverview, requireFeature } from '../src/lib/subscriptions'
import type { MySQLStore } from '../src/lib/mysql/store'
import type { Plan, Subscription } from '../src/payload-types'
const day = 86400000,
  actor = { id: 'admin', active: true, collection: 'superadmins' }
function fixture() {
  const starts = Date.now() - 15 * day
  let subscription = {
    id: 'sub',
    shop: 'shop',
    plan: 'plan',
    status: 'trial',
    startsAt: new Date(starts).toISOString(),
    endsAt: new Date(starts + 14 * day).toISOString(),
    paymentStatus: 'waived',
    amountPaid: 0,
    paymentReference: 'Original approval',
  }
  const plan = {
    id: 'plan',
    name: 'Free Trial',
    active: true,
    durationDays: 30,
    reportsEnabled: true,
    aiRequests: 1000,
    voiceMinutes: 10000,
  }
  const admin = { id: 'admin', active: true }
  let audits: any[] = [],
    failAudit = false
  const matches = (record: any, where: any): boolean =>
    Object.entries(where || {}).every(([key, value]: [string, any]) =>
      key === 'and'
        ? value.every((part: any) => matches(record, part))
        : Object.entries(value).every(([operator, wanted]: [string, any]) =>
            operator === 'equals'
              ? record[key] === wanted
              : operator === 'in'
                ? wanted.includes(record[key])
                : operator === 'less_than_equal'
                  ? Date.parse(record[key]) <= Date.parse(wanted)
                  : operator === 'greater_than'
                    ? Date.parse(record[key]) > Date.parse(wanted)
                    : false,
          ),
    )
  const store = {
    async findByID(o: any) {
      assert.equal(o.overrideAccess, o.collection === 'superadmins')
      assert.equal(o.user.collection, 'superadmins')
      return structuredClone(
        o.collection === 'subscriptions' ? subscription : o.collection === 'plans' ? plan : admin,
      )
    },
    async find(o: any) {
      assert.equal(o.collection, 'subscriptions')
      return { docs: matches(subscription, o.where) ? [{ ...subscription, plan }] : [] }
    },
    async withShopLock(shop: string, fn: any) {
      assert.equal(shop, 'shop')
      const before = structuredClone(subscription),
        oldAudits = structuredClone(audits)
      try {
        return await fn(store)
      } catch (e) {
        subscription = before
        audits = oldAudits
        throw e
      }
    },
    async update(o: any) {
      assert.deepEqual(Object.keys(o.data), ['endsAt'])
      subscription = { ...subscription, ...o.data }
      return structuredClone(subscription)
    },
    async create(o: any) {
      assert.equal(o.collection, 'platform-audit-logs')
      if (failAudit) throw new Error('Audit failed')
      audits.push(o.data)
      return o.data
    },
  } as unknown as MySQLStore
  return {
    store,
    plan,
    admin,
    get subscription() {
      return subscription
    },
    get audits() {
      return audits
    },
    setFailAudit() {
      failAudit = true
    },
    input() {
      return {
        subscriptionId: 'sub',
        expectedEndsAt: subscription.endsAt,
        expectedDurationDays: 30,
        reason: 'Apply current plan duration without resetting usage',
      }
    },
  }
}
test('explicit duration correction restores entitlement and preserves original trial/payment window', async () => {
  const f = fixture(),
    before = structuredClone(f.subscription)
  await assert.rejects(
    requireFeature('shop', 'reportsEnabled', f.store),
    (e: any) => e.code === 'SUBSCRIPTION_REQUIRED',
  )
  const overview = await getSubscriptionOverview('shop', f.store)
  assert.equal(overview.state, 'expired')
  assert.equal((await getEntitlement('shop', f.store)).subscription, null)
  const result = await extendSubscriptionDuration(actor, f.input(), f.store)
  assert.equal(result.changed, true)
  assert.equal(f.subscription.startsAt, before.startsAt)
  assert.equal(f.subscription.paymentStatus, before.paymentStatus)
  assert.equal(f.subscription.paymentReference, before.paymentReference)
  assert.equal(Date.parse(f.subscription.endsAt) - Date.parse(f.subscription.startsAt), 30 * day)
  assert.equal(f.audits.length, 1)
  assert.equal(f.audits[0].metadata.oldEndsAt, before.endsAt)
  assert.equal(f.audits[0].metadata.usageWindowPreserved, true)
  await requireFeature('shop', 'reportsEnabled', f.store)
  assert.equal((await getSubscriptionOverview('shop', f.store)).state, 'active')
  const replay = await extendSubscriptionDuration(
    actor,
    { ...f.input(), expectedEndsAt: before.endsAt },
    f.store,
  )
  assert.equal(replay.changed, false)
  assert.equal(f.audits.length, 1)
})
test('duration correction refuses non-admins, inactive admins, changed plans and stale approvals', async () => {
  const f = fixture()
  await assert.rejects(
    extendSubscriptionDuration({ ...actor, collection: 'users' }, f.input(), f.store),
    (e: any) => e.code === 'FORBIDDEN',
  )
  f.admin.active = false
  await assert.rejects(
    extendSubscriptionDuration(actor, f.input(), f.store),
    (e: any) => e.code === 'FORBIDDEN',
  )
  f.admin.active = true
  await assert.rejects(
    extendSubscriptionDuration(actor, { ...f.input(), expectedDurationDays: 31 }, f.store),
    (e: any) => e.code === 'PLAN_CHANGED',
  )
  await assert.rejects(
    extendSubscriptionDuration(
      actor,
      { ...f.input(), expectedEndsAt: new Date().toISOString() },
      f.store,
    ),
    (e: any) => e.code === 'SUBSCRIPTION_CHANGED',
  )
  assert.equal(f.audits.length, 0)
})
test('duration correction never shortens, renews an old trial, changes cancelled/unpaid records, or leaves an unaudited update', async () => {
  const f = fixture(),
    before = f.subscription.endsAt
  f.setFailAudit()
  await assert.rejects(extendSubscriptionDuration(actor, f.input(), f.store), /Audit failed/)
  assert.equal(f.subscription.endsAt, before)
  const longer = fixture()
  longer.plan.durationDays = 10
  assert.equal(
    (
      await extendSubscriptionDuration(
        actor,
        { ...longer.input(), expectedDurationDays: 10 },
        longer.store,
      )
    ).changed,
    false,
  )
  assert.equal(longer.audits.length, 0)
  const old = fixture()
  old.plan.durationDays = 14
  assert.equal(
    (
      await extendSubscriptionDuration(
        actor,
        { ...old.input(), expectedDurationDays: 14 },
        old.store,
      )
    ).changed,
    false,
  )
  const stillExpired = fixture()
  stillExpired.plan.durationDays = 10
  stillExpired.subscription.endsAt = new Date(
    Date.parse(stillExpired.subscription.startsAt) + 7 * day,
  ).toISOString()
  await assert.rejects(
    extendSubscriptionDuration(
      actor,
      { ...stillExpired.input(), expectedDurationDays: 10 },
      stillExpired.store,
    ),
    (e: any) => e.code === 'RENEWAL_REQUIRED',
  )
  const blocked = fixture()
  blocked.subscription.status = 'cancelled'
  await assert.rejects(
    extendSubscriptionDuration(actor, blocked.input(), blocked.store),
    (e: any) => e.code === 'SUBSCRIPTION_NOT_ELIGIBLE',
  )
  blocked.subscription.status = 'trial'
  blocked.subscription.paymentStatus = 'unpaid'
  await assert.rejects(
    extendSubscriptionDuration(actor, blocked.input(), blocked.store),
    (e: any) => e.code === 'SUBSCRIPTION_NOT_ELIGIBLE',
  )
})
test('subscription display state respects exact expiry, future starts and inactive assignments', () => {
  const now = Date.now(),
    s = {
      status: 'trial',
      startsAt: new Date(now - day).toISOString(),
      endsAt: new Date(now + day).toISOString(),
    } as Subscription
  assert.equal(subscriptionState(s, true, now), 'active')
  assert.equal(
    subscriptionState({ ...s, endsAt: new Date(now).toISOString() }, true, now),
    'expired',
  )
  assert.equal(
    subscriptionState({ ...s, startsAt: new Date(now + 1000).toISOString() }, true, now),
    'upcoming',
  )
  assert.equal(subscriptionState({ ...s, status: 'cancelled' }, true, now), 'inactive')
  assert.equal(subscriptionState(s, false, now), 'inactive')
  assert.equal(subscriptionState(null, false, now), 'missing')
})
