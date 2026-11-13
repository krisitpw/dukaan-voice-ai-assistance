import { z } from 'zod'
import { getStore } from '@/lib/mysql/store'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { getUserShopId } from '@/collections/access'
import { assertSameOrigin } from '@/lib/platform'
export async function GET() {
  try {
    const user = await requireAppUser()
    return Response.json(
      {
        ok: true,
        shop: await (
          await getStore()
        ).findByID({
          collection: 'shops',
          id: getUserShopId(user)!,
          user,
          overrideAccess: false,
          depth: 0,
        }),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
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
        name: z.string().trim().min(1).max(160),
        phone: z.string().trim().min(7).max(20),
        address: z.string().max(500).optional(),
        gstin: z.string().trim().max(20).optional(),
        invoicePrefix: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9-]{1,12}$/),
      })
      .strict()
      .parse(await readJson(request))
    const shop = await (
      await getStore()
    ).update({ collection: 'shops', id: getUserShopId(user)!, data, user, overrideAccess: false })
    return Response.json({ ok: true, shop })
  } catch (error) {
    return errorResponse(error)
  }
}
