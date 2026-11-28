// Explicit local administrator maintenance, not a signup/renewal hook or entitlement bypass.
import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import { readFileSync } from 'node:fs'
import { getStore } from '../src/lib/mysql/store'
import { getPool } from '../src/lib/mysql/database'
import { extendSubscriptionDuration } from '../src/lib/subscription-maintenance'
import { requireFeature } from '../src/lib/subscriptions'
import { z } from 'zod'
const request = z
  .object({
    subscriptionId: z.string().min(1),
    administratorId: z.string().min(1).optional(),
    expectedEndsAt: z.iso.datetime().optional(),
    expectedDurationDays: z.number().int().positive().optional(),
    reason: z.string().optional(),
  })
  .strict()
  .parse(JSON.parse(readFileSync(0, 'utf8')))
try {
  const store = await getStore()
  if (!process.argv.includes('--apply')) {
    const subscription = await store.findByID({
      collection: 'subscriptions',
      id: request.subscriptionId,
      depth: 1,
      overrideAccess: true,
    })
    const plan = subscription.plan
    if (!plan || typeof plan !== 'object') throw new Error('Plan unavailable')
    const admins = await store.find({
      collection: 'superadmins',
      where: { active: { equals: true } },
      depth: 0,
      limit: 10,
      overrideAccess: true,
    })
    console.log(
      JSON.stringify(
        {
          subscriptionId: subscription.id,
          shop: typeof subscription.shop === 'object' ? subscription.shop.name : subscription.shop,
          startsAt: subscription.startsAt,
          oldEndsAt: subscription.endsAt,
          proposedEndsAt: new Date(
            Date.parse(subscription.startsAt) + plan.durationDays * 86400000,
          ).toISOString(),
          durationDays: plan.durationDays,
          administratorIds: admins.docs.map((admin) => admin.id),
        },
        null,
        2,
      ),
    )
  } else {
    if (
      !request.administratorId ||
      !request.expectedEndsAt ||
      !request.expectedDurationDays ||
      !request.reason
    )
      throw new Error('Administrator, expected expiry/duration and reason are required')
    const admin = await store.findByID({
      collection: 'superadmins',
      id: request.administratorId,
      overrideAccess: true,
      depth: 0,
    })
    const result = await extendSubscriptionDuration(
      { ...admin, collection: 'superadmins' },
      {
        subscriptionId: request.subscriptionId,
        expectedEndsAt: request.expectedEndsAt,
        expectedDurationDays: request.expectedDurationDays,
        reason: request.reason,
      },
    )
    const shop =
      typeof result.subscription.shop === 'object'
        ? result.subscription.shop.id
        : result.subscription.shop
    await requireFeature(shop, 'reportsEnabled')
    console.log(
      JSON.stringify(
        {
          changed: result.changed,
          subscriptionId: result.subscription.id,
          startsAt: result.subscription.startsAt,
          endsAt: result.subscription.endsAt,
          status: result.subscription.status,
          paymentStatus: result.subscription.paymentStatus,
          reportsEntitlementVerified: true,
        },
        null,
        2,
      ),
    )
  }
} finally {
  await getPool().end()
}
