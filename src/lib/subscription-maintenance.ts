import 'server-only'
import { z } from 'zod'
import { getStore, type MySQLStore, type Actor, relationId } from './mysql/store'
import { ApiError } from './api-error'
const repairInput = z
  .object({
    subscriptionId: z.string().min(1),
    expectedEndsAt: z.iso.datetime(),
    expectedDurationDays: z.number().int().min(1).max(3660),
    reason: z.string().trim().min(10).max(180),
  })
  .strict()
/** Explicit admin maintenance only. Never called by entitlement reads or catalogue edits. */
export async function extendSubscriptionDuration(actor: Actor, input: unknown, base?: MySQLStore) {
  if (actor.collection !== 'superadmins' || actor.active === false)
    throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.')
  const request = repairInput.parse(input),
    store = base || (await getStore())
  const admin = await store.findByID({
    collection: 'superadmins',
    id: actor.id,
    user: actor,
    overrideAccess: true,
    depth: 0,
  })
  if (!admin.active)
    throw new ApiError(403, 'FORBIDDEN', 'Active administrator access is required.')
  const original = await store.findByID({
    collection: 'subscriptions',
    id: request.subscriptionId,
    user: actor,
    overrideAccess: false,
    depth: 0,
  })
  return store.withShopLock(relationId(original.shop)!, async (tx) => {
    const current = await tx.findByID({
      collection: 'subscriptions',
      id: original.id,
      user: actor,
      overrideAccess: false,
      depth: 0,
    })
    const plan = await tx.findByID({
      collection: 'plans',
      id: relationId(current.plan)!,
      user: actor,
      overrideAccess: false,
      depth: 0,
    })
    if (
      !plan.active ||
      !['active', 'trial'].includes(current.status) ||
      !['paid', 'waived'].includes(current.paymentStatus)
    )
      throw new ApiError(
        409,
        'SUBSCRIPTION_NOT_ELIGIBLE',
        'Only an active/trial paid or waived assignment can be corrected.',
      )
    if (plan.durationDays !== request.expectedDurationDays)
      throw new ApiError(
        409,
        'PLAN_CHANGED',
        'The plan duration changed. Review the proposal again.',
      )
    const starts = Date.parse(current.startsAt),
      ends = Date.parse(current.endsAt),
      candidate = starts + plan.durationDays * 86400000
    if (ends >= candidate) return { changed: false, subscription: current }
    if (ends !== Date.parse(request.expectedEndsAt))
      throw new ApiError(
        409,
        'SUBSCRIPTION_CHANGED',
        'The subscription changed. Review the proposal again.',
      )
    if (starts > Date.now() || candidate <= Date.now())
      throw new ApiError(
        409,
        'RENEWAL_REQUIRED',
        'A new activation is required; this duration correction would not provide current access.',
      )
    const subscription = await tx.update({
      collection: 'subscriptions',
      id: current.id,
      data: { endsAt: new Date(candidate).toISOString() },
      user: actor,
      overrideAccess: false,
    })
    await tx.create({
      collection: 'platform-audit-logs',
      overrideAccess: true,
      data: {
        actor: String(admin.id),
        shop: relationId(current.shop),
        action: 'subscription.duration.corrected',
        resourceId: current.id,
        metadata: {
          source: 'explicit-local-administrator-maintenance',
          reason: request.reason,
          oldEndsAt: current.endsAt,
          newEndsAt: subscription.endsAt,
          startsAt: current.startsAt,
          plan: plan.id,
          durationDays: plan.durationDays,
          usageWindowPreserved: true,
        },
      },
    })
    return { changed: true, subscription }
  })
}
