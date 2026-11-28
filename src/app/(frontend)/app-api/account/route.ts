import { getStore } from '@/lib/mysql/store'
import { z } from 'zod'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { getUserShopId } from '@/collections/access'
import { getEntitlement, getSubscriptionOverview, usageSummary } from '@/lib/subscriptions'
import { assertSameOrigin } from '@/lib/platform'

export async function GET() {
  try {
    const user = await requireAppUser()
    const shopId = getUserShopId(user)!
    const payload = await getStore()
    const [shop, entitlement, plans, subscriptionOverview] = await Promise.all([
      payload.findByID({ collection: 'shops', id: shopId, user, overrideAccess: false, depth: 0 }),
      getEntitlement(shopId),
      payload.find({
        collection: 'plans',
        where: { active: { equals: true } },
        limit: 20,
        sort: 'price',
        overrideAccess: false,
      }),
      getSubscriptionOverview(shopId),
    ])
    const usage = await usageSummary(
      shopId,
      entitlement.subscription?.startsAt || subscriptionOverview.startsAt,
    )
    return Response.json(
      {
        ok: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          language: user.language,
          role: user.role,
          phone: user.phone,
          phoneLinked: Boolean(user.firebaseUid),
        },
        shop,
        ...entitlement,
        subscriptionOverview,
        plans: plans.docs,
        usage,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    const data = z
      .object({
        name: z.string().trim().min(1).max(120),
        language: z.enum(['hi', 'hinglish', 'en']),
      })
      .strict()
      .parse(await readJson(request))
    const payload = await getStore()
    await payload.update({ collection: 'users', id: user.id, data, user, overrideAccess: false })
    return Response.json({ ok: true })
  } catch (error) {
    return errorResponse(error)
  }
}
