import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { customerPhone } from './customer-phone'
import { ApiError } from './api-error'
import { getStore, type MySQLStore } from './mysql/store'
import { getPool } from './mysql/database'
import { resolveCredential } from './provider-credentials'
import { requireFeature, trackService } from './subscriptions'
import { activeProvider } from './provider-manager'
import { whatsappConfiguration, whatsappReadiness, graphVersion } from './whatsapp'
import { invoicePDF } from './invoice-pdf'
import { shopOf, type VoiceUser } from './voice/repository'
import { money } from './shop-utils'

let schemaReady: Promise<void> | undefined
async function ensureDeliverySchema() {
  schemaReady ||= getPool()
    .query('SELECT id FROM dukaan_invoice_deliveries LIMIT 0')
    .then(() => undefined)
    .catch((error) => {
      schemaReady = undefined
      if (error.code === 'ER_NO_SUCH_TABLE')
        throw new ApiError(
          503,
          'DELIVERY_SCHEMA_REQUIRED',
          'Apply the invoice delivery database migration before using this feature. Other shop operations remain available.',
        )
      throw error
    })
  return schemaReady
}
export const deliveryRequest = z
  .object({ billId: z.string().min(1).max(128), requestId: z.uuid() })
  .strict()
export const deliveryConfirmation = z
  .object({ deliveryId: z.uuid(), confirmation: z.literal('send invoice') })
  .strict()
