import { getStore, type Where } from '@/lib/mysql/store'
import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { assertSameOrigin, platformAudit, requireSuperadmin } from '@/lib/platform'
import { planInput, integrationInput } from '@/lib/platform-validation'
import { enforceRateLimit } from '@/lib/rate-limit'
import { providerStatus, type Provider } from '@/lib/provider-manager'
import {
  credentialStatus,
  saveProviderCredentials,
  validateCredentialInput,
} from '@/lib/provider-credentials'
import { modelIssue } from '@/lib/provider-catalog'
import { relationId } from '@/lib/tenant-integrity'
import { deleteIntegration } from '@/lib/delete-integration'
import {
  platformOverview,
  platformShops,
  platformSubscriptions,
  platformShopDetail,
  platformUsage,
  platformAuditRows,
  platformWhatsApp,
} from '@/lib/platform-data'
import {
  provisionPlatformShop,
  updatePlatformShop,
  manageSubscription,
  resetPlatformShopAccess,
} from '@/lib/platform-operations'

const collections = {
  shops: 'shops',
  users: 'users',
  plans: 'plans',
  subscriptions: 'subscriptions',
  integrations: 'platform-integrations',
  audit: 'platform-audit-logs',
  usage: 'usage-events',
  settings: 'platform-settings',
} as const
type Context = { params: Promise<{ resource: string }> }
export async function DELETE(request: Request, context: Context) {
  try {
    assertSameOrigin(request)
    const user = await requireSuperadmin()
    enforceRateLimit(`platform-delete:${user.id}`, 20)
    const { resource } = await context.params
    if (resource !== 'integrations')
      throw new ApiError(405, 'NOT_ALLOWED', 'Only integration entries can be deleted here.')
    const { id } = z
      .object({ id: z.string().min(1).max(100) })
      .strict()
      .parse(await readJson(request))
    await deleteIntegration(await getStore(), user, id)
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return errorResponse(error)
  }
}
function resolve(resource: string) {
  if (!Object.hasOwn(collections, resource))
    throw new ApiError(404, 'NOT_FOUND', 'Unknown platform resource.')
  return collections[resource as keyof typeof collections]
}
export async function GET(request: Request, context: Context) {
  try {
    const user = await requireSuperadmin()
    const { resource } = await context.params
    const payload = await getStore()
    const consoleReads = {
      'console-overview': platformOverview,
      'console-shops': platformShops,
      'console-subscriptions': platformSubscriptions,
      'shop-detail': platformShopDetail,
      'console-usage': platformUsage,
      'console-audit': platformAuditRows,
      'whatsapp-activity': platformWhatsApp,
    } as const
    if (Object.hasOwn(consoleReads, resource)) {
      const result = await consoleReads[resource as keyof typeof consoleReads](
        user,
        new URL(request.url),
      )
      return Response.json(
        { ok: true, ...result },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    }
    if (resource === 'overview') {
      const [shops, users, subscriptions, usage, latest] = await Promise.all([
        payload.count({ collection: 'shops', overrideAccess: false, user }),
        payload.count({
          collection: 'users',
          where: { active: { equals: true } },
          overrideAccess: false,
          user,
        }),
        payload.count({
          collection: 'subscriptions',
          where: {
            and: [
              { status: { in: ['active', 'trial'] } },
              { endsAt: { greater_than: new Date().toISOString() } },
            ],
          },
          overrideAccess: false,
          user,
        }),
        payload.count({ collection: 'usage-events', overrideAccess: false, user }),
        payload.find({
          collection: 'shops',
          limit: 5,
          sort: '-createdAt',
          depth: 1,
          overrideAccess: false,
          user,
        }),
      ])
      // Revenue is based on actual paid activations, not plan prices.
      const month = new Date()
      month.setUTCDate(1)
      month.setUTCHours(0, 0, 0, 0)
      let revenue = 0,
        page = 1
      do {
        const paid = await payload.find({
          collection: 'subscriptions',
          depth: 0,
          limit: 100,
          page,
          user,
          overrideAccess: false,
          where: {
            and: [
              { paymentStatus: { equals: 'paid' } },
              { createdAt: { greater_than_equal: month.toISOString() } },
            ],
          },
        })
        revenue += paid.docs.reduce((sum, item) => sum + Number(item.amountPaid || 0), 0)
        if (!paid.hasNextPage) break
        page++
      } while (true)
      return Response.json(
        {
          ok: true,
          shops: shops.totalDocs,
          activeUsers: users.totalDocs,
          subscriptions: subscriptions.totalDocs,
          aiUsage: usage.totalDocs,
          revenue,
          latest: latest.docs,
        },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const url = new URL(request.url)
    const search = (url.searchParams.get('search') || '').slice(0, 100)
    const status = url.searchParams.get('status')
    const collection = resolve(resource)
    const filters: Where[] = []
    if (search) filters.push({ name: { contains: search } })
    if (status && ['active', 'suspended'].includes(status))
      filters.push({ status: { equals: status } })
    const extra: Where[] = []
    if (resource === 'plans' && search) extra.push({ name: { contains: search } })
    if (resource === 'integrations') {
      const provider = url.searchParams.get('provider')?.slice(0, 80)
      const capability = url.searchParams.get('capability')?.slice(0, 20)
      if (provider) extra.push({ provider: { equals: provider } })
      if (capability) extra.push({ capability: { equals: capability } })
      if (search) extra.push({ provider: { contains: search } })
    }
    const where: Where | undefined =
      resource === 'shops' && filters.length
        ? { and: filters }
        : extra.length
          ? { and: extra }
          : undefined
    const result = await payload.find({
      collection,
      limit: 50,
      page: Math.max(1, Number(url.searchParams.get('page')) || 1),
      sort: '-createdAt',
      depth: 1,
      user,
      overrideAccess: false,
      where,
    })
    const credentials =
      resource === 'integrations'
        ? await Promise.all(
            result.docs.map(async (doc) => {
              const integration = doc as unknown as { id: string; provider: string }
              return {
                id: integration.id,
                configured: (await credentialStatus(integration.provider)).configured,
              }
            }),
          )
        : undefined
    return Response.json(
      { ok: true, ...result, credentials },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: Request, context: Context) {
  try {
    assertSameOrigin(request)
    const user = await requireSuperadmin()
    enforceRateLimit(`platform-write:${user.id}`, 40)
    const { resource } = await context.params
    const body = await readJson(request)
    const operations = {
      'provision-shop': provisionPlatformShop,
      'shop-profile': updatePlatformShop,
      'subscription-action': manageSubscription,
      'shop-access': resetPlatformShopAccess,
    } as const
    if (Object.hasOwn(operations, resource)) {
      const result = await operations[resource as keyof typeof operations](user, body)
      return Response.json(
        { ok: true, ...(resource === 'shop-access' ? { access: result } : { doc: result }) },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    }
    const id = z.string().min(1).optional().parse(body.id)
    const { id: _, ...input } = body
    const payload = await getStore()
    if (resource === 'shops') {
      if (!id) throw new ApiError(422, 'VALIDATION_ERROR', 'Shop ID is required.')
      const data = z
        .object({ status: z.enum(['active', 'suspended']) })
        .strict()
        .parse(input)
      await payload.transaction(async (tx) => {
        await tx.update({ collection: 'shops', id, data, overrideAccess: true })
        await tx.create({
          collection: 'platform-audit-logs',
          overrideAccess: true,
          data: { actor: user.id, action: `shop.${data.status}`, shop: id },
        })
      })
    } else if (resource === 'subscriptions') {
      const data = z
        .object({
          shop: z.string().min(1),
          plan: z.string().min(1),
          paymentStatus: z.enum(['paid', 'waived', 'unpaid', 'failed']),
          amountPaid: z.number().nonnegative(),
          paymentReference: z.string().max(180),
        })
        .strict()
        .parse(input)
      const plan = await payload.findByID({
        collection: 'plans',
        id: data.plan,
        user,
        overrideAccess: false,
      })
      if (!plan.active) throw new ApiError(422, 'INACTIVE_PLAN', 'This plan is inactive.')
      await payload.findByID({ collection: 'shops', id: data.shop, user, overrideAccess: false })
      const now = new Date()
      if (['unpaid', 'failed'].includes(data.paymentStatus))
        throw new ApiError(
          422,
          'PAYMENT_REQUIRED',
          'Manual activation requires a paid or waived payment status.',
        )
      await payload.transaction(async (tx) => {
        await tx
          .getTransactionConnection()
          .query('SELECT id FROM dukaan_shops WHERE id=? FOR UPDATE', [data.shop])
        const doc = await tx.create({
          collection: 'subscriptions',
          data: {
            ...data,
            startsAt: now.toISOString(),
            endsAt: new Date(now.getTime() + plan.durationDays * 86400000).toISOString(),
            status: plan.billingCycle === 'trial' ? 'trial' : 'active',
            activatedBy: user.id,
          },
          user,
          overrideAccess: false,
        })
        await tx.create({
          collection: 'platform-audit-logs',
          overrideAccess: true,
          data: {
            actor: user.id,
            action: 'subscription.activate',
            shop: data.shop,
            metadata: { id: doc.id, plan: data.plan },
          },
        })
      })
    } else if (resource === 'integrations') {
      const { credentials: submittedCredentials, ...metadata } = input
      const data = integrationInput.parse(metadata)
      const issue = modelIssue(data.provider, data.capability, data.model)
      if (issue) throw new ApiError(422, 'INVALID_MODEL', issue)
      const values = submittedCredentials === undefined ? {} : submittedCredentials
      if (submittedCredentials !== undefined) validateCredentialInput(data.provider, values)
      const saved = await payload.transaction(async (tx) => {
        const connection = tx.getTransactionConnection()
        await connection.query(
          "SELECT id FROM dukaan_platform_settings WHERE `key`='platform' FOR UPDATE",
        )
        if (data.isDefault) {
          const defaults = await tx.find({
            collection: 'platform-integrations',
            pagination: false,
            user,
            overrideAccess: false,
            where: { capability: { equals: data.capability }, isDefault: { equals: true } },
          })
          for (const item of defaults.docs)
            if (item.id !== id)
              await tx.update({
                collection: 'platform-integrations',
                id: item.id,
                data: { isDefault: false },
                user,
                overrideAccess: false,
              })
        }
        const doc = id
          ? await tx.update({
              collection: 'platform-integrations',
              id,
              data: { ...data, lastStatus: 'untested', lastTestedAt: null, lastError: '' },
              user,
              overrideAccess: false,
            })
          : await tx.create({
              collection: 'platform-integrations',
              data,
              user,
              overrideAccess: false,
            })
        const changedFields = await saveProviderCredentials(
          data.provider,
          values,
          String(user.id),
          connection,
        )
        await tx.create({
          collection: 'platform-audit-logs',
          overrideAccess: true,
          data: {
            actor: user.id,
            action: `integrations.${id ? 'update' : 'create'}`,
            metadata: {
              id: doc.id,
              provider: data.provider,
              fields: Object.keys(data),
              credentialFields: changedFields,
            },
          },
        })
        return doc
      })
      return Response.json({ ok: true, doc: saved }, { headers: { 'Cache-Control': 'no-store' } })
    } else if (resource === 'plans') {
      const data = planInput.parse(input)
      await payload.transaction(async (tx) => {
        const doc = id
          ? await tx.update({ collection: 'plans', id, data, user, overrideAccess: false })
          : await tx.create({ collection: 'plans', data, user, overrideAccess: false })
        await tx.create({
          collection: 'platform-audit-logs',
          overrideAccess: true,
          data: {
            actor: user.id,
            action: `plans.${id ? 'update' : 'create'}`,
            metadata: { id: doc.id, fields: Object.keys(data) },
          },
        })
      })
    } else if (resource === 'settings') {
      const data = z
        .object({
          registrationEnabled: z.boolean(),
          supportEmail: z.union([z.email(), z.literal('')]),
          maintenanceMessage: z.string().max(500),
        })
        .strict()
        .parse(input)
      const existing = await payload.find({
        collection: 'platform-settings',
        where: { key: { equals: 'platform' } },
        limit: 1,
        user,
        overrideAccess: false,
      })
      await payload.transaction(async (tx) => {
        if (existing.docs[0])
          await tx.update({
            collection: 'platform-settings',
            id: existing.docs[0].id,
            data,
            user,
            overrideAccess: false,
          })
        else
          await tx.create({
            collection: 'platform-settings',
            data: { key: 'platform', ...data },
            user,
            overrideAccess: false,
          })
        await tx.create({
          collection: 'platform-audit-logs',
          overrideAccess: true,
          data: {
            actor: user.id,
            action: 'settings.update',
            metadata: { fields: Object.keys(data) },
          },
        })
      })
    } else if (resource === 'business-access') {
      if (!user.canReadBusinessRecords)
        throw new ApiError(403, 'FORBIDDEN', 'Your account is not granted business record access.')
      const data = z
        .object({
          shop: z.string().min(1),
          reason: z.string().trim().min(10).max(500),
          resource: z.enum(['products', 'customers', 'bills', 'expenses', 'payments']),
        })
        .strict()
        .parse(input)
      await platformAudit(user, 'business.read', data.shop, {
        reason: data.reason,
        resource: data.resource,
      })
      const result = await payload.find({
        collection: data.resource,
        depth: 0,
        limit: 50,
        where: { shop: { equals: data.shop } },
        overrideAccess: true,
      })
      if (result.docs.some((doc) => String(relationId(doc.shop)) !== data.shop))
        throw new ApiError(500, 'ISOLATION_ERROR', 'Access rejected.')
      return Response.json(
        { ok: true, docs: result.docs },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    } else throw new ApiError(405, 'NOT_ALLOWED', 'This resource is read-only.')
    return Response.json({ ok: true })
  } catch (error) {
    return errorResponse(error)
  }
}
