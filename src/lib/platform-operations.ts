import 'server-only'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { getStore, type Actor, type MySQLStore } from './mysql/store'
import { getPool } from './mysql/database'
import { getAuth, withPasswordSetupDelivery } from './mysql/auth'
import { requirePlatformActor } from './platform-data'
import { ApiError } from './api-error'
import { customerPhone, customerPhoneCandidates } from './customer-phone'
import type { RowDataPacket } from 'mysql2/promise'

const id = z.string().min(1).max(128)
const phone = z
  .string()
  .trim()
  .max(30)
  .transform(customerPhone)
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use a valid international mobile number.'))
export const shopProfileInput = z
  .object({
    id,
    name: z.string().trim().min(1).max(160),
    phone,
    address: z.string().trim().max(500),
    gstin: z.string().trim().max(20),
    businessType: z.enum(['kirana', 'general', 'pharmacy', 'other']),
  })
  .strict()
export const provisionShopInput = z
  .object({
    ownerName: z.string().trim().min(1).max(120),
    email: z
      .email()
      .max(180)
      .transform((s) => s.toLowerCase()),
    ownerPhone: phone,
    shopName: z.string().trim().min(1).max(160),
    shopPhone: phone,
    address: z.string().trim().max(500),
    gstin: z.string().trim().max(20),
    businessType: z.enum(['kirana', 'general', 'pharmacy', 'other']),
    plan: id,
    startsAt: z.iso.datetime({ offset: true }),
    paymentStatus: z.enum(['paid', 'waived']),
    amountPaid: z.number().finite().nonnegative(),
    paymentReference: z.string().trim().min(1).max(180),
    delivery: z.enum(['manual', 'email']),
    confirmed: z.literal(true),
  })
  .strict()
  .refine(
    (data) => data.paymentStatus === 'paid' || data.amountPaid === 0,
    'A waived subscription cannot record a payment.',
  )