export function validateInvoiceRecipient(bill: any, customer: any) {
  const linked = typeof bill.customer === 'object' ? bill.customer?.id : bill.customer
  if (!linked || linked !== customer.id)
    throw new ApiError(
      422,
      'RECIPIENT_MISMATCH',
      'The recipient must be the customer linked to this invoice.',
    )
  if (bill.paymentStatus === 'cancelled')
    throw new ApiError(409, 'BILL_CANCELLED', 'A cancelled invoice cannot be sent.')
  if (!customer.whatsappOptIn)
    throw new ApiError(
      422,
      'OPT_IN_REQUIRED',
      'The linked customer must opt in to WhatsApp before sending.',
    )
  const phone = customerPhone(String(customer.phone || ''))
  if (!/^\+[1-9]\d{7,14}$/.test(phone))
    throw new ApiError(
      422,
      'INVALID_PHONE',
      'Use an international customer phone number, for example +91 followed by the mobile number.',
    )
  return phone
}
async function records(user: VoiceUser, billId: string, store: MySQLStore) {
  const bill = await store.findByID({
    collection: 'bills',
    id: billId,
    user,
    overrideAccess: false,
    depth: 0,
  })
  const customerId = typeof bill.customer === 'object' ? bill.customer?.id : bill.customer
  if (!customerId)
    throw new ApiError(
      422,
      'CUSTOMER_REQUIRED',
      'Link a consenting customer to the saved invoice first.',
    )
  const customer = await store.findByID({
    collection: 'customers',
    id: customerId,
    user,
    overrideAccess: false,
    depth: 0,
  })
  const phone = validateInvoiceRecipient(bill, customer)
  const hash = createHash('sha256')
    .update(
      JSON.stringify([
        bill.id,
        bill.updatedAt,
        bill.total,
        bill.paymentStatus,
        customer.id,
        customer.updatedAt,
        phone,
        customer.whatsappOptIn,
      ]),
    )
    .digest('hex')
  return { bill, customer, phone, hash }
}
async function readiness(user: VoiceUser, store: MySQLStore) {
  await requireFeature(shopOf(user), 'whatsappEnabled', store)
  await activeProvider('whatsapp')
  const ready = await whatsappReadiness()
  if (!ready.configured || !ready.webhookConfigured)
    throw new ApiError(
      503,
      'WHATSAPP_NOT_READY',
      'Configure WhatsApp account credentials and a verified webhook before invoice delivery.',
    )
}
function preview(value: Awaited<ReturnType<typeof records>>, id: string, status: string) {
  return {
    ok: true,
    deliveryId: id,
    status,
    billId: value.bill.id,
    invoiceNumber: value.bill.invoiceNumber,
    customerName: value.customer.name,
    recipient: value.phone,
    total: value.bill.total,
    message: `Invoice ${value.bill.invoiceNumber}: ${money(Number(value.bill.total))}.`,
    confirmationRequired: status === 'draft',
  }
}
export async function prepareInvoiceDelivery(user: VoiceUser, input: unknown) {
  await ensureDeliverySchema()
  const body = deliveryRequest.parse(input),
    store = await getStore()
  await readiness(user, store)
  return store.withShopLock(shopOf(user), async (tx) => {
    const value = await records(user, body.billId, tx),
      cx = tx.getTransactionConnection()
    const [previous] = await cx.query<any[]>(
      'SELECT * FROM dukaan_invoice_deliveries WHERE shop=? AND userId=? AND requestId=? FOR UPDATE',
      [shopOf(user), user.id, body.requestId],
    )
    if (previous[0]) {
      if (previous[0].bill !== body.billId)
        throw new ApiError(
          409,
          'REQUEST_CHANGED',
          'This request already belongs to another invoice.',
        )
      return preview(value, previous[0].id, previous[0].status)
    }
    await assertNoUnresolvedDelivery(cx, shopOf(user), body.billId)
    const id = randomUUID()
    await cx.execute(
      "INSERT INTO dukaan_invoice_deliveries (id,shop,userId,bill,customer,requestId,snapshotHash,status,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,'draft',DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
      [id, shopOf(user), user.id, body.billId, value.customer.id, body.requestId, value.hash],
    )
    return preview(value, id, 'draft')
  })
}
async function assertNoUnresolvedDelivery(
  cx: ReturnType<MySQLStore['getTransactionConnection']>,
  shop: string,
  bill: string,
) {
  const [pending] = await cx.query<any[]>(
    "SELECT id FROM dukaan_invoice_deliveries WHERE shop=? AND bill=? AND status IN ('sending','uncertain') LIMIT 1",
    [shop, bill],
  )
  if (pending.length)
    throw new ApiError(
      409,
      'DELIVERY_UNRESOLVED',
      'A previous delivery is still sending or has an uncertain outcome. Check its status and Meta before preparing another send.',
    )
}
export async function sendInvoiceDocument(
  phone: string,
  pdf: Uint8Array,
  filename: string,
  caption: string,
  transport: typeof fetch = fetch,
  onMessageAttempt: () => void = () => {},
) {
  const { token, phoneId } = await whatsappConfiguration()
  const media = new FormData()
  media.set('messaging_product', 'whatsapp')
  media.set('type', 'application/pdf')
  media.set('file', new Blob([Buffer.from(pdf)], { type: 'application/pdf' }), filename)
  const upload = await transport(
    `https://graph.facebook.com/${graphVersion()}/${encodeURIComponent(phoneId)}/media`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: media,
      signal: AbortSignal.timeout(20000),
    },
  )
  if (!upload.ok)
    throw await metaRejection(
      upload,
      502,
      'MEDIA_REJECTED',
      `Meta rejected the invoice upload (${upload.status}).`,
    )
  const uploaded = await upload.json()
  if (typeof uploaded.id !== 'string' || !uploaded.id)
    throw new ApiError(502, 'MEDIA_REJECTED', 'Meta returned no document identifier.')
  onMessageAttempt()
  const response = await transport(
    `https://graph.facebook.com/${graphVersion()}/${encodeURIComponent(phoneId)}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone.slice(1),
        type: 'document',
        document: { id: uploaded.id, filename, caption },
      }),
      signal: AbortSignal.timeout(20000),
    },
  )
  if (!response.ok)
    throw await metaRejection(
      response,
      502,
      'WHATSAPP_REJECTED',
      `Meta rejected delivery (${response.status}). Check the customer-service window or approved template requirements.`,
    )
  const sent = await response.json(),
    id = sent.messages?.[0]?.id
  if (typeof id !== 'string' || !id || id.length > 255)
    throw new ApiError(
      502,
      'SEND_UNCERTAIN',
      'Meta did not return a message identifier. Do not automatically retry.',
    )
  return { id, phoneId }
}
/** Keep only Meta's numeric error code; upstream text may contain private data. */
async function metaRejection(response: Response, status: number, code: string, message: string) {
  const body = await response.json().catch(() => null)
  const metaCode = body?.error?.code
  return new ApiError(
    status,
    code,
    message,
    Number.isSafeInteger(metaCode) && metaCode >= 0 ? { metaCode: String(metaCode) } : undefined,
  )
}
export async function confirmInvoiceDelivery(user: VoiceUser, input: unknown) {
  const body = deliveryConfirmation.parse(input),
    store = await getStore()
  await ensureDeliverySchema()
  await readiness(user, store)
  const claimed = await store.withShopLock(shopOf(user), async (tx) => {
    const cx = tx.getTransactionConnection()
    const [rows] = await cx.query<any[]>(
      'SELECT * FROM dukaan_invoice_deliveries WHERE id=? AND shop=? AND userId=? FOR UPDATE',
      [body.deliveryId, shopOf(user), user.id],
    )
    const row = rows[0]
    if (!row) throw new ApiError(404, 'DELIVERY_NOT_FOUND', 'Invoice delivery not found.')
    if (row.status !== 'draft')
      return { replayed: true as const, status: row.status, deliveryId: row.id }
    if (new Date(row.expiresAt).getTime() < Date.now())
      throw new ApiError(410, 'DELIVERY_EXPIRED', 'Review a fresh invoice delivery before sending.')
    await assertNoUnresolvedDelivery(cx, shopOf(user), row.bill)
    const value = await records(user, row.bill, tx)
    if (value.hash !== row.snapshotHash)
      throw new ApiError(
        409,
        'DELIVERY_CHANGED',
        'The invoice, recipient or consent changed. Review a fresh delivery.',
      )
    await cx.execute(
      "UPDATE dukaan_invoice_deliveries SET status='sending',updatedAt=UTC_TIMESTAMP(3) WHERE id=?",
      [row.id],
    )
    return { replayed: false as const, row, value }
  })
  if (claimed.replayed)
    return {
      ok: true,
      ...claimed,
      message: 'This request was already processed. A second message was not sent.',
    }
  const { row, value } = claimed
  let acceptedMessageId: string | undefined
  let messageAttempted = false
  try {
    const shop = await store.findByID({
      collection: 'shops',
      id: shopOf(user),
      user,
      overrideAccess: false,
      depth: 0,
    })
    const pdf = await invoicePDF(value.bill, shop)
    const result = await trackService(shopOf(user), 'whatsapp', 'whatsapp', 1, async () => {
      const result = await sendInvoiceDocument(
        value.phone,
        pdf,
        `${value.bill.invoiceNumber}.pdf`,
        `Invoice ${value.bill.invoiceNumber}: ${money(Number(value.bill.total))}.`,
        undefined,
        () => {
          messageAttempted = true
        },
      )
      acceptedMessageId = result.id
      return result
    })
    await store.withShopLock(shopOf(user), async (tx) => {
      const cx = tx.getTransactionConnection()
      await cx.execute(
        "INSERT INTO dukaan_whatsapp_messages (id,shop,providerMessageId,phoneNumberId,status,createdAt,updatedAt) VALUES (?,?,?,?,'accepted',UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
        [randomUUID(), shopOf(user), result.id, result.phoneId],
      )
      await cx.execute(
        'UPDATE dukaan_whatsapp_messages m JOIN dukaan_whatsapp_receipts r ON r.providerMessageId=m.providerMessageId AND r.phoneNumberId=m.phoneNumberId SET m.status=r.status,m.errorCode=r.errorCode WHERE m.providerMessageId=?',
        [result.id],
      )
      await cx.execute(
        "UPDATE dukaan_invoice_deliveries SET status='accepted',providerMessageId=?,updatedAt=UTC_TIMESTAMP(3) WHERE id=? AND shop=?",
        [result.id, row.id, shopOf(user)],
      )
      await tx.create({
        collection: 'audit-logs',
        overrideAccess: true,
        data: {
          shop: shopOf(user),
          actor: user.id,
          action: 'invoice.whatsapp.accepted',
          resource: 'bills',
          resourceId: row.bill,
          metadata: { deliveryId: row.id },
        },
      })
    })
    return {
      ok: true,
      deliveryId: row.id,
      status: 'accepted',
      messageId: result.id,
      message: 'Meta accepted the invoice. Delivery is confirmed only by verified webhook events.',
    }
  } catch (error) {
    const definite =
      !messageAttempted ||
      (error instanceof ApiError && ['MEDIA_REJECTED', 'WHATSAPP_REJECTED'].includes(error.code))
    await getPool().execute(
      'UPDATE dukaan_invoice_deliveries SET status=?,errorCode=?,providerMessageId=COALESCE(?,providerMessageId),updatedAt=UTC_TIMESTAMP(3) WHERE id=? AND shop=?',
      [
        definite ? 'failed' : 'uncertain',
        error instanceof ApiError
          ? (error.details as { metaCode?: string } | undefined)?.metaCode || error.code
          : 'SEND_UNCERTAIN',
        acceptedMessageId || null,
        row.id,
        shopOf(user),
      ],
    )
    throw new ApiError(
      502,
      definite ? 'DELIVERY_FAILED' : 'SEND_UNCERTAIN',
      definite
        ? error instanceof ApiError
          ? error.message
          : 'The invoice could not be prepared or uploaded. No message submission was attempted. Review and retry with a fresh request.'
        : 'Delivery outcome is uncertain. This request will not resend automatically; check Meta and delivery status first.',
      error instanceof ApiError ? error.details : undefined,
    )
  }
}
export async function invoiceDeliveryStatus(user: VoiceUser, id: string) {
  z.uuid().parse(id)
  await ensureDeliverySchema()
  const phoneId = await resolveCredential('whatsapp', 'WHATSAPP_PHONE_NUMBER_ID').catch((error) => {
    if (error instanceof ApiError && error.code === 'PROVIDER_NOT_CONFIGURED') return null
    throw error
  })
  const [rows] = await getPool().query<any[]>(
    `SELECT d.id,d.bill,COALESCE(m.status,r.status,CASE WHEN d.status='sending' AND d.updatedAt<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 2 MINUTE) THEN 'uncertain' ELSE d.status END) AS status,CASE WHEN m.status IS NOT NULL THEN m.errorCode WHEN r.status IS NOT NULL THEN r.errorCode ELSE d.errorCode END AS errorCode,d.updatedAt FROM dukaan_invoice_deliveries d LEFT JOIN dukaan_whatsapp_messages m ON m.providerMessageId=d.providerMessageId AND m.shop=d.shop LEFT JOIN dukaan_whatsapp_receipts r ON r.providerMessageId=d.providerMessageId AND r.phoneNumberId=COALESCE(m.phoneNumberId,?) WHERE d.id=? AND d.shop=? AND d.userId=?`,
    [phoneId, id, shopOf(user), user.id],
  )
  if (!rows[0]) throw new ApiError(404, 'DELIVERY_NOT_FOUND', 'Invoice delivery not found.')
  return { ok: true, ...rows[0] }
}
