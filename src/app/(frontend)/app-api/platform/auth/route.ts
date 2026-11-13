import { z } from 'zod'
import { headers } from 'next/headers'
import { getStore } from '@/lib/mysql/store'
import { getAuth, copyAuthCookies } from '@/lib/mysql/auth'
import { errorResponse, readJson, ApiError } from '@/lib/app-auth'
import { assertSameOrigin, platformAudit, requireSuperadmin } from '@/lib/platform'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function GET() {
  try {
    const user = await requireSuperadmin()
    return Response.json(
      {
        ok: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          canReadBusinessRecords: user.canReadBusinessRecords,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    enforceRateLimit(
      `platform-login:${request.headers.get('x-forwarded-for') || 'local'}`,
      5,
      15 * 60000,
    )
    const data = z
      .object({ email: z.email(), password: z.string().min(1).max(128) })
      .strict()
      .parse(await readJson(request))
    const user = (
      await (
        await getStore()
      ).find({
        collection: 'superadmins',
        where: { email: { equals: data.email.toLowerCase() } },
        depth: 0,
        limit: 1,
        overrideAccess: true,
      })
    ).docs[0]
    const result = await getAuth('platform').api.signInEmail({
      body: data,
      headers: request.headers,
      asResponse: true,
    })
    if (!result.ok || !user?.active)
      throw new ApiError(401, 'INVALID_LOGIN', 'Invalid administrator credentials.')
    await platformAudit(user, 'session.login')
    const response = Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    copyAuthCookies(result.headers, response.headers)
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request)
    await requireSuperadmin()
    const auth = getAuth('platform'),
      requestHeaders = await headers()
    await auth.api.revokeSessions({ headers: requestHeaders })
    const result = await auth.api.signOut({ headers: requestHeaders, asResponse: true })
    const response = Response.json({ ok: true })
    copyAuthCookies(result.headers, response.headers)
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
