import { getStore } from '@/lib/mysql/store'
import { z } from 'zod'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import {getAuth,copyAuthCookies} from '@/lib/mysql/auth'
import { assertSameOrigin } from '@/lib/platform'
import { firebaseAuth, firebaseConfiguration, verifyPhoneToken } from '@/lib/firebase-admin'
import { enforceRateLimit } from '@/lib/rate-limit'

export async function GET() {
  try {
    const { config } = await firebaseConfiguration()
    return Response.json({ ok: true, config }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    enforceRateLimit(`phone-login:${request.headers.get('x-forwarded-for')}`, 10, 15 * 60_000)
    const body = z
      .object({ idToken: z.string().min(1).max(10000), link: z.boolean().optional() })
      .parse(await readJson(request))
    const identity = await verifyPhoneToken(body.idToken)
    const payload = await getStore()
    if (body.link) {
      const user = await requireAppUser()
      const duplicate = await payload.find({
        collection: 'users',
        where: { firebaseUid: { equals: identity.uid } },
        limit: 1,
        overrideAccess: true,
      })
      if (duplicate.docs[0] && duplicate.docs[0].id !== user.id)
        throw new ApiError(409, 'PHONE_EXISTS', 'This phone is linked to another account.')
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { firebaseUid: identity.uid, phone: identity.phone_number },
        overrideAccess: true,
      })
      const cookie=await(await firebaseAuth()).createSessionCookie(body.idToken,{expiresIn:5*86400000})
      return Response.json({ok:true},{headers:{'Set-Cookie':`dukaan-phone-session=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=432000${process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https:')?'; Secure':''}`}})
    }
    const users = await payload.find({
      collection: 'users',
      where: { firebaseUid: { equals: identity.uid } },
      limit: 1,
      overrideAccess: true,
    })
    if (!users.docs[0])
      throw new ApiError(
        409,
        'PHONE_NOT_LINKED',
        'Create an account with this verified phone, or sign in with your password and link your phone in Account settings.',
      )
    if (users.docs[0].active === false)
      throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account is disabled.')
    const shopId =
      typeof users.docs[0].shop === 'object' ? users.docs[0].shop?.id : users.docs[0].shop
    if (!shopId) throw new ApiError(403, 'SHOP_REQUIRED', 'Your account is not linked to a shop.')
    const shop = await payload.findByID({
      collection: 'shops',
      id: shopId,
      depth: 0,
      overrideAccess: true,
    })
    if (shop.status === 'suspended')
      throw new ApiError(403, 'SHOP_SUSPENDED', 'This shop is suspended.')
    const cookie = await (
      await firebaseAuth()
    ).createSessionCookie(body.idToken, { expiresIn: 5 * 86400000 })
    const response=Response.json(
      { ok: true },
      {
        headers: {
          'Set-Cookie': `dukaan-phone-session=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=432000${process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https:') ? '; Secure' : ''}`,
        },
      },
    )
    const signedOut=await getAuth().api.signOut({headers:request.headers,asResponse:true})
    copyAuthCookies(signedOut.headers,response.headers)
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
