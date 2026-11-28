import { getStore, type Where } from '@/lib/mysql/store'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { shopOf } from '@/lib/voice/repository'
import { writeAudit } from '@/lib/audit'
import { enforceRateLimit } from '@/lib/rate-limit'
import { resolveBillCustomer } from '@/lib/bill-customer'
import { billDraftSchema } from '@/lib/bill-customer-fields'
import { schemas } from '@/lib/mysql/schema'
import { customerPhonePrefixes } from '@/lib/customer-phone'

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
    'invoiceNumber',
    'customer',
    'customerName',
    'customerDetails',
    'items',
    'discount',
    'paymentMethod',
    'paymentStatus',
    'notes',
  ],
  expenses: ['description', 'amount', 'category', 'expenseDate', 'paymentMethod', 'notes'],
  payments: ['customer', 'bill', 'amount', 'method', 'direction', 'reference', 'paidAt'],
  'inventory-movements': ['product', 'quantity', 'type', 'bill', 'reason'],
} as const

type Resource = keyof typeof resources

function resourceFrom(value: string): Resource {
  if (!Object.hasOwn(resources, value)) throw new ApiError(404, 'NOT_FOUND', 'Unknown resource.')
  return value as Resource
}

function allowedData(resource: Resource, body: Record<string, unknown>) {
  return Object.fromEntries(
    resources[resource].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
  )
}

export async function GET(request: Request, context: RouteContext<'/app-api/data/[resource]'>) {
  try {
    const user = await requireAppUser()
    const { resource: raw } = await context.params
    const resource = resourceFrom(raw)
    const url = new URL(request.url)
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))
    const payload = await getStore()
    const filters: Where[] = []
    const search = (url.searchParams.get('search') || '').trim().slice(0, 180)
    if (search) {
      const fields =
        resource === 'products'
          ? ['name', 'sku', 'barcode']
          : resource === 'customers'
            ? ['name', 'phone']
            : resource === 'expenses'
              ? ['description']
              : resource === 'bills'
                ? ['invoiceNumber', 'customerName']
                : []
      if (fields.length)
        filters.push({
          or: [
            ...fields.map((field) => ({ [field]: { starts_with: search } })),
            ...(resource === 'customers'
              ? customerPhonePrefixes(search)
                  .filter((phone) => phone !== search)
                  .map((phone) => ({ phone: { starts_with: phone } }))
              : []),
          ],
        })
    }
    const status = url.searchParams.get('status')
    if (resource === 'bills' && status) {
      if (status === 'unpaid') filters.push({ paymentStatus: { in: ['partial', 'due'] } })
      else if (['paid', 'partial', 'due', 'cancelled'].includes(status))
        filters.push({ paymentStatus: { equals: status } })
    }
    const customer = url.searchParams.get('customer')
    if (customer && ['bills', 'payments'].includes(resource))
      filters.push({ customer: { equals: customer.slice(0, 128) } })
    if (resource === 'products' && url.searchParams.get('stock') === 'low')
      filters.push({ stock: { less_than_equal_field: 'lowStockAt' } })
    if (resource === 'products' && url.searchParams.get('stock') === 'out')
      filters.push({ stock: { equals: 0 } })
    if (resource === 'expenses' || resource === 'bills')
      for (const [key, op] of [
        ['from', 'greater_than_equal'],
        ['to', 'less_than_equal'],
      ] as const) {
        const value = url.searchParams.get(key)
        if (value) {
          if (!Number.isFinite(Date.parse(value)))
            throw new ApiError(422, 'INVALID_DATE', 'Choose a valid date range.')
          filters.push({
            [resource === 'expenses' ? 'expenseDate' : 'createdAt']: {
              [op]: new Date(value).toISOString(),
            },
          })
        }
      }
    const result = await payload.find({
      collection: resource,
      where: filters.length ? { and: filters } : undefined,
      page,
      limit,
      sort: url.searchParams.get('sort') || '-createdAt',
      user,
      overrideAccess: false,
    })
    return Response.json({ ok: true, ...result })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: Request, context: RouteContext<'/app-api/data/[resource]'>) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`write:${user.id}`, 60)
    const { resource: raw } = await context.params
    const resource = resourceFrom(raw)
    const body = await readJson(request)
    const data = allowedData(resource, body)
    if (!Object.keys(data).length)
      throw new ApiError(422, 'VALIDATION_ERROR', 'No supported fields were provided.')
    const payload = await getStore()
    const doc = await payload.withShopLock(shopOf(user), async (tx) => {
      const saved = await tx.create({
        collection: resource,
        data:
          resource === 'bills'
            ? await resolveBillCustomer(
                tx,
                user,
                billDraftSchema
                  .extend({ invoiceNumber: schemas.bills.shape.invoiceNumber.optional() })
                  .parse(data),
              )
            : data,
        user,
        overrideAccess: false,
      } as never)
      await writeAudit({
        store: tx,
        user,
        action: 'create',
        resource,
        resourceId: saved.id,
        request,
      })
      return saved
    })
    return Response.json({ ok: true, doc }, { status: 201 })
  } catch (error) {
    return errorResponse(error)
  }
}
