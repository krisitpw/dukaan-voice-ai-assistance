import { headers, cookies } from 'next/headers'
import { getAuth, copyAuthCookies } from '@/lib/mysql/auth'
import { getAppUser, errorResponse } from '@/lib/app-auth'
import { assertSameOrigin } from '@/lib/platform'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const auth = getAuth(),
      requestHeaders = await headers()
    if (await auth.api.getSession({ headers: requestHeaders }))
      await auth.api.revokeSessions({ headers: requestHeaders })
    if ((await cookies()).get('dukaan-phone-session')) {
      const user = await getAppUser()
      if (user?.firebaseUid) {
        const { firebaseAuth } = await import('@/lib/firebase-admin')
        await (await firebaseAuth()).revokeRefreshTokens(user.firebaseUid)
      }
    }
    const result = await auth.api.signOut({ headers: requestHeaders, asResponse: true })
    const response = Response.json({ ok: true })
    copyAuthCookies(result.headers, response.headers)
    response.headers.append(
      'Set-Cookie',
      `dukaan-phone-session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https:') ? '; Secure' : ''}`,
    )
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
