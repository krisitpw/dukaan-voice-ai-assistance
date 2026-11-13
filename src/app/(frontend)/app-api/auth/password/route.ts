import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { getAuth } from '@/lib/mysql/auth'
import { assertSameOrigin } from '@/lib/platform'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    enforceRateLimit(
      `password-reset:${request.headers.get('x-forwarded-for') || 'local'}`,
      5,
      15 * 60000,
    )
    const body = z
      .discriminatedUnion('action', [
        z.object({ action: z.literal('request'), email: z.email() }).strict(),
        z
          .object({
            action: z.literal('reset'),
            token: z.string().min(1).max(500),
            password: z.string().min(12).max(128),
          })
          .strict(),
      ])
      .parse(await readJson(request))
    if (body.action === 'request') {
      if (!process.env.RESEND_API_KEY || !process.env.AUTH_EMAIL_FROM)
        throw new ApiError(
          503,
          'EMAIL_NOT_CONFIGURED',
          'Password reset email is not enabled. Contact support.',
        )
      await getAuth().api.requestPasswordReset({ body: { email: body.email.toLowerCase() } })
      return Response.json({
        ok: true,
        message: 'If this account exists, a password reset email has been sent.',
      })
    }
    await getAuth().api.resetPassword({ body: { token: body.token, newPassword: body.password } })
    return Response.json({ ok: true, message: 'Password updated. Sign in with your new password.' })
  } catch (error) {
    return errorResponse(error)
  }
}
