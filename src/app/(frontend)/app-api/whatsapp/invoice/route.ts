import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import {
  prepareInvoiceDelivery,
  confirmInvoiceDelivery,
  invoiceDeliveryStatus,
} from '@/lib/invoice-delivery'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function GET(request: Request) {
  try {
    const user = await requireAppUser()
    return privateJSON(
      await invoiceDeliveryStatus(user, new URL(request.url).searchParams.get('id') || ''),
    )
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`invoice-preview:${user.id}`, 20)
    return privateJSON(await prepareInvoiceDelivery(user, await readJson(request)))
  } catch (error) {
    return errorResponse(error)
  }
}
export async function PUT(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`invoice-send:${user.id}`, 10)
    return privateJSON(await confirmInvoiceDelivery(user, await readJson(request)))
  } catch (error) {
    return errorResponse(error)
  }
}
