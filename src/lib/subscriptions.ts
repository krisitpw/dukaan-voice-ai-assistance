import { getStore, type MySQLStore } from '@/lib/mysql/store'
import { ApiError } from './app-auth'
import { subscriptionState, type SubscriptionOverview } from './subscription-status'
import type { Shop } from '@/payload-types'

export async function getEntitlement(shop: string | number, store?: MySQLStore) {
  const payload = store || (await getStore())
  const result = await payload.find({
    collection: 'subscriptions',
    depth: 1,
    limit: 1,
    sort: '-endsAt',
    overrideAccess: true,
    where: {
      and: [
        { shop: { equals: shop } },
        { status: { in: ['active', 'trial'] } },
        { startsAt: { less_than_equal: new Date().toISOString() } },
        { endsAt: { greater_than: new Date().toISOString() } },
      ],
    },
  })
  const subscription = result.docs[0] || null
  const plan =
    subscription?.plan && typeof subscription.plan === 'object' ? subscription.plan : null
  return { subscription, plan: plan?.active !== false ? plan : null }
}

/** Display metadata only; never substitute an expired assignment for an entitlement. */
export async function getSubscriptionOverview(
  shop: string | number,
  store?: MySQLStore,
): Promise<SubscriptionOverview> {
  const payload = store || (await getStore())
  const entitlement = await getEntitlement(shop, payload)
  const subscription =
    entitlement.subscription ||
    (
      await payload.find({
        collection: 'subscriptions',
        depth: 1,
        limit: 1,
        sort: '-endsAt',
        overrideAccess: true,
        where: { shop: { equals: shop } },
      })
    ).docs[0] ||
    null
  const plan =
    subscription?.plan && typeof subscription.plan === 'object' ? subscription.plan : null
  return {
    state: subscriptionState(subscription, Boolean(plan) && plan?.active !== false),
    ...(subscription
      ? { startsAt: subscription.startsAt, endsAt: subscription.endsAt, planName: plan?.name }
      : {}),
  }
}

export async function requireFeature(
  shop: string | number,
  feature?: 'whatsappEnabled' | 'reportsEnabled',
  store?: MySQLStore,
) {
  const entitlement = await getEntitlement(shop, store)
  if (!entitlement.subscription || !entitlement.plan)
    throw new ApiError(
      402,
      'SUBSCRIPTION_REQUIRED',
      'Your plan has expired or is not activated. Please contact support to renew. Your records remain available.',
    )
  if (feature && !entitlement.plan[feature])
    throw new ApiError(403, 'PLAN_LIMIT', 'This feature is not included in your plan.')
  return entitlement
}

export async function usageSummary(shop: string | number, since?: string, store?: MySQLStore) {
  const payload = store || (await getStore())
  let page = 1
  let aiRequests = 0,
    voiceSeconds = 0,
    whatsapp = 0,
    failures = 0
  do {
    const events = await payload.find({
      collection: 'usage-events',
      depth: 0,
      limit: 100,
      page,
      overrideAccess: true,
      where: {
        and: [
          { shop: { equals: shop } },
          ...(since ? [{ createdAt: { greater_than_equal: since } }] : []),
        ],
      },
    })
    for (const event of events.docs) {
      if (!event.success) failures++
      if (event.capability === 'llm') aiRequests += event.units
      else if (event.capability === 'whatsapp') whatsapp += event.units
      else voiceSeconds += event.units
    }
    if (!events.hasNextPage) break
    page++
  } while (true)
  return { aiRequests, voiceMinutes: voiceSeconds / 60, whatsapp, failures }
}

export async function trackService<T>(
  shop: Shop['id'],
  capability: 'llm' | 'stt' | 'tts' | 'whatsapp',
  provider: string,
  units: number,
  run: () => Promise<T>,
  base?: MySQLStore,
) {
  const payload = base || (await getStore())
  const event = await payload.withShopLock(String(shop), async (tx) => {
    const { subscription, plan } = await requireFeature(
      shop,
      capability === 'whatsapp' ? 'whatsappEnabled' : undefined,
      tx,
    )
    const usage = await usageSummary(shop, subscription!.startsAt, tx)
    if (
      (capability === 'llm' && usage.aiRequests + units > plan!.aiRequests) ||
      ((capability === 'stt' || capability === 'tts') &&
        usage.voiceMinutes + units / 60 > plan!.voiceMinutes)
    ) {
      throw new ApiError(
        403,
        'USAGE_LIMIT',
        'Your included usage has been used. Upgrade your plan to continue.',
      )
    }
    return tx.create({
      collection: 'usage-events',
      data: { shop, capability, provider, units, success: false },
      overrideAccess: true,
    })
  })
  const started = Date.now()
  try {
    const result = await run()
    await payload.update({
      collection: 'usage-events',
      id: event.id,
      data: { success: true, latencyMs: Date.now() - started },
      overrideAccess: true,
    })
    return result
  } catch (error) {
    await payload.update({
      collection: 'usage-events',
      id: event.id,
      data: {
        errorCode: error instanceof ApiError ? error.code : 'PROVIDER_ERROR',
        latencyMs: Date.now() - started,
      },
      overrideAccess: true,
    })
    throw error
  }
}

export async function assignTrial(shop: Shop['id']) {
  const payload = await getStore()
  const plans = await payload.find({
    collection: 'plans',
    limit: 1,
    where: { and: [{ code: { equals: 'free-trial' } }, { active: { equals: true } }] },
    overrideAccess: true,
  })
  const plan = plans.docs[0]
  if (!plan) return
  const start = new Date()
  await payload.create({
    collection: 'subscriptions',
    data: {
      shop,
      plan: plan.id,
      status: 'trial',
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + plan.durationDays * 86400000).toISOString(),
      paymentStatus: 'waived',
      amountPaid: 0,
    },
    overrideAccess: true,
  })
}
