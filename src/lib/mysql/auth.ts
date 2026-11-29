import 'server-only'
import { betterAuth } from 'better-auth'
import { getPool } from './database'
import { AsyncLocalStorage } from 'node:async_hooks'

const passwordSetupDelivery = new AsyncLocalStorage<
  (data: { token: string; email: string }) => Promise<boolean>
>()
/** Request-local delivery override for an authenticated platform provisioning operation. */
export function withPasswordSetupDelivery<T>(
  deliver: (data: { token: string; email: string }) => Promise<boolean>,
  run: () => Promise<T>,
) {
  return passwordSetupDelivery.run(deliver, run)
}

export type Realm = 'shop' | 'platform'
type AppAuth = ReturnType<typeof createAuth>
const instances = new Map<Realm, AppAuth>()
function createAuth(realm: Realm) {
  const prefix = `dukaan_${realm}_auth`
  const siteURL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
  if (!process.env.BETTER_AUTH_SECRET)
    throw new Error('BETTER_AUTH_SECRET is required. Run pnpm db:setup.')
  return betterAuth({
    appName: 'Dukaan AI',
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: siteURL,
    basePath: `/app-api/${realm === 'platform' ? 'platform/' : ''}session`,
    database: getPool(),
    trustedOrigins: [siteURL],
    user: { modelName: `${prefix}_user` },
    account: { modelName: `${prefix}_account` },
    verification: { modelName: `${prefix}_verification` },
    session: {
      modelName: `${prefix}_session`,
      expiresIn: realm === 'platform' ? 8 * 3600 : 14 * 86400,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: `dukaan-${realm}`,
      useSecureCookies: new URL(siteURL).protocol === 'https:',
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        if (
          realm === 'shop' &&
          (await passwordSetupDelivery.getStore()?.({ token, email: user.email }))
        )
          return
        if (!process.env.RESEND_API_KEY || !process.env.AUTH_EMAIL_FROM)
          throw new Error('Transactional email is not configured.')
        const url = new URL('/', siteURL)
        url.searchParams.set('resetToken', token)
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.AUTH_EMAIL_FROM,
            to: user.email,
            subject: 'Reset your Dukaan AI password',
            text: `Reset your password: ${url.href}`,
          }),
          signal: AbortSignal.timeout(15000),
        })
        if (!response.ok) throw new Error('Password reset email delivery failed.')
      },
    },
  })
}
export function getAuth(realm: Realm = 'shop'): AppAuth {
  const existing = instances.get(realm)
  if (existing) return existing
  const auth = createAuth(realm)
  instances.set(realm, auth)
  return auth
}
// Use only framework-generated cookies; never copy unsigned tokens into custom cookies.
export function copyAuthCookies(source: Headers, target: Headers) {
  for (const cookie of source.getSetCookie()) target.append('Set-Cookie', cookie)
}
