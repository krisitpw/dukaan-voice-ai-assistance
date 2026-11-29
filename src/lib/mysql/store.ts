import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'
import type { Config } from '@/payload-types'
import { getPool, transaction } from './database'
import { ApiError } from '../api-error'
import { timed } from '../performance'
import { calculateBillAmounts, sumDecimalAmounts } from '../bill-calculations'
import {
  schemas,
  tables,
  tenantCollections,
  relationships,
  booleans,
  dates,
  computedFields,
  type Collection,
} from './schema'

export type Where = { and?: Where[]; or?: Where[]; [field: string]: unknown }
export type Actor = {
  id: string | number
  collection?: string
  active?: boolean | null
  role?: string | null
  shop?: string | number | { id: string | number } | null
  canReadBusinessRecords?: boolean | null
}
type Doc<C extends Collection> = Config['collections'][C]
type Data = Record<string, unknown>
type Options<C extends Collection> = {
  collection: C
  id?: string | number
  user?: Actor | null
  overrideAccess?: boolean
  where?: Where
  data?: Data
  depth?: number
  limit?: number
  page?: number
  pagination?: boolean
  sort?: string
  req?: unknown
}
const ownShop = (u?: Actor | null) =>
  u?.collection === 'users' && u.shop
    ? String(typeof u.shop === 'object' ? u.shop.id : u.shop)
    : null
const platform = (u?: Actor | null) => u?.collection === 'superadmins' && u.active !== false
export const relationId = (v: unknown): string | null =>
  typeof v === 'string' || typeof v === 'number'
    ? String(v)
    : v && typeof v === 'object' && 'id' in v
      ? relationId(v.id)
      : null
const round = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000
function collection(value: unknown): asserts value is Collection {
  if (typeof value !== 'string' || !Object.hasOwn(tables, value))
    throw new ApiError(404, 'NOT_FOUND', 'Unknown resource.')
}
function fields(c: Collection) {
  return new Set([
    'id',
    'shop',
    'createdAt',
    'updatedAt',
    ...Object.keys(schemas[c].shape).filter((k) => k !== 'items'),
    ...(computedFields[c] || []),
  ])
}
function quote(c: Collection, field: string) {
  if (!fields(c).has(field)) throw new ApiError(422, 'INVALID_FIELD', 'Unsupported field.')
  return `\`${field}\``
}
function parameter(field: string, value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (dates.has(field)) {
    const date = new Date(String(value))
    if (!Number.isFinite(date.getTime())) throw new ApiError(422, 'INVALID_DATE', 'Invalid date.')
    return date
  }
  if (field === 'metadata') return JSON.stringify(value)
  return value
}
function compile(c: Collection, where: Where | undefined, args: unknown[], level = 0): string {
  if (!where) return '1=1'
  if (level > 8 || Object.keys(where).length > 50)
    throw new ApiError(422, 'INVALID_FILTER', 'Filter is too complex.')
  const pieces: string[] = []
  for (const [field, criteria] of Object.entries(where)) {
    if (field === 'and' || field === 'or') {
      if (!Array.isArray(criteria) || !criteria.length)
        throw new ApiError(422, 'INVALID_FILTER', 'Invalid filter.')
      pieces.push(
        `(${criteria.map((w) => compile(c, w as Where, args, level + 1)).join(field === 'and' ? ' AND ' : ' OR ')})`,
      )
      continue
    }
    const column = quote(c, field)
    if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria))
      throw new ApiError(422, 'INVALID_FILTER', 'Invalid filter.')
    for (const [operator, value] of Object.entries(criteria)) {
      const ops: Record<string, string> = {
        equals: '=',
        not_equals: '<>',
        greater_than: '>',
        greater_than_equal: '>=',
        less_than: '<',
        less_than_equal: '<=',
      }
      if (operator === 'less_than_equal_field') {
        pieces.push(`${column} <= ${quote(c, String(value))}`)
      } else if (operator === 'in') {
        if (!Array.isArray(value) || !value.length || value.length > 100)
          throw new ApiError(422, 'INVALID_FILTER', 'Invalid values.')
        pieces.push(`${column} IN (${value.map(() => '?').join(',')})`)
        args.push(...value.map((v) => parameter(field, v)))
      } else if (operator === 'starts_with') {
        pieces.push(`${column} LIKE ?`)
        args.push(String(value).replace(/[\\%_]/g, '\\$&') + '%')
      } else if (operator === 'contains') {
        pieces.push(`LOCATE(?, ${column}) > 0`)
        args.push(String(value))
      } else if (ops[operator]) {
        pieces.push(
          value === null
            ? `${column} IS ${operator === 'not_equals' ? 'NOT ' : ''}NULL`
            : `${column} ${ops[operator]} ?`,
        )
        if (value !== null) args.push(parameter(field, value))
      } else throw new ApiError(422, 'INVALID_FILTER', 'Unsupported filter operator.')
    }
  }
  return pieces.length ? pieces.join(' AND ') : '1=1'
}
function scope<C extends Collection>(
  o: Options<C>,
  operation: 'read' | 'create' | 'update' | 'delete',
): Where | undefined {
  if (o.overrideAccess === true) return undefined
  const u = o.user,
    c = o.collection
  if (c === 'plans' && operation === 'read') return undefined
  if (!u || u.active === false)
    throw new ApiError(401, 'AUTH_REQUIRED', 'Please sign in to continue.')
  if (
    platform(u) &&
    [
      'users',
      'shops',
      'plans',
      'subscriptions',
      'platform-integrations',
      'platform-settings',
      'usage-events',
      'platform-audit-logs',
    ].includes(c)
  ) {
    if (
      operation === 'delete' ||
      (['users', 'shops', 'usage-events', 'platform-audit-logs'].includes(c) &&
        operation !== 'read')
    )
      throw new ApiError(403, 'FORBIDDEN', 'This operation requires a dedicated workflow.')
    return undefined
  }
  if (c === 'users' && u.collection === 'users' && (operation === 'read' || operation === 'update'))
    return { id: { equals: u.id } }
  const shop = ownShop(u)
  if (!shop) throw new ApiError(403, 'FORBIDDEN', 'Shop access is required.')
  if (c === 'shops' && (operation === 'read' || operation === 'update'))
    return { id: { equals: shop }, owner: { equals: u.id } }
  if (tenantCollections.has(c)) {
    if (operation === 'delete' && ['bills', 'payments', 'inventory-movements'].includes(c))
      throw new ApiError(409, 'IMMUTABLE_RECORD', 'Financial and stock history cannot be deleted.')
    if (operation === 'update' && ['payments', 'inventory-movements'].includes(c))
      throw new ApiError(
        409,
        'IMMUTABLE_RECORD',
        'Create a compensating record instead of editing history.',
      )
    return { shop: { equals: shop } }
  }
  if (['subscriptions', 'usage-events', 'audit-logs'].includes(c) && operation === 'read')
    return { shop: { equals: shop } }
  throw new ApiError(403, 'FORBIDDEN', 'Access is not permitted.')
}
function normalized(row: Data): Data {
  const result: Data = {}
  for (const [key, value] of Object.entries(row)) {
    result[key] =
      value instanceof Date
        ? value.toISOString()
        : booleans.has(key) && value !== null
          ? Boolean(value)
          : key === 'metadata' && typeof value === 'string'
            ? JSON.parse(value)
            : value
  }
  return result
}
function dbError(e: unknown): never {
  const code = (e as { code?: string })?.code
  if (
    [
      'ER_DATA_TOO_LONG',
      'ER_WARN_DATA_OUT_OF_RANGE',
      'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD',
    ].includes(code || '')
  )
    throw new ApiError(422, 'VALIDATION_ERROR', 'A submitted value is outside the supported range.')
  if (code === 'ER_DUP_ENTRY')
    throw new ApiError(409, 'DUPLICATE_RECORD', 'A record with this identifier already exists.')
  if (code === 'ER_ROW_IS_REFERENCED_2')
    throw new ApiError(409, 'RECORD_IN_USE', 'This record is referenced by existing history.')
  if (code === 'ER_NO_REFERENCED_ROW_2')
    throw new ApiError(422, 'INVALID_RELATION', 'A related record is missing.')
  throw e
}

