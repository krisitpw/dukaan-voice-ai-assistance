import { errorResponse, requireAppUser } from '@/lib/app-auth'
import { whatsappReadiness } from '@/lib/whatsapp'
import { getPool } from '@/lib/mysql/database'
import { getStore } from '@/lib/mysql/store'
import { getEntitlement } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
export async function GET() {
  try {
    const user = await requireAppUser()
    const enabled = await (
      await getStore()
    ).count({
      collection: 'platform-integrations',
      where: {
        provider: { equals: 'whatsapp' },
        capability: { equals: 'whatsapp' },
        enabled: { equals: true },
        isDefault: { equals: true },
      },
      overrideAccess: true,
    })
    const entitlement = await getEntitlement(getUserShopId(user)!)
    const [rows] = await getPool().query(
      'SELECT providerMessageId,status,errorCode,createdAt,updatedAt FROM dukaan_whatsapp_messages WHERE shop=? ORDER BY createdAt DESC LIMIT 20',
      [getUserShopId(user)],
    )
    return Response.json(
      {
        ok: true,
        ...(await whatsappReadiness()),
        messages: rows,
        enabled: enabled.totalDocs > 0,
        planAllowed: entitlement.plan?.whatsappEnabled === true,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