export const subscriptionActionInput = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('assign'),
      shop: id,
      plan: id,
      startsAt: z.iso.datetime({ offset: true }),
      paymentStatus: z.enum(['paid', 'waived']),
      amountPaid: z.number().finite().nonnegative(),
      paymentReference: z.string().trim().min(1).max(180),
      confirmed: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal('extend'),
      id,
      endsAt: z.iso.datetime({ offset: true }),
      expectedEndsAt: z.iso.datetime({ offset: true }),
      reason: z.string().trim().min(5).max(180),
      confirmed: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal('cancel'),
      id,
      reason: z.string().trim().min(5).max(180),
      confirmed: z.literal(true),
    })
    .strict(),
])
async function audit(
  tx: MySQLStore,
  user: Actor,
  action: string,
  shop: string | undefined,
  metadata: Record<string, unknown>,
) {
  await tx.create({
    collection: 'platform-audit-logs',
    overrideAccess: true,
    data: { actor: String(user.id), action, shop, metadata },
  })
}
async function assign(
  tx: MySQLStore,
  user: Actor,
  input: {
    shop: string
    plan: string
    startsAt: string
    paymentStatus: 'paid' | 'waived'
    amountPaid: number
    paymentReference: string
  },
) {
  const plan = await tx.findByID({
    collection: 'plans',
    id: input.plan,
    user,
    overrideAccess: false,
    depth: 0,
  })
  await tx.findByID({ collection: 'shops', id: input.shop, user, overrideAccess: false, depth: 0 })
  if (!plan.active) throw new ApiError(422, 'INACTIVE_PLAN', 'Choose an active plan.')
  if (input.paymentStatus === 'waived' && input.amountPaid !== 0)
    throw new ApiError(
      422,
      'INVALID_PAYMENT',
      'A waived subscription must have zero amount received.',
    )
  if (plan.billingCycle === 'trial') {
    const previous = await tx.count({
      collection: 'subscriptions',
      user,
      overrideAccess: false,
      where: { shop: { equals: input.shop }, plan: { equals: plan.id } },
    })
    if (previous.totalDocs)
      throw new ApiError(409, 'TRIAL_ALREADY_USED', 'This shop has already used this trial plan.')
  }
  const startsAt = new Date(input.startsAt),
    endsAt = new Date(startsAt.getTime() + plan.durationDays * 86400000)
  if (endsAt <= new Date() || startsAt.getTime() > Date.now() + 366 * 86400000)
    throw new ApiError(
      422,
      'INVALID_START',
      'Choose a start date whose plan period is valid and begins within a year.',
    )
  const connection = tx.getTransactionConnection()
  // A deliberate assignment/change replaces overlapping entitlements; retain all history.
  const [existing] = await connection.query<RowDataPacket[]>(
    "SELECT id,startsAt,endsAt FROM dukaan_subscriptions WHERE shop=? AND status IN ('active','trial') AND startsAt<? AND endsAt>? FOR UPDATE",
    [input.shop, endsAt, startsAt],
  )
  for (const item of existing)
    await tx.update({
      collection: 'subscriptions',
      id: item.id,
      // A future replacement must not end the currently valid entitlement today.
      data:
        startsAt > new Date() && new Date(item.startsAt) < startsAt
          ? { endsAt: startsAt.toISOString() }
          : { status: 'cancelled' },
      user,
      overrideAccess: false,
    })
  const doc = await tx.create({
    collection: 'subscriptions',
    user,
    overrideAccess: false,
    data: {
      shop: input.shop,
      plan: input.plan,
      paymentStatus: input.paymentStatus,
      amountPaid: input.amountPaid,
      paymentReference: input.paymentReference,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      status: plan.billingCycle === 'trial' ? 'trial' : 'active',
      activatedBy: String(user.id),
    },
  })
  await audit(tx, user, 'subscription.assign', input.shop, {
    id: doc.id,
    plan: plan.id,
    paymentStatus: input.paymentStatus,
    amountPaid: input.amountPaid,
    replaced: existing.map((r) => ({ id: r.id, previousEndsAt: new Date(r.endsAt).toISOString() })),
  })
  return doc
}
export async function manageSubscription(user: Actor, raw: unknown, base?: MySQLStore) {
  requirePlatformActor(user)
  const input = subscriptionActionInput.parse(raw),
    store = base || (await getStore())
  return store.transaction(async (tx) => {
    const connection = tx.getTransactionConnection()
    const target =
      input.action === 'assign'
        ? input.shop
        : String(
            (
              await tx.findByID({
                collection: 'subscriptions',
                id: input.id,
                user,
                overrideAccess: false,
                depth: 0,
              })
            ).shop,
          )
    await connection.query('SELECT id FROM dukaan_shops WHERE id=? FOR UPDATE', [target])
    if (input.action === 'assign') return assign(tx, user, input)
    await connection.query('SELECT id FROM dukaan_subscriptions WHERE id=? FOR UPDATE', [input.id])
    const before = await tx.findByID({
      collection: 'subscriptions',
      id: input.id,
      user,
      overrideAccess: false,
      depth: 0,
    })
    if (input.action === 'cancel') {
      if (before.status === 'cancelled')
        throw new ApiError(409, 'ALREADY_CANCELLED', 'This subscription is already cancelled.')
      const doc = await tx.update({
        collection: 'subscriptions',
        id: input.id,
        data: { status: 'cancelled' },
        user,
        overrideAccess: false,
      })
      await audit(tx, user, 'subscription.cancel', target, { id: input.id, reason: input.reason })
      return doc
    }
    if (before.status === 'cancelled' || !['paid', 'waived'].includes(before.paymentStatus))
      throw new ApiError(
        409,
        'INVALID_SUBSCRIPTION',
        'Cancelled or unpaid subscriptions cannot be extended.',
      )
    if (new Date(before.endsAt).getTime() !== new Date(input.expectedEndsAt).getTime())
      throw new ApiError(409, 'STALE_SUBSCRIPTION', 'The expiry changed. Refresh before extending.')
    const end = new Date(input.endsAt)
    if (
      end <= new Date(before.endsAt) ||
      end <= new Date() ||
      end.getTime() - new Date(before.startsAt).getTime() > 3660 * 86400000
    )
      throw new ApiError(
        422,
        'INVALID_END',
        'Choose a later future expiry within the supported ten-year window.',
      )
    const plan = await tx.findByID({
      collection: 'plans',
      id: String(before.plan),
      user,
      overrideAccess: false,
      depth: 0,
    })
    if (!plan.active) throw new ApiError(422, 'INACTIVE_PLAN', 'This plan is inactive.')
    const [overlap] = await connection.query<RowDataPacket[]>(
      "SELECT id FROM dukaan_subscriptions WHERE shop=? AND id<>? AND status IN ('active','trial') AND startsAt<? AND endsAt>? LIMIT 1",
      [target, input.id, end, new Date(before.endsAt)],
    )
    if (overlap.length)
      throw new ApiError(
        409,
        'OVERLAPPING_SUBSCRIPTION',
        'Another assignment overlaps this extension. Manage that assignment first.',
      )
    const doc = await tx.update({
      collection: 'subscriptions',
      id: input.id,
      data: {
        endsAt: end.toISOString(),
        status: plan.billingCycle === 'trial' ? 'trial' : 'active',
      },
      user,
      overrideAccess: false,
    })
    await audit(tx, user, 'subscription.extend', target, {
      id: input.id,
      previousEndsAt: before.endsAt,
      endsAt: end.toISOString(),
      reason: input.reason,
    })
    return doc
  })
}
export async function updatePlatformShop(user: Actor, raw: unknown) {
  requirePlatformActor(user)
  const { id, ...data } = shopProfileInput.parse(raw)
  return (await getStore()).transaction(async (tx) => {
    const doc = await tx.update({ collection: 'shops', id, data, overrideAccess: true })
    await audit(tx, user, 'shop.profile.update', id, { fields: Object.keys(data) })
    return doc
  })
}
/** Reuse Better Auth delivery/hash/token lifecycle, never create our own session/token store. */
async function setupAccess(
  email: string,
  delivery: 'manual' | 'email',
  capture: (token: string) => void,
) {
  if (delivery === 'email' && (!process.env.RESEND_API_KEY || !process.env.AUTH_EMAIL_FROM))
    throw new ApiError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery is not configured. Choose secure manual delivery.',
    )
  let setupURL: string | undefined
  await withPasswordSetupDelivery(
    async ({ token, email: target }) => {
      if (target.toLowerCase() !== email.toLowerCase())
        throw new ApiError(500, 'SETUP_FAILED', 'Account setup could not be prepared.')
      capture(token)
      if (delivery === 'manual') {
        const url = new URL('/', process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000')
        url.searchParams.set('resetToken', token)
        setupURL = url.href
        return true
      }
      return false
    },
    () => getAuth('shop').api.requestPasswordReset({ body: { email } }),
  )
  return {
    delivery,
    setupURL,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    message:
      delivery === 'manual'
        ? 'Copy this one-use setup link and share it privately with the owner. It expires in one hour.'
        : 'The email service accepted the setup email. Delivery to the inbox is not yet verified.',
  }
}
export async function provisionPlatformShop(user: Actor, raw: unknown) {
  requirePlatformActor(user)
  const input = provisionShopInput.parse(raw),
    store = await getStore(),
    auth = getAuth('shop')
  const guard = await getPool().getConnection()
  let authId: string | undefined,
    setupToken: string | undefined,
    committed = false,
    locked = false
  try {
    const [lock] = await guard.query<RowDataPacket[]>(
      "SELECT GET_LOCK(CONCAT(DATABASE(),':platform-provision'),10) AS acquired",
    )
    if (!lock[0]?.acquired)
      throw new ApiError(
        409,
        'PROVISION_BUSY',
        'Another account is being provisioned. Retry shortly.',
      )
    locked = true
    const duplicates = await store.find({
      collection: 'users',
      overrideAccess: true,
      depth: 0,
      limit: 1,
      where: {
        or: [
          { email: { equals: input.email } },
          { phone: { in: customerPhoneCandidates(input.ownerPhone) } },
        ],
      },
    })
    if (duplicates.totalDocs)
      throw new ApiError(
        409,
        'DUPLICATE_OWNER',
        'An account already uses that email or mobile number.',
      )
    const created = await auth.api.signUpEmail({
      body: {
        email: input.email,
        name: input.ownerName,
        password: randomBytes(48).toString('base64url'),
      },
    })
    authId = created.user.id
    // Signup sessions belong to the newly created owner, never to this administrator.
    await guard.execute('DELETE FROM dukaan_shop_auth_session WHERE userId=?', [authId])
    const result = await store.transaction(async (tx) => {
      await tx.createProfile('users', authId!, {
        name: input.ownerName,
        email: input.email,
        phone: input.ownerPhone,
        active: true,
        role: 'owner',
        language: 'hinglish',
      })
      const shop = await tx.create({
        collection: 'shops',
        overrideAccess: true,
        data: {
          name: input.shopName,
          owner: authId,
          phone: input.shopPhone,
          address: input.address,
          gstin: input.gstin,
          businessType: input.businessType,
        },
      })
      await tx.update({
        collection: 'users',
        id: authId!,
        overrideAccess: true,
        data: { shop: shop.id },
      })
      const subscription = await assign(tx, user, {
        shop: shop.id,
        plan: input.plan,
        startsAt: input.startsAt,
        paymentStatus: input.paymentStatus,
        amountPaid: input.amountPaid,
        paymentReference: input.paymentReference,
      })
      const access = await setupAccess(input.email, input.delivery, (token) => {
        setupToken = token
      })
      if (!setupToken)
        throw new ApiError(500, 'SETUP_FAILED', 'Account setup could not be prepared.')
      await audit(tx, user, 'shop.provision', shop.id, {
        owner: authId,
        plan: input.plan,
        delivery: input.delivery,
      })
      return { shopId: shop.id, subscriptionId: subscription.id, access }
    })
    committed = true
    return result
  } catch (error) {
    if (authId && !committed) {
      if (setupToken)
        await (
          await auth.$context
        ).internalAdapter.deleteVerificationByIdentifier(`reset-password:${setupToken}`)
      await guard.execute('DELETE FROM dukaan_shop_auth_user WHERE id=?', [authId])
    }
    if (error instanceof ApiError || error instanceof z.ZodError) throw error
    throw new ApiError(
      409,
      'PROVISION_FAILED',
      'Account creation failed. Check for an existing account and retry. No provisioning success was recorded.',
    )
  } finally {
    try {
      if (locked) await guard.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(),':platform-provision'))")
    } finally {
      guard.release()
    }
  }
}
export async function resetPlatformShopAccess(user: Actor, raw: unknown) {
  requirePlatformActor(user)
  const input = z
    .object({ id, delivery: z.enum(['manual', 'email']), confirmed: z.literal(true) })
    .strict()
    .parse(raw)
  const store = await getStore(),
    shop = await store.findByID({
      collection: 'shops',
      id: input.id,
      user,
      overrideAccess: false,
      depth: 0,
    })
  const owner = await store.findByID({
    collection: 'users',
    id: String(shop.owner),
    user,
    overrideAccess: false,
    depth: 0,
  })
  let token: string | undefined
  try {
    const access = await setupAccess(owner.email, input.delivery, (value) => {
      token = value
    })
    if (!token)
      throw new ApiError(
        409,
        'AUTH_ACCOUNT_MISSING',
        'The owner does not have a password account. No setup link was created.',
      )
    await audit(store, user, 'shop.access.reset', shop.id, {
      owner: owner.id,
      delivery: input.delivery,
    })
    return access
  } catch (error) {
    if (token)
      await (
        await getAuth('shop').$context
      ).internalAdapter.deleteVerificationByIdentifier(`reset-password:${token}`)
    throw error
  }
}
