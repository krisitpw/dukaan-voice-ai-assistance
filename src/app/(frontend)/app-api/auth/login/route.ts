import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { getAuth, copyAuthCookies } from '@/lib/mysql/auth'
import { getStore } from '@/lib/mysql/store'
import { assertSameOrigin } from '@/lib/platform'
import { enforceRateLimit } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    enforceRateLimit(`login:${request.headers.get('x-forwarded-for') || 'local'}`, 10, 15 * 60000)
    const data = z
      .object({ email: z.string().trim().min(1).max(180), password: z.string().min(1).max(128) })
      .strict()
      .parse(await readJson(request))
    const store = await getStore(),
      identifier = data.email.toLowerCase()
    const where = identifier.includes('@')
      ? { email: { equals: identifier } }
      : {
          phone: {
            equals: identifier.startsWith('+')
              ? identifier.replace(/[\s()-]/g, '')
              : `+91${identifier.replace(/\D/g, '')}`,
          },
        }
    const profile = (
      await store.find({ collection: 'users', where, limit: 1, depth: 0, overrideAccess: true })
    ).docs[0]
    const result = await getAuth().api.signInEmail({
      body: { email: profile?.email || identifier, password: data.password },
      headers: request.headers,
      asResponse: true,
    })
    if (!result.ok || !profile?.active)
      throw new ApiError(401, 'INVALID_LOGIN', 'Email or password is incorrect.')
    const shopId = typeof profile.shop === 'object' ? profile.shop?.id : profile.shop
    if (!shopId) throw new ApiError(403, 'SHOP_REQUIRED', 'Your account is not linked to a shop.')
    const shop = await store.findByID({
      collection: 'shops',
      id: shopId,
      overrideAccess: true,
      depth: 0,
    })
    if (shop.status === 'suspended')
      throw new ApiError(403, 'SHOP_SUSPENDED', 'This shop is suspended.')
    const response = Response.json({
      ok: true,
      user: { id: profile.id, email: profile.email, name: profile.name },
    })
    response.headers.append('Set-Cookie',`dukaan-phone-session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https:')?'; Secure':''}`)
    copyAuthCookies(result.headers, response.headers)
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
