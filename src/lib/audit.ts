import { createHash } from 'crypto'
import { getStore, type MySQLStore } from '@/lib/mysql/store'
import { getUserShopId } from '@/collections/access'

export async function writeAudit({
  user,
  action,
  resource,
  resourceId,
  request,
  metadata,
  store,
}: {
  user: {
    id: string | number
    shop?: string | number | { id: string | number } | null
    collection?: string
  }
  action: string
  resource: string
  resourceId?: string | number
  request?: Request
  store?: MySQLStore
  metadata?: Record<string, unknown>
}) {
  const shop = getUserShopId(user)
  if (!shop) return
  const forwarded = request?.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown'
  const ipHash = createHash('sha256')
    .update(`${forwarded}:${process.env.AUDIT_HASH_SALT || 'dukaan-runtime'}`)
    .digest('hex')
  const payload = store || (await getStore())
  await payload.create({
    collection: 'audit-logs',
    data: {
      shop: String(shop),
      actor: String(user.id),
      action,
      resource,
      resourceId: resourceId ? String(resourceId) : undefined,
      metadata,
      ipHash,
    },
    overrideAccess: true,
  })
}
