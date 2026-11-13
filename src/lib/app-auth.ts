import { headers, cookies } from 'next/headers'
import { ZodError } from 'zod'
import { getStore } from './mysql/store'
import { getAuth } from './mysql/auth'
import { ApiError } from './api-error'
export { ApiError } from './api-error'

export async function getAppUser() {
  const store = await getStore()
  const firebaseSession = (await cookies()).get('dukaan-phone-session')?.value
  if (firebaseSession) {
    try {
      const { firebaseAuth } = await import('./firebase-admin')
      const identity = await (await firebaseAuth()).verifySessionCookie(firebaseSession, true)
      const result = await store.find({
        collection: 'users',
        where: { firebaseUid: { equals: identity.uid } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      if (result.docs[0]) return { ...result.docs[0], collection: 'users' as const }
    } catch {
      /* An invalid phone cookie must not prevent password authentication. */
    }
  }
  const session = await getAuth('shop').api.getSession({ headers: await headers() })
  if (!session) return null
  try {
    return {
      ...(await store.findByID({
        collection: 'users',
        id: session.user.id,
        depth: 0,
        overrideAccess: true,
      })),
      collection: 'users' as const,
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
export async function requireAppUser() {
  const user = await getAppUser()
  if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Please sign in to continue.')
  if (!user.active) throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account is disabled.')
  const shopId = typeof user.shop === 'object' ? user.shop?.id : user.shop
  if (!shopId) throw new ApiError(403, 'SHOP_REQUIRED', 'Your account is not linked to a shop.')
  const shop = await (
    await getStore()
  ).findByID({ collection: 'shops', id: shopId, depth: 0, overrideAccess: true })
  if (shop.status === 'suspended')
    throw new ApiError(403, 'SHOP_SUSPENDED', 'This shop is suspended. Please contact support.')
  return user
}
export function errorResponse(error: unknown) {
  if (error instanceof ZodError)
    return Response.json(
      {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: error.issues[0]?.message || 'Invalid input.',
          details: error.flatten(),
        },
      },
      { status: 422 },
    )
  if (error instanceof ApiError)
    return Response.json(
      { ok: false, error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status },
    )
  console.error('[Dukaan API]', error instanceof Error ? error.name : 'Unknown error')
  return Response.json(
    {
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
    },
    { status: 500 },
  )
}
export async function readJson<T extends Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const data = await request.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error()
    return data as T
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'The request body must be a JSON object.')
  }
}
export function requiredString(value: unknown, name: string, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      `${name} is required and must be at most ${max} characters.`,
    )
  return value.trim()
}
