import { getStore } from '@/lib/mysql/store'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { shopOf } from '@/lib/voice/repository'
import { writeAudit } from '@/lib/audit'
import { enforceRateLimit } from '@/lib/rate-limit'

const resources = {
  products: [
    'name',
    'sku',
    'category',
    'unit',
    'salePrice',
    'purchasePrice',
    'stock',
    'lowStockAt',
    'barcode',
    'active',
  ],
  customers: ['name', 'phone', 'address', 'openingBalance', 'notes', 'whatsappOptIn'],
  bills: [
    'customer',
    'customerName',
    'items',
    'discount',
    'paymentMethod',
    'paymentStatus',
    'notes',
  ],
  expenses: ['description', 'amount', 'category', 'expenseDate', 'paymentMethod', 'notes'],
  payments: ['customer', 'bill', 'amount', 'method', 'direction', 'reference', 'paidAt'],
} as const
type Resource = keyof typeof resources
const resolve = (value: string) => {
  if (!Object.hasOwn(resources, value)) throw new ApiError(404, 'NOT_FOUND', 'Unknown resource.')
  return value as Resource
}

export async function GET(
  _request: Request,
  context: RouteContext<'/app-api/data/[resource]/[id]'>,
) {
  try {
    const user = await requireAppUser()
    const { resource: raw, id } = await context.params
    const resource = resolve(raw)
    const payload = await getStore()
    const doc = await payload.findByID({ collection: resource, id, user, overrideAccess: false })
    return Response.json({ ok: true, doc })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH(
  request: Request,
  context: RouteContext<'/app-api/data/[resource]/[id]'>,
) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`write:${user.id}`, 60)
    const { resource: raw, id } = await context.params
    const resource = resolve(raw)
    const body = await readJson(request)
    const data = Object.fromEntries(
      resources[resource].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
    )
    const payload = await getStore()
    const doc = await payload.withShopLock(shopOf(user), async (tx) => {
      const saved = await tx.update({ collection: resource, id, data, user, overrideAccess: false })
      await writeAudit({
        store: tx,
        user,
        action: 'update',
        resource,
        resourceId: id,
        request,
        metadata: { fields: Object.keys(data) },
      })
      return saved
    })
    return Response.json({ ok: true, doc })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(
  request: Request,
  context: RouteContext<'/app-api/data/[resource]/[id]'>,
) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`write:${user.id}`, 60)
    const { resource: raw, id } = await context.params
    const resource = resolve(raw)
    if (resource === 'bills' || resource === 'payments')
      throw new ApiError(
        409,
        'IMMUTABLE_RECORD',
        'Financial records cannot be deleted. Cancel or refund them instead.',
      )
    const payload = await getStore()
    await payload.withShopLock(shopOf(user), async (tx) => {
      await tx.delete({ collection: resource, id, user, overrideAccess: false })
      await writeAudit({ store: tx, user, action: 'delete', resource, resourceId: id, request })
    })
    return Response.json({ ok: true })
  } catch (error) {
    return errorResponse(error)
  }
}
