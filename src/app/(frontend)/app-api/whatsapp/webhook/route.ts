import { resolveCredential } from '@/lib/provider-credentials'
import { validWebhookSignature, validVerifyToken } from '@/lib/whatsapp'
import { getPool } from '@/lib/mysql/database'
import { ApiError, errorResponse } from '@/lib/app-auth'
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    const token = await resolveCredential('whatsapp', 'WHATSAPP_WEBHOOK_VERIFY_TOKEN')
    if (
      params.get('hub.mode') !== 'subscribe' ||
      !params.get('hub.challenge') ||
      !validVerifyToken(params.get('hub.verify_token') || '', token)
    )
      return new Response('Verification failed', { status: 403 })
    return new Response(params.get('hub.challenge'), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    if (Number(request.headers.get('content-length') || 0) > 1048576)
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Webhook body is too large.')
    const raw = await request.text()
    if (Buffer.byteLength(raw) > 1048576)
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Webhook body is too large.')
    const secret = await resolveCredential('whatsapp', 'WHATSAPP_APP_SECRET')
    if (!validWebhookSignature(raw, request.headers.get('x-hub-signature-256'), secret))
      throw new ApiError(401, 'INVALID_SIGNATURE', 'Webhook signature is invalid.')
    let body: any
    try {
      body = JSON.parse(raw)
    } catch {
      throw new ApiError(400, 'INVALID_JSON', 'Invalid webhook JSON.')
    }
    if (
      !body ||
      typeof body !== 'object' ||
      body.object !== 'whatsapp_business_account' ||
      !Array.isArray(body.entry)
    )
      throw new ApiError(422, 'INVALID_WEBHOOK', 'Invalid WhatsApp webhook.')
    const phoneId = await resolveCredential('whatsapp', 'WHATSAPP_PHONE_NUMBER_ID')
    let received = 0
    for (const entry of body.entry)
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
        if (change?.value?.metadata?.phone_number_id !== phoneId) continue
        for (const event of Array.isArray(change.value.statuses) ? change.value.statuses : []) {
          if (
            typeof event.id !== 'string' ||
            !['sent', 'delivered', 'read', 'failed'].includes(event.status)
          )
            continue
          const ranks: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 1 }
          await getPool().execute(
            "UPDATE dukaan_whatsapp_messages SET status=?,errorCode=?,updatedAt=UTC_TIMESTAMP(3) WHERE providerMessageId=? AND phoneNumberId=? AND CASE status WHEN 'accepted' THEN 0 WHEN 'sent' THEN 1 WHEN 'failed' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 ELSE 0 END <= ?",
            [
              event.status,
              typeof event.errors?.[0]?.code === 'number'
                ? String(event.errors[0].code).slice(0, 32)
                : null,
              event.id,
              phoneId,
              ranks[event.status],
            ],
          )
          received++
        }
      }
    return Response.json({ ok: true, received })
  } catch (error) {
    return errorResponse(error)
  }
}
