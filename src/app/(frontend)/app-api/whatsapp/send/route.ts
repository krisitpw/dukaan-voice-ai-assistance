import { randomUUID } from 'node:crypto'
import { errorResponse, readJson, requireAppUser, ApiError } from '@/lib/app-auth'
import { assertSameOrigin } from '@/lib/platform'
import { getStore } from '@/lib/mysql/store'
import { getPool } from '@/lib/mysql/database'
import { whatsappConfiguration, graphVersion, whatsappMessageSchema } from '@/lib/whatsapp'
import { enforceRateLimit } from '@/lib/rate-limit'
import { activeProvider } from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      shop = getUserShopId(user)!
    enforceRateLimit(`whatsapp:${user.id}`, 20)
    await activeProvider('whatsapp')
    const body = whatsappMessageSchema.parse(await readJson(request))
    const customer = await (
      await getStore()
    ).findByID({
      collection: 'customers',
      id: body.customer,
      user,
      overrideAccess: false,
      depth: 0,
    })
    if (!customer.whatsappOptIn)
      throw new ApiError(
        422,
        'OPT_IN_REQUIRED',
        'Ask the customer for WhatsApp consent and enable their opt-in before sending.',
      )
    const to = customer.phone.replace(/\D/g, '')
    if (!/^\d{8,15}$/.test(to))
      throw new ApiError(
        422,
        'INVALID_PHONE',
        'Update this customer with a valid phone number including country code.',
      )
    const { token, phoneId } = await whatsappConfiguration()
    const messageId = await trackService(shop, 'whatsapp', 'whatsapp', 1, async () => {
      const response = await fetch(
        `https://graph.facebook.com/${graphVersion()}/${phoneId}/messages`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { preview_url: false, body: body.message },
          }),
          signal: AbortSignal.timeout(20000),
        },
      )
      if (!response.ok)
        throw new ApiError(
          502,
          'WHATSAPP_ERROR',
          `WhatsApp rejected the message (${response.status}). Check the recipient, permissions and customer-service window.`,
        )
      const data = await response.json(),
        id = data.messages?.[0]?.id
      if (typeof id !== 'string' || !id || id.length > 255)
        throw new ApiError(502, 'WHATSAPP_ERROR', 'Meta did not return a message identifier.')
      await getPool().execute(
        "INSERT INTO dukaan_whatsapp_messages (id,shop,providerMessageId,phoneNumberId,status,createdAt,updatedAt) VALUES (?,?,?,?,'accepted',UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
        [randomUUID(), shop, id, phoneId],
      )
      return id
    })
    return Response.json({
      ok: true,
      messageId,
      status: 'accepted',
      message: 'Meta accepted the message. Delivery is confirmed separately by its webhook.',
    })
  } catch (error) {
    return errorResponse(error)
  }
}
