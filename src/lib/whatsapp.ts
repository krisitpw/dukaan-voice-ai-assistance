import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { resolveCredential, credentialStatus } from './provider-credentials'
import { ApiError } from './api-error'
export function graphVersion() {
  const version = process.env.WHATSAPP_GRAPH_API_VERSION || 'v27.0'
  if (!/^v\d+\.\d+$/.test(version))
    throw new ApiError(
      503,
      'WHATSAPP_NOT_CONFIGURED',
      'Configure a valid WhatsApp Graph API version.',
    )
  return version
}
export async function whatsappConfiguration() {
  return {
    token: await resolveCredential('whatsapp', 'WHATSAPP_ACCESS_TOKEN'),
    phoneId: await resolveCredential('whatsapp', 'WHATSAPP_PHONE_NUMBER_ID'),
  }
}
export async function whatsappReadiness() {
  const state = await credentialStatus('whatsapp'),
    has = (name: string) => state.fields.some((field) => field.name === name && field.configured)
  return {
    configured: state.configured,
    missing: state.missing,
    webhookConfigured: has('WHATSAPP_WEBHOOK_VERIFY_TOKEN') && has('WHATSAPP_APP_SECRET'),
  }
}
export function validWebhookSignature(raw: string, signature: string | null, secret: string) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(raw).digest(),
    actual = Buffer.from(signature.slice(7), 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
export function validVerifyToken(submitted: string, saved: string) {
  const a = Buffer.from(submitted),
    b = Buffer.from(saved)
  return a.length === b.length && timingSafeEqual(a, b)
}
export const whatsappMessageSchema = z
  .object({ customer: z.string().min(1).max(128), message: z.string().trim().min(1).max(4096) })
  .strict()
export async function verifyWhatsAppConnection() {
  const { token, phoneId } = await whatsappConfiguration()
  return checkWhatsAppAccount(token, phoneId)
}
export async function checkWhatsAppAccount(token: string, phoneId: string) {
  const response = await fetch(
    `https://graph.facebook.com/${graphVersion()}/${encodeURIComponent(phoneId)}?fields=id`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) },
  )
  if (!response.ok)
    throw new ApiError(
      422,
      'CONNECTION_FAILED',
      `Meta rejected the account check (${response.status}). Check the token, phone number ID and permissions.`,
    )
  const result = await response.json()
  if (String(result.id) !== phoneId)
    throw new ApiError(422, 'CONNECTION_FAILED', 'Meta returned a different phone number ID.')
  return {
    verification: 'credentials' as const,
    message:
      'WhatsApp account access verified. This does not send a message or verify webhook delivery.',
  }
}

export const whatsappStatusRank: Record<string, number> = {
  accepted: 0,
  sent: 1,
  failed: 2,
  delivered: 3,
  read: 4,
}
export function advanceWhatsAppStatus(current: string, next: string) {
  return Object.hasOwn(whatsappStatusRank, next) &&
    whatsappStatusRank[next] >= (whatsappStatusRank[current] ?? -1)
    ? next
    : current
}
export async function recordWhatsAppReceipt(
  messageId: string,
  phoneId: string,
  status: string,
  errorCode: string | null,
) {
  if (!['sent', 'delivered', 'read', 'failed'].includes(status)) return
  const { getPool } = await import('./mysql/database')
  const db = getPool(),
    rank = whatsappStatusRank[status]
  const order =
    "CASE status WHEN 'accepted' THEN 0 WHEN 'sent' THEN 1 WHEN 'failed' THEN 2 WHEN 'delivered' THEN 3 WHEN 'read' THEN 4 ELSE -1 END"
  await db.execute(
    `INSERT INTO dukaan_whatsapp_receipts (providerMessageId,phoneNumberId,status,errorCode,updatedAt) VALUES (?,?,?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE errorCode=IF(${order}<=?,VALUES(errorCode),errorCode),status=IF(${order}<=?,VALUES(status),status),updatedAt=UTC_TIMESTAMP(3)`,
    [messageId, phoneId, status, errorCode, rank, rank],
  )
  await db.execute(
    `UPDATE dukaan_whatsapp_messages SET status=?,errorCode=?,updatedAt=UTC_TIMESTAMP(3) WHERE providerMessageId=? AND phoneNumberId=? AND ${order}<=?`,
    [status, errorCode, messageId, phoneId, rank],
  )
}
