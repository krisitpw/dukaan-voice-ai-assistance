import 'server-only'
import { z } from 'zod'
import type { RowDataPacket } from 'mysql2/promise'
import { getPool } from './mysql/database'
import { ApiError } from './api-error'
import type { Actor } from './mysql/store'
import type {
  PlatformShop,
  PlatformSubscription,
  PlatformAudit,
  PlatformUsage,
  PlatformOverview,
  PlatformAnalytics,
} from './platform-console'

export function requirePlatformActor(user: Actor) {
  if (user.collection !== 'superadmins' || user.active !== true)
    throw new ApiError(403, 'FORBIDDEN', 'Active platform administrator access is required.')
}
const optionalText = z.string().trim().max(128).default('')
export function platformFilters(url: URL) {
  const params = url.searchParams
  const fields = z
    .object({
      page: z.coerce.number().int().min(1).max(1_000_000).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
      search: optionalText,
      status: optionalText,
      accountStatus: z.enum(['', 'active', 'suspended']).default(''),
      plan: optionalText,
      shop: optionalText,
      provider: optionalText,
      actor: optionalText,
      action: optionalText,
      capability: z.enum(['', 'stt', 'llm', 'tts', 'whatsapp']).default(''),
      days: z.coerce.number().int().min(1).max(366).default(30),
    })
    .parse(Object.fromEntries([...params].filter(([key]) => !['from', 'to', 'id'].includes(key))))
  for (const key of ['from', 'to']) {
    const value = params.get(key)
    if (value?.length === 10 && !z.iso.date().safeParse(value).success)
      throw new ApiError(422, 'INVALID_RANGE', 'Choose valid calendar dates.')
  }
  const to = params.get('to')
    ? new Date(
        params.get('to')!.length === 10
          ? `${params.get('to')}T23:59:59.999+05:30`
          : params.get('to')!,
      )
    : new Date()
  const from = params.get('from')
    ? new Date(
        params.get('from')!.length === 10
          ? `${params.get('from')}T00:00:00+05:30`
          : params.get('from')!,
      )
    : new Date(to.getTime() - fields.days * 86400000)
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    from > to ||
    to.getTime() - from.getTime() > 366 * 86400000
  )
    throw new ApiError(422, 'INVALID_RANGE', 'Choose a valid date range of up to 366 days.')
  return {
    ...fields,
    from,
    to,
    hasRange: params.has('from') || params.has('to') || params.has('days'),
  }
}
type Filters = ReturnType<typeof platformFilters>
const numericFields = new Set([
  'total',
  'count',
  'shops',
  'activeShops',
  'subscriptions',
  'activeSubscriptions',
  'expiring',
  'expired',
  'trial',
  'aiUsage',
  'voiceCalls',
  'revenue',
  'products',
  'customers',
  'bills',
  'requests',
  'failures',
  'latencyMs',
  'aiRequests',
  'voiceSeconds',
  'whatsapp',
  'units',
  'amountPaid',
])
async function rows<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const [result] = await getPool().query<RowDataPacket[]>(sql, args)
  return result.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        value instanceof Date
          ? value.toISOString()
          : numericFields.has(key) && value !== null
            ? Number(value)
            : value,
      ]),
    ),
  ) as T[]
}
function n(value: unknown) {
  return Number(value || 0)
}
async function page<T>(
  select: string,
  source: string,
  where: string[],
  args: unknown[],
  order: string,
  f: Filters,
) {
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const count = await rows<{ total: number }>(`SELECT COUNT(*) AS total ${source} ${filter}`, args)
  const docs = await rows<T>(
    `SELECT ${select} ${source} ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...args, f.limit, (f.page - 1) * f.limit],
  )
  const totalDocs = n(count[0].total),
    totalPages = Math.max(1, Math.ceil(totalDocs / f.limit))
  return { docs, totalDocs, totalPages, page: f.page, hasNextPage: f.page < totalPages }
}
const effective = (alias: string) =>
  `CASE WHEN ${alias}.status='cancelled' THEN 'cancelled' WHEN ${alias}.endsAt<=UTC_TIMESTAMP(3) OR ${alias}.status='expired' THEN 'expired' WHEN ${alias}.startsAt>UTC_TIMESTAMP(3) THEN 'scheduled' ELSE ${alias}.status END`
const shopSource = `FROM dukaan_shops s JOIN dukaan_users u ON u.id=s.owner
 LEFT JOIN dukaan_subscriptions sub ON sub.id=(SELECT x.id FROM dukaan_subscriptions x WHERE x.shop=s.id
 ORDER BY (x.status IN ('active','trial') AND x.startsAt<=UTC_TIMESTAMP(3) AND x.endsAt>UTC_TIMESTAMP(3)) DESC,x.endsAt DESC,x.id DESC LIMIT 1)
 LEFT JOIN dukaan_plans p ON p.id=sub.plan`
const shopSelect = `s.*,u.name AS ownerName,u.email AS ownerEmail,u.phone AS ownerPhone,u.active AS ownerActive,p.id AS planId,p.name AS planName,${effective('sub')} AS subscriptionStatus`
function shopFilters(f: Filters) {
  const where: string[] = [],
    args: unknown[] = []
  if (f.search) {
    where.push(
      '(LOCATE(?,s.name)>0 OR LOCATE(?,u.name)>0 OR LOCATE(?,s.phone)>0 OR LOCATE(?,u.email)>0)',
    )
    args.push(...Array(4).fill(f.search))
  }
  if (f.plan) {
    where.push('p.id=?')
    args.push(f.plan)
  }
  if (f.accountStatus) {
    where.push('s.status=?')
    args.push(f.accountStatus)
  }
  if (f.status) {
    where.push(`${effective('sub')}=?`)
    args.push(f.status)
  }
  if (f.shop) {
    where.push('s.id=?')
    args.push(f.shop)
  }
  if (f.hasRange) {
    where.push('s.createdAt BETWEEN ? AND ?')
    args.push(f.from, f.to)
  }
  return { where, args }
}
export async function platformShops(user: Actor, url: URL) {
  requirePlatformActor(user)
  const f = platformFilters(url),
    { where, args } = shopFilters(f)
  const result = await page<PlatformShop>(
    shopSelect,
    shopSource,
    where,
    args,
    's.createdAt DESC,s.id',
    f,
  )
  result.docs = result.docs.map((doc) => ({
    ...doc,
    ownerActive: Boolean(doc.ownerActive),
    cloudSyncEnabled: Boolean(doc.cloudSyncEnabled),
  }))
  return result
}
export async function platformSubscriptions(user: Actor, url: URL) {
  requirePlatformActor(user)
  const f = platformFilters(url),
    where: string[] = [],
    args: unknown[] = []
  if (f.search) {
    where.push('(LOCATE(?,s.name)>0 OR LOCATE(?,p.name)>0)')
    args.push(f.search, f.search)
  }
  if (f.shop) {
    where.push('sub.shop=?')
    args.push(f.shop)
  }
  if (f.plan) {
    where.push('sub.plan=?')
    args.push(f.plan)
  }
  if (f.status) {
    where.push(`${effective('sub')}=?`)
    args.push(f.status)
  }
  if (f.hasRange) {
    where.push('sub.startsAt BETWEEN ? AND ?')
    args.push(f.from, f.to)
  }
  return page<PlatformSubscription>(
    `sub.*,s.name AS shopName,p.name AS planName,${effective('sub')} AS effectiveStatus`,
    'FROM dukaan_subscriptions sub JOIN dukaan_shops s ON s.id=sub.shop JOIN dukaan_plans p ON p.id=sub.plan',
    where,
    args,
    'sub.createdAt DESC,sub.id',
    f,
  )
}
export async function platformAuditRows(user: Actor, url: URL) {
  requirePlatformActor(user)
  const f = platformFilters(url),
    where = ['a.createdAt BETWEEN ? AND ?'],
    args: unknown[] = [f.from, f.to]
  for (const [key, column] of [
    ['shop', 'a.shop'],
    ['actor', 'a.actor'],
  ] as const)
    if (f[key]) {
      where.push(`${column}=?`)
      args.push(f[key])
    }
  if (f.action || f.search) {
    where.push('LOCATE(?,a.action)>0')
    args.push(f.action || f.search)
  }
  const result = await page<PlatformAudit>(
    'a.*,u.name AS actorName,u.email AS actorEmail,s.name AS shopName',
    'FROM dukaan_platform_audit_logs a JOIN dukaan_superadmins u ON u.id=a.actor LEFT JOIN dukaan_shops s ON s.id=a.shop',
    where,
    args,
    'a.createdAt DESC,a.id',
    f,
  )
  result.docs = result.docs.map((doc) => ({
    ...doc,
    metadata: typeof doc.metadata === 'string' ? JSON.parse(doc.metadata) : doc.metadata,
  }))
  return result
}
function usageFilter(f: Filters) {
  const where = ['e.createdAt BETWEEN ? AND ?'],
    args: unknown[] = [f.from, f.to]
  if (f.search) {
    where.push(
      '(LOCATE(?,e.provider)>0 OR EXISTS (SELECT 1 FROM dukaan_shops search_shop WHERE search_shop.id=e.shop AND LOCATE(?,search_shop.name)>0))',
    )
    args.push(f.search, f.search)
  }
  for (const key of ['shop', 'provider', 'capability'] as const)
    if (f[key]) {
      where.push(`e.\`${key}\`=?`)
      args.push(f[key])
    }
  return { where, args }
}
export async function platformUsage(user: Actor, url: URL) {
  requirePlatformActor(user)
  const f = platformFilters(url),
    { where, args } = usageFilter(f)
  const result = await page<PlatformUsage>(
    'e.*,s.name AS shopName',
    'FROM dukaan_usage_events e JOIN dukaan_shops s ON s.id=e.shop',
    where,
    args,
    'e.createdAt DESC,e.id',
    f,
  )
  result.docs = result.docs.map((doc) => ({ ...doc, success: Boolean(doc.success) }))
  const [totals] = await rows<PlatformAnalytics>(
    `SELECT COUNT(*) AS requests,COALESCE(SUM(success=0),0) AS failures,AVG(latencyMs) AS latencyMs,
 COALESCE(SUM(IF(capability='llm',units,0)),0) AS aiRequests,COALESCE(SUM(IF(capability IN ('stt','tts'),units,0)),0) AS voiceSeconds,COALESCE(SUM(IF(capability='whatsapp',units,0)),0) AS whatsapp FROM dukaan_usage_events e WHERE ${where.join(' AND ')}`,
    args,
  )
  const breakdown = await rows<PlatformAnalytics['breakdown'][number]>(
    `SELECT e.provider AS label,e.capability,COUNT(*) AS count,SUM(e.units) AS units,SUM(e.success=0) AS failures,AVG(e.latencyMs) AS latencyMs FROM dukaan_usage_events e WHERE ${where.join(' AND ')} GROUP BY e.provider,e.capability ORDER BY count DESC LIMIT 50`,
    args,
  )
  const shops = await rows<PlatformAnalytics['shops'][number]>(
    `SELECT s.name AS label,COUNT(*) AS count,SUM(e.success=0) AS failures,AVG(e.latencyMs) AS latencyMs FROM dukaan_usage_events e JOIN dukaan_shops s ON s.id=e.shop WHERE ${where.join(' AND ')} GROUP BY s.id,s.name ORDER BY count DESC LIMIT 20`,
    args,
  )
  return { ...result, analytics: { ...totals, breakdown, shops } }
}
export async function platformOverview(user: Actor, url: URL): Promise<PlatformOverview> {
  requirePlatformActor(user)
  const f = platformFilters(url)
  const [counts] = await rows<{ shops: number; activeShops: number }>(
    "SELECT COUNT(*) AS shops,COALESCE(SUM(status='active'),0) AS activeShops FROM dukaan_shops",
  )
  const [subs] = await rows<
    Pick<
      PlatformOverview,
      'subscriptions' | 'activeSubscriptions' | 'expiring' | 'expired' | 'trial'
    >
  >(`SELECT COUNT(*) AS subscriptions,
 COALESCE(SUM(status IN ('active','trial') AND startsAt<=UTC_TIMESTAMP(3) AND endsAt>UTC_TIMESTAMP(3)),0) AS activeSubscriptions,
 COALESCE(SUM(status IN ('active','trial') AND startsAt<=UTC_TIMESTAMP(3) AND endsAt>UTC_TIMESTAMP(3) AND endsAt<=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY)),0) AS expiring,
 COALESCE(SUM(status<>'cancelled' AND endsAt<=UTC_TIMESTAMP(3)),0) AS expired,
 COALESCE(SUM(status='trial' AND startsAt<=UTC_TIMESTAMP(3) AND endsAt>UTC_TIMESTAMP(3)),0) AS trial FROM dukaan_subscriptions`)
  const [usage] = await rows<{ aiUsage: number }>(
    'SELECT COUNT(*) AS aiUsage FROM dukaan_usage_events WHERE createdAt BETWEEN ? AND ?',
    [f.from, f.to],
  )
  const [voice] = await rows<{ voiceCalls: number }>(
    "SELECT COUNT(*) AS voiceCalls FROM dukaan_voice_sessions WHERE mode<>'test' AND createdAt BETWEEN ? AND ?",
    [f.from, f.to],
  )
  const [paid] = await rows<{ revenue: number }>(
    "SELECT COALESCE(SUM(amountPaid),0) AS revenue FROM dukaan_subscriptions WHERE paymentStatus='paid' AND createdAt BETWEEN ? AND ?",
    [f.from, f.to],
  )
  const growth = await rows<PlatformOverview['growth'][number]>(
    "SELECT DATE_FORMAT(DATE_ADD(createdAt,INTERVAL 330 MINUTE),'%Y-%m-%d') AS date,COUNT(*) AS count FROM dukaan_shops WHERE createdAt BETWEEN ? AND ? GROUP BY date ORDER BY date",
    [f.from, f.to],
  )
  const voiceTrend = await rows<PlatformOverview['voiceTrend'][number]>(
    "SELECT DATE_FORMAT(DATE_ADD(createdAt,INTERVAL 330 MINUTE),'%Y-%m-%d') AS date,COUNT(*) AS count FROM dukaan_voice_sessions WHERE mode<>'test' AND createdAt BETWEEN ? AND ? GROUP BY date ORDER BY date",
    [f.from, f.to],
  )
  const distribution = await rows<PlatformOverview['distribution'][number]>(
    "SELECT p.name AS label,COUNT(*) AS count FROM dukaan_subscriptions sub JOIN dukaan_plans p ON p.id=sub.plan WHERE sub.status IN ('active','trial') AND sub.startsAt<=UTC_TIMESTAMP(3) AND sub.endsAt>UTC_TIMESTAMP(3) GROUP BY p.id,p.name ORDER BY count DESC LIMIT 50",
  )
  const recentURL = new URL(url)
  recentURL.search = '?limit=5'
  const latest = (await platformShops(user, recentURL)).docs
  const activity = (await platformAuditRows(user, recentURL)).docs
  return {
    ...counts,
    ...subs,
    ...usage,
    ...voice,
    ...paid,
    growth,
    distribution,
    voiceTrend,
    latest,
    activity,
  }
}
export async function platformShopDetail(user: Actor, url: URL) {
  requirePlatformActor(user)
  const id = z.string().min(1).max(128).parse(url.searchParams.get('id'))
  const query = new URL(url)
  query.search = ''
  query.searchParams.set('shop', id)
  const shop = (await platformShops(user, query)).docs[0]
  if (!shop) throw new ApiError(404, 'NOT_FOUND', 'Shop not found.')
  const [counts] = await rows<{ products: number; customers: number; bills: number }>(
    `SELECT (SELECT COUNT(*) FROM dukaan_products WHERE shop=?) AS products,(SELECT COUNT(*) FROM dukaan_customers WHERE shop=?) AS customers,(SELECT COUNT(*) FROM dukaan_bills WHERE shop=?) AS bills`,
    [id, id, id],
  )
  const [voice] = await rows<{ voiceCalls: number }>(
    "SELECT COUNT(*) AS voiceCalls FROM dukaan_voice_sessions WHERE shop=? AND mode<>'test' AND createdAt>=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 30 DAY)",
    [id],
  )
  const usage = await platformUsage(user, query),
    subscriptions = await platformSubscriptions(user, query),
    audit = await platformAuditRows(user, query)
  return {
    shop,
    counts: { ...counts, ...voice },
    analytics: usage.analytics,
    subscriptions: subscriptions.docs,
    audit: audit.docs,
  }
}
export async function platformWhatsApp(user: Actor, url: URL) {
  requirePlatformActor(user)
  const f = platformFilters(url)
  const summary = await rows<{ status: string; count: number }>(
    'SELECT status,COUNT(*) AS count FROM dukaan_whatsapp_messages WHERE createdAt BETWEEN ? AND ? GROUP BY status',
    [f.from, f.to],
  )
  const history = await page<{
    id: string
    shopName: string
    status: string
    errorCode: string | null
    updatedAt: string
  }>(
    'm.id,s.name AS shopName,m.status,m.errorCode,m.updatedAt',
    'FROM dukaan_whatsapp_messages m JOIN dukaan_shops s ON s.id=m.shop',
    ['m.createdAt BETWEEN ? AND ?'],
    [f.from, f.to],
    'm.createdAt DESC,m.id',
    f,
  )
  const [receipt] = await rows<{ lastReceipt: string | null }>(
    'SELECT MAX(updatedAt) AS lastReceipt FROM dukaan_whatsapp_receipts',
  )
  return { summary, ...history, ...receipt }
}
