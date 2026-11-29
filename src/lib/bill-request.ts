import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { getStore, type MySQLStore } from './mysql/store'
import { billDraftSchema } from './bill-customer-fields'
import { schemas } from './mysql/schema'
import { resolveBillCustomer } from './bill-customer'
import { writeAudit } from './audit'
import { ApiError } from './api-error'
import type { VoiceUser } from './voice/repository'
import { shopOf } from './voice/repository'
import type { RowDataPacket } from 'mysql2/promise'

/** Durable retries use existing immutable audit metadata under the existing shop lock. */
export async function saveBillRequest(
  user: VoiceUser,
  input: unknown,
  rawRequestId?: unknown,
  request?: Request,
  base?: MySQLStore,
) {
  const requestId = z.uuid().optional().parse(rawRequestId)
  const data = billDraftSchema
    .extend({ invoiceNumber: schemas.bills.shape.invoiceNumber.optional() })
    .parse(input)
  const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex')
  return (base || (await getStore())).withShopLock(shopOf(user), async (tx) => {
    const cx = tx.getTransactionConnection()
    let doc,
      replayed = false
    if (requestId) {
      const [prior] = await cx.query<RowDataPacket[]>(
        "SELECT resourceId,metadata FROM dukaan_audit_logs WHERE shop=? AND actor=? AND resource='bills' AND action='create' AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.billRequestId'))=? LIMIT 1",
        [shopOf(user), user.id, requestId],
      )
      if (prior[0]) {
        const metadata =
          typeof prior[0].metadata === 'string' ? JSON.parse(prior[0].metadata) : prior[0].metadata
        if (metadata.billRequestHash !== hash)
          throw new ApiError(
            409,
            'BILL_REQUEST_CHANGED',
            'This save request already belongs to different bill details. Review the bill before saving again.',
          )
        doc = await tx.findByID({
          collection: 'bills',
          id: prior[0].resourceId,
          user,
          overrideAccess: false,
          depth: 0,
        })
        replayed = true
      }
    }
    if (!doc) {
      const resolved = await resolveBillCustomer(tx, user, data)
      doc = await tx.create({ collection: 'bills', data: resolved, user, overrideAccess: false })
      await writeAudit({
        store: tx,
        user,
        action: 'create',
        resource: 'bills',
        resourceId: doc.id,
        request,
        ...(requestId ? { metadata: { billRequestId: requestId, billRequestHash: hash } } : {}),
      })
    }
    const customerId = typeof doc.customer === 'object' ? doc.customer?.id : doc.customer
    const customer = customerId
      ? await tx.findByID({
          collection: 'customers',
          id: customerId,
          user,
          overrideAccess: false,
          depth: 0,
        })
      : null
    return { doc, customer, replayed }
  })
}