export class MySQLStore {
  constructor(private connection?: PoolConnection) {}
  getTransactionConnection(): PoolConnection {
    if (!this.connection) throw new Error('An active transaction is required.')
    return this.connection
  }
  private get db(): Pool | PoolConnection {
    return this.connection || getPool()
  }
  async transaction<T>(run: (store: MySQLStore) => Promise<T>): Promise<T> {
    if (!this.connection) return transaction((cx) => run(new MySQLStore(cx)))
    const savepoint = `sp_${randomUUID().replaceAll('-', '')}`
    await this.connection.query(`SAVEPOINT ${savepoint}`)
    try {
      const result = await run(this)
      await this.connection.query(`RELEASE SAVEPOINT ${savepoint}`)
      return result
    } catch (error) {
      await this.connection.query(`ROLLBACK TO SAVEPOINT ${savepoint}`)
      await this.connection.query(`RELEASE SAVEPOINT ${savepoint}`)
      throw error
    }
  }
  private async rows(sql: string, args: unknown[] = []) {
    const [rows] = await timed('db', () => this.db.query<RowDataPacket[]>(sql, args))
    return rows as Data[]
  }
  private async write(sql: string, args: unknown[]) {
    try {
      await timed('db', () => this.db.query(sql, args))
    } catch (e) {
      dbError(e)
    }
  }
  private async hydrate<C extends Collection>(
    c: C,
    rows: Data[],
    depth: number,
    internal: boolean,
  ) {
    const docs = rows.map(normalized)
    const billLines = new Map<string, Data[]>()
    if (c === 'bills' && docs.length) {
      const lines = await this.rows(
        `SELECT * FROM dukaan_bill_items WHERE bill IN (${docs.map(() => '?').join(',')}) ORDER BY bill,position`,
        docs.map((doc) => doc.id),
      )
      for (const line of lines) {
        const key = String(line.bill)
        const list = billLines.get(key) || []
        list.push(normalized(line))
        billLines.set(key, list)
      }
    }
    for (const doc of docs) {
      if (c === 'bills') doc.items = billLines.get(String(doc.id)) || []
      if (!internal && c === 'users') delete doc.firebaseUid
      delete doc.initialPaid
    }
    if (depth > 0)
      for (const [field, target] of Object.entries(relationships[c] || {}) as [
        string,
        Collection,
      ][]) {
        const ids = [...new Set(docs.map((doc) => relationId(doc[field])).filter(Boolean))]
        const related = new Map<string, Data>()
        // Population starts only from authorized rows. Bound each IN query and
        // keep reads on this store's transaction connection.
        for (let offset = 0; offset < ids.length; offset += 500) {
          const batch = ids.slice(offset, offset + 500)
          const rows = await this.rows(
            `SELECT * FROM \`${tables[target]}\` WHERE id IN (${batch.map(() => '?').join(',')})`,
            batch,
          )
          for (const doc of await this.hydrate(target, rows, depth - 1, false))
            related.set(String(doc.id), doc as unknown as Data)
        }
        for (const doc of docs) {
          const value = related.get(relationId(doc[field]) || '')
          // Independent objects preserve the previous per-row population contract.
          if (value) doc[field] = structuredClone(value)
        }
      }
    return docs as unknown as Doc<C>[]
  }
  async find<C extends Collection>(o: Options<C>) {
    collection(o.collection)
    const access = scope(o, 'read'),
      args: unknown[] = []
    const filter = compile(o.collection, { and: [o.where || {}, access || {}] }, args)
    const count = await this.rows(
      `SELECT COUNT(*) AS total FROM \`${tables[o.collection]}\` WHERE ${filter}`,
      args,
    )
    const totalDocs = Number(count[0].total)
    const page = Math.max(1, Math.floor(Number(o.page) || 1)),
      limit = Math.min(5000, Math.max(1, Math.floor(Number(o.limit) || 50)))
    const sort = o.sort || '-createdAt',
      desc = sort.startsWith('-'),
      column = quote(o.collection, desc ? sort.slice(1) : sort)
    const pagination = o.pagination !== false
    const rows = await this.rows(
      `SELECT * FROM \`${tables[o.collection]}\` WHERE ${filter} ORDER BY ${column} ${desc ? 'DESC' : 'ASC'}, id ASC${pagination ? ' LIMIT ? OFFSET ?' : ''}`,
      pagination ? [...args, limit, (page - 1) * limit] : args,
    )
    const docs = await this.hydrate(
      o.collection,
      rows,
      Math.min(2, Math.max(0, o.depth ?? 1)),
      o.overrideAccess === true,
    )
    const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
    return {
      docs,
      totalDocs,
      page,
      limit,
      totalPages,
      hasNextPage: pagination && page < totalPages,
      hasPrevPage: page > 1,
      nextPage: page < totalPages ? page + 1 : null,
      prevPage: page > 1 ? page - 1 : null,
      pagingCounter: (page - 1) * limit + 1,
    }
  }
  async count<C extends Collection>(o: Options<C>) {
    collection(o.collection)
    const access = scope(o, 'read'),
      args: unknown[] = []
    const where = compile(o.collection, { and: [o.where || {}, access || {}] }, args)
    const rows = await this.rows(
      `SELECT COUNT(*) AS total FROM \`${tables[o.collection]}\` WHERE ${where}`,
      args,
    )
    return { totalDocs: Number(rows[0].total) }
  }
  async findByID<C extends Collection>(o: Options<C> & { id: string | number }) {
    const result = await this.find({
      ...o,
      where: { and: [o.where || {}, { id: { equals: String(o.id) } }] },
      limit: 1,
    })
    if (!result.docs[0]) throw new ApiError(404, 'NOT_FOUND', 'Record not found.')
    return result.docs[0]
  }
  private async insert(
    c: Collection,
    data: Data,
    id: string = randomUUID(),
    timestamps?: { createdAt: Date; updatedAt: Date },
  ) {
    const now = new Date(),
      values: Data = {
        ...data,
        id,
        createdAt: timestamps?.createdAt || now,
        updatedAt: timestamps?.updatedAt || now,
      }
    const keys = Object.keys(values)
    await this.write(
      `INSERT INTO \`${tables[c]}\` (${keys.map((k) => quote(c, k)).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
      keys.map((k) =>
        dates.has(k) && values[k] instanceof Date ? values[k] : parameter(k, values[k]),
      ),
    )
    return id
  }
  private async set(c: Collection, id: string, data: Data) {
    const values = { ...data, updatedAt: new Date() },
      keys = Object.keys(values)
    await this.write(
      `UPDATE \`${tables[c]}\` SET ${keys.map((k) => `${quote(c, k)}=?`).join(',')} WHERE id=?`,
      [
        ...keys.map((k) =>
          dates.has(k) && values[k as keyof typeof values] instanceof Date
            ? values[k as keyof typeof values]
            : parameter(k, values[k as keyof typeof values]),
        ),
        id,
      ],
    )
  }
  private async lockShop(shop: string) {
    const rows = await this.rows('SELECT id, status FROM dukaan_shops WHERE id=? FOR UPDATE', [
      shop,
    ])
    if (!rows.length) throw new ApiError(422, 'INVALID_SHOP', 'Shop not found.')
    if (rows[0].status === 'suspended')
      throw new ApiError(403, 'SHOP_SUSPENDED', 'This shop is suspended.')
  }
  async withShopLock<T>(shop: string, run: (store: MySQLStore) => Promise<T>): Promise<T> {
    return this.transaction(async (store) => {
      await store.lockShop(shop)
      return run(store)
    })
  }
  private async eligible(c: Collection, id: unknown, shop?: string | null) {
    if (!id) return
    const rows = await this.rows(`SELECT * FROM \`${tables[c]}\` WHERE id=?`, [relationId(id)])
    if (!rows[0] || (shop && String(rows[0].shop) !== shop))
      throw new ApiError(
        422,
        'INVALID_RELATION',
        'Related record is missing or belongs to another shop.',
      )
    return normalized(rows[0])
  }
  private async validateRelations(c: Collection, data: Data, shop?: string | null) {
    for (const [field, target] of Object.entries(relationships[c] || {}) as [string, Collection][])
      await this.eligible(target, data[field], tenantCollections.has(c) ? shop : undefined)
    if (c === 'bills')
      for (const item of data.items as Data[]) {
        const product = await this.eligible('products', item.product, shop)
        if (product && (!product.active || item.unit !== product.unit))
          throw new ApiError(
            422,
            'INVALID_PRODUCT_UNIT',
            'Use an active catalog product and its stock unit. Convert the quantity before confirming.',
          )
      }
    if (c === 'payments' && data.bill) {
      const bill = await this.eligible('bills', data.bill, shop)
      if (bill?.customer !== data.customer)
        throw new ApiError(
          422,
          'CUSTOMER_MISMATCH',
          'Payment customer must match the bill customer.',
        )
      if (bill?.paymentStatus === 'cancelled')
        throw new ApiError(409, 'BILL_CANCELLED', 'This bill is cancelled.')
    }
  }
  private async enforceLimit(c: Collection, shop: string, create: boolean) {
    if (c === 'inventory-movements') return
    const subs = await this.find({
      collection: 'subscriptions',
      depth: 1,
      sort: '-endsAt',
      limit: 1,
      overrideAccess: true,
      where: {
        and: [
          { shop: { equals: shop } },
          { status: { in: ['trial', 'active'] } },
          { startsAt: { less_than_equal: new Date().toISOString() } },
          { endsAt: { greater_than: new Date().toISOString() } },
        ],
      },
    })
    const plan = subs.docs[0]?.plan
    if (!plan || typeof plan !== 'object' || !plan.active)
      throw new ApiError(
        402,
        'SUBSCRIPTION_REQUIRED',
        'An active subscription is required. Your records remain available.',
      )
    const field = c === 'products' ? 'maxProducts' : c === 'bills' ? 'maxBills' : null
    if (
      field &&
      create &&
      (await this.count({ collection: c, overrideAccess: true, where: { shop: { equals: shop } } }))
        .totalDocs >= plan[field]
    )
      throw new ApiError(403, 'PLAN_LIMIT', 'Your plan record limit has been reached.')
  }
  private async moveStock(
    shop: string,
    productId: string,
    quantity: number,
    reason: string,
    type: string,
    bill?: string,
  ) {
    const rows = await this.rows(
      'SELECT stock FROM dukaan_products WHERE id=? AND shop=? FOR UPDATE',
      [productId, shop],
    )
    if (!rows[0])
      throw new ApiError(422, 'INVALID_PRODUCT', 'Product does not belong to this shop.')
    const stock = round(Number(rows[0].stock) + quantity)
    if (stock < 0) throw new ApiError(409, 'INSUFFICIENT_STOCK', 'Insufficient product stock.')
    await this.set('products', productId, { stock })
    return this.insert('inventory-movements', {
      shop,
      product: productId,
      quantity,
      reason,
      type,
      bill: bill || null,
    })
  }
  private async reconcileBill(billId: string) {
    const [bill] = await this.rows('SELECT * FROM dukaan_bills WHERE id=? FOR UPDATE', [billId])
    const [sum] = await this.rows(
      "SELECT COALESCE(SUM(CASE WHEN direction='received' THEN amount ELSE -amount END),0) AS paid FROM dukaan_payments WHERE bill=?",
      [billId],
    )
    const paid = round(Number(bill.initialPaid) + Number(sum.paid))
    if (paid < 0 || paid > Number(bill.total))
      throw new ApiError(422, 'PAYMENT_AMOUNT', 'Payment or refund exceeds the bill balance.')
    await this.set('bills', billId, {
      balanceDue: round(Number(bill.total) - paid),
      paymentStatus: paid === Number(bill.total) ? 'paid' : paid > 0 ? 'partial' : 'due',
    })
  }
  async create<C extends Collection>(o: Options<C> & { data: Data }) {
    collection(o.collection)
    scope(o, 'create')
    return this.transaction(async (store) => {
      const c = o.collection,
        input = { ...o.data },
        shop = ownShop(o.user) || relationId(input.shop)
      if (tenantCollections.has(c)) {
        if (!shop) throw new ApiError(422, 'SHOP_REQUIRED', 'A shop is required.')
        if (o.overrideAccess !== true && input.shop !== undefined)
          throw new ApiError(422, 'SERVER_FIELD', 'Shop ownership is server-managed.')
        delete input.shop
        await store.lockShop(shop)
        if (o.overrideAccess !== true) await store.enforceLimit(c, shop, true)
      }
      if (c === 'bills' && !input.invoiceNumber) {
        await store.write(
          'INSERT INTO dukaan_invoice_counters (shop,nextNumber) VALUES (?,1) ON DUPLICATE KEY UPDATE nextNumber=nextNumber+1',
          [shop],
        )
        const [counter] = await store.rows(
          'SELECT nextNumber FROM dukaan_invoice_counters WHERE shop=?',
          [shop],
        )
        const [shopRecord] = await store.rows('SELECT invoicePrefix FROM dukaan_shops WHERE id=?', [
          shop,
        ])
        input.invoiceNumber = `${shopRecord.invoicePrefix || 'DKN'}-${String(counter.nextNumber).padStart(6, '0')}`
      }
      const data = schemas[c].parse(input) as Data
      if (tenantCollections.has(c)) data.shop = shop
      await store.validateRelations(c, data, shop)
      let id: string
      if (c === 'bills') {
        if (data.paymentStatus === 'partial')
          throw new ApiError(
            422,
            'PAYMENT_REQUIRED',
            'Create a due bill and record the received payment.',
          )
        const sourceItems = data.items as Array<
          Data & { quantity: number; unitPrice: number; discount: number }
        >
        const amounts = calculateBillAmounts(sourceItems, Number(data.discount))
        const items: (Data & { total: number })[] = sourceItems.map((item, index) => ({
          ...item,
          total: amounts.lineTotals[index],
        }))
        delete data.items
        const { subtotal, total } = amounts
        id = await store.insert(c, {
          ...data,
          subtotal,
          total,
          initialPaid: data.paymentStatus === 'paid' ? total : 0,
          balanceDue:
            data.paymentStatus === 'paid' || data.paymentStatus === 'cancelled' ? 0 : total,
        })
        for (const [position, item] of items.entries()) {
          const values = {
              ...item,
              id: randomUUID(),
              shop,
              bill: id,
              position,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
            keys = Object.keys(values)
          await store.write(
            `INSERT INTO dukaan_bill_items (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
            keys.map((k) => values[k as keyof typeof values] ?? null),
          )
          if (item.product && data.paymentStatus !== 'cancelled')
            await store.moveStock(
              shop!,
              relationId(item.product)!,
              -Number(item.quantity),
              `Sale ${data.invoiceNumber}`,
              'sale',
              id,
            )
        }
      } else if (c === 'inventory-movements') {
        if (o.overrideAccess !== true && (data.type === 'sale' || data.bill))
          throw new ApiError(422, 'SERVER_FIELD', 'Sale movements are created by billing.')
        id = await store.moveStock(
          shop!,
          String(data.product),
          Number(data.quantity),
          String(data.reason),
          String(data.type),
          relationId(data.bill) || undefined,
        )
      } else {
        id = await store.insert(c, data)
        if (c === 'products' && Number(data.stock) > 0) {
          await store.insert('inventory-movements', {
            shop,
            product: id,
            quantity: Number(data.stock),
            type: 'purchase',
            reason: 'Opening stock',
            bill: null,
          })
        }
        if (c === 'payments' && data.bill) await store.reconcileBill(String(data.bill))
      }
      return store.findByID({ collection: c, id, overrideAccess: true, depth: o.depth ?? 0 })
    })
  }
  // Used only after Better Auth has created the matching account, never exposed as signup.
  async createProfile(c: 'users' | 'superadmins', id: string, data: Data) {
    const parsed = schemas[c].parse(data) as Data
    await this.insert(c, parsed, id)
    return this.findByID({ collection: c, id, overrideAccess: true, depth: 0 })
  }
  async update<C extends Collection>(o: Options<C> & { id: string | number; data: Data }) {
    collection(o.collection)
    scope(o, 'update')
    return this.transaction(async (store) => {
      const userShop = ownShop(o.user)
      if (userShop && tenantCollections.has(o.collection)) await store.lockShop(userShop)
      const c = o.collection,
        input = { ...o.data }
      let before = await store.findByID({ ...o, depth: 0 })
      const shop = ownShop(o.user) || relationId((before as unknown as Data).shop)
      if (tenantCollections.has(c)) {
        await store.lockShop(shop!)
        // An internal caller may have read before acquiring the shop lock.
        if (c === 'bills') before = await store.findByID({ ...o, depth: 0 })
        const cancellation =
          c === 'bills' && input.paymentStatus === 'cancelled' && Object.keys(input).length === 1
        if (o.overrideAccess !== true && !cancellation) await store.enforceLimit(c, shop!, false)
      }
      if (o.overrideAccess !== true) {
        const owned: Partial<Record<Collection, string[]>> = {
          users: ['name', 'language'],
          shops: [
            'name',
            'phone',
            'businessType',
            'address',
            'gstin',
            'invoicePrefix',
            'cloudSyncEnabled',
          ],
        }
        if (owned[c] && Object.keys(input).some((k) => !owned[c]!.includes(k)))
          throw new ApiError(403, 'SERVER_FIELD', 'Submitted fields are server-managed.')
      }
      if (
        input.shop !== undefined &&
        relationId(input.shop) !== relationId((before as unknown as Data).shop) &&
        !(c === 'users' && o.overrideAccess === true && !(before as unknown as Data).shop)
      )
        throw new ApiError(422, 'SERVER_FIELD', 'Ownership cannot be changed.')
      const oldData = Object.fromEntries(
        Object.keys(schemas[c].shape).map((k) => [k, (before as unknown as Data)[k]]),
      )
      if (c === 'bills') {
        const validated = schemas.bills
          .pick({ notes: true, customerName: true })
          .extend({ paymentStatus: schemas.bills.shape.paymentStatus.removeDefault().optional() })
          .partial()
          .parse(input)
        Object.assign(input, validated)
        if (Object.keys(input).some((k) => !['notes', 'customerName', 'paymentStatus'].includes(k)))
          throw new ApiError(
            409,
            'IMMUTABLE_BILL',
            'Cancel the bill and create a replacement to change its items or totals.',
          )
        if (
          input.paymentStatus === 'cancelled' &&
          (before as unknown as Data).paymentStatus === 'cancelled' &&
          Object.keys(input).length === 1
        )
          return before
        if (
          input.paymentStatus &&
          input.paymentStatus !== (before as unknown as Data).paymentStatus
        ) {
          if (
            input.paymentStatus !== 'cancelled' ||
            (before as unknown as Data).paymentStatus === 'cancelled'
          )
            throw new ApiError(
              409,
              'PAYMENT_WORKFLOW',
              'Record a payment to change bill payment status.',
            )
          const linked = await store.count({
            collection: 'payments',
            where: { bill: { equals: String(o.id) } },
            overrideAccess: true,
          })
          if ((before as unknown as Data).paymentStatus !== 'due' || linked.totalDocs)
            throw new ApiError(
              409,
              'PAYMENT_WORKFLOW',
              'Only unpaid invoices without payment entries can be cancelled. Resolve payments through the ledger first.',
            )
          // Reverse only stock actually removed by this bill. Imported invoices
          // can have lines without sale movements, and prior returns reduce the net.
          const movements = await store.rows(
            "SELECT product,-SUM(CASE WHEN type='sale' AND quantity<0 THEN quantity WHEN type='return' AND quantity>0 THEN quantity ELSE 0 END) AS remaining FROM dukaan_inventory_movements WHERE shop=? AND bill=? GROUP BY product",
            [shop, String(o.id)],
          )
          for (const movement of movements)
            if (movement.product && Number(movement.remaining) > 0)
              await store.moveStock(
                shop!,
                relationId(movement.product)!,
                Number(movement.remaining),
                'Bill cancelled',
                'return',
                String(o.id),
              )
          input.balanceDue = 0
        }
        await store.set(c, String(o.id), input)
      } else {
        const extras = computedFields[c] || []
        const compute = Object.fromEntries(
          extras.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]),
        )
        for (const k of extras) delete input[k]
        const data = schemas[c].parse({ ...oldData, ...input }) as Data
        await store.validateRelations(c, data, shop)
        if (
          c === 'products' &&
          input.unit !== undefined &&
          input.unit !== (before as unknown as Data).unit
        ) {
          const history = await store.count({
            collection: 'inventory-movements',
            overrideAccess: true,
            where: { product: { equals: String(o.id) } },
          })
          if (Number((before as unknown as Data).stock) !== 0 || history.totalDocs)
            throw new ApiError(
              409,
              'UNIT_IN_USE',
              'A product with stock history cannot change its stock unit. Create a separate SKU instead.',
            )
        }
        if (
          c === 'products' &&
          o.overrideAccess !== true &&
          input.stock !== undefined &&
          Number(input.stock) !== Number((before as unknown as Data).stock)
        ) {
          await store.moveStock(
            shop!,
            String(o.id),
            round(Number(input.stock) - Number((before as unknown as Data).stock)),
            'Manual stock adjustment',
            'adjustment',
          )
        }
        if (tenantCollections.has(c)) data.shop = shop
        await store.set(c, String(o.id), { ...data, ...compute })
      }
      return store.findByID({ collection: c, id: o.id, overrideAccess: true, depth: o.depth ?? 0 })
    })
  }
  async reportSummary(user: Actor, from: string, to: string) {
    scope({ collection: 'bills', user, overrideAccess: false }, 'read')
    const shop = ownShop(user)
    const [sales, expenses, saleDays, expenseDays] = await Promise.all([
      this.rows(
        "SELECT COALESCE(SUM(total),0) AS sales,COALESCE(SUM(balanceDue),0) AS dues,COUNT(*) AS billCount FROM dukaan_bills WHERE shop=? AND createdAt>=? AND createdAt<=? AND paymentStatus<>'cancelled'",
        [shop, from, to],
      ),
      this.rows(
        'SELECT COALESCE(SUM(amount),0) AS expenses FROM dukaan_expenses WHERE shop=? AND expenseDate>=? AND expenseDate<=?',
        [shop, from, to],
      ),
      this.rows(
        "SELECT DATE(DATE_ADD(createdAt, INTERVAL 330 MINUTE)) AS date,SUM(total) AS sales FROM dukaan_bills WHERE shop=? AND createdAt>=? AND createdAt<=? AND paymentStatus<>'cancelled' GROUP BY DATE(DATE_ADD(createdAt, INTERVAL 330 MINUTE))",
        [shop, from, to],
      ),
      this.rows(
        'SELECT DATE(DATE_ADD(expenseDate, INTERVAL 330 MINUTE)) AS date,SUM(amount) AS expenses FROM dukaan_expenses WHERE shop=? AND expenseDate>=? AND expenseDate<=? GROUP BY DATE(DATE_ADD(expenseDate, INTERVAL 330 MINUTE))',
        [shop, from, to],
      ),
    ])
    const daily = new Map<string, { date: string; sales: number; expenses: number }>()
    const key = (value: unknown) =>
      value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10)
    for (
      let day = Date.parse(
        new Date(Date.parse(from) + 330 * 60000).toISOString().slice(0, 10) + 'T00:00:00Z',
      );
      day <=
      Date.parse(new Date(Date.parse(to) + 330 * 60000).toISOString().slice(0, 10) + 'T00:00:00Z');
      day += 86400000
    ) {
      const date = new Date(day).toISOString().slice(0, 10)
      daily.set(date, { date, sales: 0, expenses: 0 })
    }
    for (const row of saleDays) {
      const day = daily.get(key(row.date))
      if (day) day.sales = Number(row.sales)
    }
    for (const row of expenseDays) {
      const day = daily.get(key(row.date))
      if (day) day.expenses = Number(row.expenses)
    }
    const amount = Number(sales[0].sales),
      cost = Number(expenses[0].expenses),
      count = Number(sales[0].billCount)
    return {
      range: { from, to },
      sales: amount,
      expenses: cost,
      dues: Number(sales[0].dues),
      billCount: count,
      averageBill: count ? amount / count : 0,
      grossProfit: sumDecimalAmounts([amount, -cost]),
      salesLessExpenses: sumDecimalAmounts([amount, -cost]),
      daily: [...daily.values()],
    }
  }
  async customerOutstanding(user: Actor, customerId?: string) {
    scope({ collection: 'customers', user, overrideAccess: false }, 'read')
    const shop = ownShop(user)
    const rows = await this.rows(
      `SELECT c.id,c.name,c.phone,c.openingBalance+COALESCE(b.dues,0)-COALESCE(p.received,0) AS balance
      FROM dukaan_customers c
      LEFT JOIN (SELECT customer,SUM(balanceDue) AS dues FROM dukaan_bills WHERE shop=? AND paymentStatus<>'cancelled' GROUP BY customer) b ON b.customer=c.id
      LEFT JOIN (SELECT customer,SUM(CASE WHEN direction='refunded' THEN -amount ELSE amount END) AS received FROM dukaan_payments WHERE shop=? AND bill IS NULL GROUP BY customer) p ON p.customer=c.id
      WHERE c.shop=? ${customerId ? 'AND c.id=?' : ''} ORDER BY balance DESC,c.id LIMIT 20`,
      [shop, shop, shop, ...(customerId ? [customerId] : [])],
    )
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      phone: String(row.phone),
      balance: Number(row.balance),
    }))
  }
  async productSales(user: Actor, from: string, to: string, productId?: string) {
    scope({ collection: 'bills', user, overrideAccess: false }, 'read')
    const rows = await this.rows(
      `SELECT i.product,i.name,i.unit,SUM(i.quantity) AS quantity,SUM(i.total) AS sales
      FROM dukaan_bill_items i JOIN dukaan_bills b ON b.id=i.bill
      WHERE b.shop=? AND b.createdAt>=? AND b.createdAt<=? AND b.paymentStatus<>'cancelled' ${productId ? 'AND i.product=?' : ''}
      GROUP BY i.product,i.name,i.unit ORDER BY sales DESC,i.name,i.product LIMIT 20`,
      [ownShop(user), from, to, ...(productId ? [productId] : [])],
    )
    return rows.map((row) => ({
      product: row.product ? String(row.product) : null,
      name: String(row.name),
      unit: String(row.unit),
      quantity: Number(row.quantity),
      sales: Number(row.sales),
    }))
  }
  async businessInsights(user: Actor, from: string, to: string) {
    scope({ collection: 'bills', user, overrideAccess: false }, 'read')
    const shop = ownShop(user)
    const [summary, initial, payments, lowStock, lowCount, productSales, customerBalances] =
      await Promise.all([
        this.reportSummary(user, from, to),
        this.rows(
          `SELECT COALESCE(SUM(GREATEST(0,b.total-b.balanceDue-COALESCE(p.allocated,0))),0) AS amount
        FROM dukaan_bills b LEFT JOIN (SELECT bill,SUM(CASE WHEN direction='refunded' THEN -amount ELSE amount END) AS allocated FROM dukaan_payments WHERE shop=? AND bill IS NOT NULL GROUP BY bill) p ON p.bill=b.id
        WHERE b.shop=? AND b.createdAt>=? AND b.createdAt<=? AND b.paymentStatus<>'cancelled'`,
          [shop, shop, from, to],
        ),
        this.rows(
          "SELECT COALESCE(SUM(CASE WHEN direction='refunded' THEN -amount ELSE amount END),0) AS amount FROM dukaan_payments WHERE shop=? AND paidAt>=? AND paidAt<=?",
          [shop, from, to],
        ),
        this.rows(
          'SELECT name,stock,unit FROM dukaan_products WHERE shop=? AND active=1 AND stock<=lowStockAt ORDER BY name,id LIMIT 100',
          [shop],
        ),
        this.rows(
          'SELECT COUNT(*) AS count FROM dukaan_products WHERE shop=? AND active=1 AND stock<=lowStockAt',
          [shop],
        ),
        this.productSales(user, from, to),
        this.customerOutstanding(user),
      ])
    // SQL DECIMAL performs aggregation; use the shared decimal layer for combining amounts.
    const received = sumDecimalAmounts([String(initial[0].amount), String(payments[0].amount)])
    return {
      ...summary,
      collections: received,
      lowStock,
      lowStockCount: Number(lowCount[0].count),
      productSales,
      topProducts: productSales.slice(0, 5),
      customerBalances,
    }
  }
  async exportSnapshot(user: Actor) {
    scope({ collection: 'products', user }, 'read')
    const shop = ownShop(user)!
    return this.withShopLock(shop, async (store) => {
      const data: Record<string, Data[]> = {}
      for (const c of [
        'products',
        'customers',
        'bills',
        'expenses',
        'payments',
        'inventory-movements',
      ] as Collection[]) {
        data[c] = (await store.rows(`SELECT * FROM \`${tables[c]}\` WHERE shop=?`, [shop])).map(
          normalized,
        )
        if (c === 'bills')
          for (const bill of data[c])
            bill.items = (
              await store.rows('SELECT * FROM dukaan_bill_items WHERE bill=? ORDER BY position', [
                bill.id,
              ])
            ).map(normalized)
      }
      return {
        format: 'dukaan-ai-backup',
        version: 2,
        exportedAt: new Date().toISOString(),
        shop,
        data,
      }
    })
  }
  async restoreSnapshot(user: Actor, backup: unknown, preview: boolean) {
    scope({ collection: 'products', user }, 'create')
    if (user.role !== 'owner')
      throw new ApiError(403, 'OWNER_REQUIRED', 'Only the shop owner can restore a backup.')
    const shop = ownShop(user)!,
      root = z
        .object({
          format: z.literal('dukaan-ai-backup'),
          version: z.literal(2),
          exportedAt: z.iso.datetime({ offset: true }),
          shop: z.string(),
          data: z.record(z.string(), z.array(z.record(z.string(), z.unknown())).max(20000)),
        })
        .strict()
        .parse(backup)
    if (root.shop !== shop)
      throw new ApiError(422, 'BACKUP_SHOP_MISMATCH', 'This backup belongs to another shop.')
    const collections = [
      'products',
      'customers',
      'bills',
      'expenses',
      'payments',
      'inventory-movements',
    ] as Collection[]
    if (
      Object.keys(root.data).some((key) => !collections.includes(key as Collection)) ||
      collections.some((key) => !root.data[key])
    )
      throw new ApiError(
        422,
        'INVALID_BACKUP',
        'The backup resource list is incomplete or unsupported.',
      )
    return this.withShopLock(shop, async (store) => {
      for (const c of collections)
        if ((await store.count({ collection: c, user, overrideAccess: false })).totalDocs)
          throw new ApiError(
            409,
            'RESTORE_REQUIRES_EMPTY_SHOP',
            'Restore is supported only when this shop has no business records. Existing records will never be overwritten.',
          )
      const parsed: Partial<Record<Collection, Data[]>> = {}
      for (const c of collections) {
        const ids = new Set<string>()
        parsed[c] = root.data[c].map((raw) => {
          const id = z.string().min(1).max(128).parse(raw.id)
          if (ids.has(id) || raw.shop !== shop)
            throw new ApiError(
              422,
              'INVALID_BACKUP',
              'Duplicate IDs or invalid shop ownership in the backup.',
            )
          ids.add(id)
          const input = Object.fromEntries(
            Object.keys(schemas[c].shape).map((key) => [key, raw[key]]),
          )
          if (c === 'bills')
            input.items = (Array.isArray(raw.items) ? raw.items : []).map((item: Data) =>
              Object.fromEntries(
                ['product', 'name', 'quantity', 'unit', 'unitPrice', 'discount'].map((key) => [
                  key,
                  item[key],
                ]),
              ),
            )
          const data = schemas[c].parse(input) as Data
          if (c === 'bills') {
            const sourceItems = data.items as Array<
              Data & { quantity: number; unitPrice: number; discount: number }
            >
            const amounts = calculateBillAmounts(sourceItems, Number(data.discount))
            const items = sourceItems.map((item, index) => ({
              ...item,
              total: amounts.lineTotals[index],
            }))
            const { subtotal, total } = amounts
            const amount = z.number().finite().min(0).max(total)
            if (Math.abs(Number(raw.total) - total) > 0.0001 || !Number.isFinite(Number(raw.total)))
              throw new ApiError(
                422,
                'INVALID_BACKUP',
                'Bill totals do not match the backed-up items.',
              )
            Object.assign(data, {
              items,
              subtotal,
              total,
              initialPaid: amount.parse(raw.initialPaid),
              balanceDue: amount.parse(raw.balanceDue),
            })
          }
          return {
            ...data,
            id,
            shop,
            createdAt: z.iso.datetime({ offset: true }).parse(raw.createdAt),
            updatedAt: z.iso.datetime({ offset: true }).parse(raw.updatedAt),
          }
        })
      }
      const lookup = (c: Collection, id: unknown) =>
        parsed[c]?.find((doc) => doc.id === relationId(id))
      for (const c of collections)
        for (const doc of parsed[c]!) {
          for (const [field, target] of Object.entries(relationships[c] || {}) as [
            string,
            Collection,
          ][])
            if (field !== 'shop' && doc[field] && !lookup(target, doc[field]))
              throw new ApiError(422, 'INVALID_BACKUP', 'A backed-up relationship is missing.')
          if (c === 'bills') {
            for (const item of doc.items as Data[])
              if (item.product && !lookup('products', item.product))
                throw new ApiError(
                  422,
                  'INVALID_BACKUP',
                  'A bill product is missing from this backup.',
                )
            if (doc.paymentStatus !== 'cancelled') {
              const paid = parsed
                .payments!.filter((payment) => payment.bill === doc.id)
                .reduce(
                  (sum, payment) =>
                    sum +
                    (payment.direction === 'refunded'
                      ? -Number(payment.amount)
                      : Number(payment.amount)),
                  Number(doc.initialPaid),
                )
              const balance = round(Number(doc.total) - paid)
              if (
                balance < 0 ||
                Math.abs(balance - Number(doc.balanceDue)) > 0.0001 ||
                doc.paymentStatus !== (balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'due')
              )
                throw new ApiError(
                  422,
                  'INVALID_BACKUP',
                  'Bill balances do not match their payment history.',
                )
            }
          }
          if (c === 'payments' && doc.bill && lookup('bills', doc.bill)?.customer !== doc.customer)
            throw new ApiError(422, 'INVALID_BACKUP', 'A payment customer does not match its bill.')
        }
      const counts = Object.fromEntries(collections.map((c) => [c, parsed[c]!.length]))
      const subscription = (
        await store.find({
          collection: 'subscriptions',
          where: {
            shop: { equals: shop },
            status: { in: ['active', 'trial'] },
            startsAt: { less_than_equal: new Date().toISOString() },
            endsAt: { greater_than: new Date().toISOString() },
          },
          sort: '-endsAt',
          limit: 1,
          depth: 1,
          overrideAccess: true,
        })
      ).docs[0]
      const plan = subscription?.plan
      if (!plan || typeof plan !== 'object' || !plan.active)
        throw new ApiError(
          402,
          'SUBSCRIPTION_REQUIRED',
          'Activate a plan before restoring records. Your backup file is unchanged.',
        )
      if (counts.products > plan.maxProducts || counts.bills > plan.maxBills)
        throw new ApiError(
          403,
          'PLAN_LIMIT',
          'This backup exceeds the current product or bill limit. Upgrade the plan before restoring it.',
        )
      if (preview) return { preview: true, counts }
      for (const c of collections)
        for (const raw of parsed[c]!) {
          const { id, createdAt, updatedAt, ...data } = raw
          const items = c === 'bills' ? (data.items as Data[]) : []
          if (c === 'bills') delete data.items
          await store.insert(c, data, String(id), {
            createdAt: new Date(String(createdAt)),
            updatedAt: new Date(String(updatedAt)),
          })
          for (const [position, item] of items.entries()) {
            const values = {
                ...item,
                id: randomUUID(),
                shop,
                bill: id,
                position,
                createdAt: new Date(String(createdAt)),
                updatedAt: new Date(String(updatedAt)),
              },
              keys = Object.keys(values)
            await store.write(
              `INSERT INTO dukaan_bill_items (${keys.map((key) => `\`${key}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
              keys.map((key) => values[key as keyof typeof values] ?? null),
            )
          }
        }
      const [settings] = await store.rows('SELECT invoicePrefix FROM dukaan_shops WHERE id=?', [
          shop,
        ]),
        prefix = String(settings.invoicePrefix || 'DKN') + '-'
      const next = Math.max(
        0,
        ...parsed
          .bills!.filter((bill) => String(bill.invoiceNumber).startsWith(prefix))
          .map((bill) => Number(String(bill.invoiceNumber).slice(prefix.length)))
          .filter((value) => Number.isSafeInteger(value) && value >= 0),
      )
      await store.write(
        'INSERT INTO dukaan_invoice_counters (shop,nextNumber) VALUES (?,?) ON DUPLICATE KEY UPDATE nextNumber=GREATEST(nextNumber,VALUES(nextNumber))',
        [shop, next],
      )
      await store.insert('audit-logs', {
        shop,
        actor: String(user.id),
        action: 'backup.restore',
        resource: 'backup',
        metadata: { counts },
      })
      return { preview: false, counts }
    })
  }
  async delete<C extends Collection>(o: Options<C> & { id: string | number }) {
    collection(o.collection)
    scope(o, 'delete')
    return this.transaction(async (store) => {
      const shop = ownShop(o.user)
      if (shop) await store.lockShop(shop)
      const before = await store.findByID({ ...o, depth: 0 })
      if (o.collection === 'customers') {
        const customer = before as unknown as { shop: string; openingBalance?: number }
        if (!shop) await store.lockShop(customer.shop)
        const [lockedCustomer] = await store.rows(
          'SELECT openingBalance FROM dukaan_customers WHERE id=? AND shop=? FOR UPDATE',
          [String(o.id), customer.shop],
        )
        if (!lockedCustomer) throw new ApiError(404, 'NOT_FOUND', 'Customer not found.')
        const [history] = await store.rows(
          `SELECT
          EXISTS(SELECT 1 FROM dukaan_bills WHERE shop=? AND customer=?) AS bills,
          EXISTS(SELECT 1 FROM dukaan_payments WHERE shop=? AND customer=?) AS payments,
          EXISTS(SELECT 1 FROM dukaan_invoice_deliveries WHERE shop=? AND customer=?) AS deliveries`,
          [customer.shop, String(o.id), customer.shop, String(o.id), customer.shop, String(o.id)],
        )
        if (
          Number(lockedCustomer?.openingBalance || 0) !== 0 ||
          Number(history.bills) ||
          Number(history.payments) ||
          Number(history.deliveries)
        )
          throw new ApiError(
            409,
            'CUSTOMER_HAS_HISTORY',
            'This customer has bills, payment/delivery history or an opening balance and cannot be deleted. Their invoice and ledger history is protected. You can still edit their details.',
          )
      }
      try {
        await store.write(`DELETE FROM \`${tables[o.collection]}\` WHERE id=?`, [String(o.id)])
      } catch (failure) {
        if (
          o.collection === 'customers' &&
          (failure as { code?: string }).code === 'ER_ROW_IS_REFERENCED_2'
        )
          throw new ApiError(
            409,
            'CUSTOMER_HAS_HISTORY',
            'This customer is referenced by existing records and cannot be deleted. Their history is protected.',
          )
        throw failure
      }
      return before
    })
  }
}
const store = new MySQLStore()
export async function getStore() {
  return store
}
