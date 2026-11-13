import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { getStore } from '@/lib/mysql/store'
import { getPool } from '@/lib/mysql/database'
import { getAuth, copyAuthCookies } from '@/lib/mysql/auth'
import { enforceRateLimit } from '@/lib/rate-limit'
import { verifyPhoneToken } from '@/lib/firebase-admin'
import { assertSameOrigin } from '@/lib/platform'

export async function POST(request: Request) {
  let authId: string | undefined,
    committed = false
  try {
    assertSameOrigin(request)
    enforceRateLimit(`register:${request.headers.get('x-forwarded-for') || 'local'}`, 5, 15 * 60000)
    const body = z
      .object({
        name: z.string().trim().min(1).max(120),
        shopName: z.string().trim().min(1).max(160),
        phone: z
          .string()
          .trim()
          .regex(/^\+?[\d\s()-]{7,20}$/),
        email: z.email().max(180),
        password: z.string().min(8).max(128),
        language: z.enum(['hi', 'hinglish', 'en']).default('hinglish'),
        businessType: z.enum(['kirana', 'general', 'pharmacy', 'other']).default('kirana'),
        idToken: z.string().max(10000).optional(),
      })
      .strict()
      .parse(await readJson(request))
    const store = await getStore()
    const settings = (
      await store.find({
        collection: 'platform-settings',
        where: { key: { equals: 'platform' } },
        limit: 1,
        overrideAccess: true,
      })
    ).docs[0]
    if (settings?.registrationEnabled === false)
      throw new ApiError(403, 'REGISTRATION_DISABLED', 'New registrations are temporarily paused.')
    const identity = body.idToken ? await verifyPhoneToken(body.idToken) : null
    const normalizedPhone = body.phone.startsWith('+')
      ? body.phone.replace(/[\s()-]/g, '')
      : `+91${body.phone.replace(/\D/g, '')}`
    if (identity && identity.phone_number !== normalizedPhone)
      throw new ApiError(422, 'PHONE_MISMATCH', 'Verified phone must match the registration phone.')
    const email = body.email.toLowerCase(),
      auth = getAuth()
    const signup = await auth.api.signUpEmail({
      body: { name: body.name, email, password: body.password },
      asResponse: true,
    })
    if (!signup.ok)
      throw new ApiError(
        signup.status === 422 ? 409 : signup.status,
        'REGISTRATION_FAILED',
        'Account could not be created. Check your details or sign in if already registered.',
      )
    const account = (await signup.json()) as { user: { id: string } }
    authId = account.user.id
    await store.transaction(async (tx) => {
      await tx.createProfile('users', authId!, {
        name: body.name,
        email,
        role: 'owner',
        language: body.language,
        active: true,
        phone: identity?.phone_number || normalizedPhone,
        firebaseUid: identity?.uid,
      })
      const shop = await tx.create({
        collection: 'shops',
        data: {
          name: body.shopName,
          phone: normalizedPhone,
          owner: authId,
          businessType: body.businessType,
          cloudSyncEnabled: true,
        },
        overrideAccess: true,
      })
      await tx.update({
        collection: 'users',
        id: authId!,
        data: { shop: shop.id },
        overrideAccess: true,
      })
      const plan = (
        await tx.find({
          collection: 'plans',
          where: { code: { equals: 'free-trial' }, active: { equals: true } },
          limit: 1,
          overrideAccess: true,
        })
      ).docs[0]
      if (plan) {
        const start = new Date()
        await tx.create({
          collection: 'subscriptions',
          data: {
            shop: shop.id,
            plan: plan.id,
            status: 'trial',
            startsAt: start.toISOString(),
            endsAt: new Date(start.getTime() + plan.durationDays * 86400000).toISOString(),
            paymentStatus: 'waived',
            amountPaid: 0,
          },
          overrideAccess: true,
        })
      }
    })
    committed = true
    const response = Response.json(
      { ok: true, user: { id: authId, email, name: body.name } },
      { status: 201 },
    )
    response.headers.append('Set-Cookie',`dukaan-phone-session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https:')?'; Secure':''}`)
    copyAuthCookies(signup.headers, response.headers)
    return response
  } catch (error) {
    if (authId && !committed) {
      // Framework account/session rows cascade from its user; domain transaction already rolled back.
      await getPool().execute('DELETE FROM dukaan_shop_auth_user WHERE id=?', [authId])
    }
    return errorResponse(error)
  }
}
