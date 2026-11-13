import 'server-only'
import { headers } from 'next/headers'
import { getStore } from './mysql/store'
import { getAuth } from './mysql/auth'
import { ApiError } from './api-error'
import type { Superadmin, Shop } from '@/payload-types'

export async function requireSuperadmin() {
  const session = await getAuth('platform').api.getSession({ headers: await headers() })
  if (!session)
    throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in with your platform administrator account.')
  const user = await (
    await getStore()
  ).findByID({ collection: 'superadmins', id: session.user.id, overrideAccess: true, depth: 0 })
  if (!user.active)
    throw new ApiError(403, 'FORBIDDEN', 'Platform administrator access is required.')
  return { ...user, collection: 'superadmins' as const }
}
export async function platformAudit(
  user: { id: Superadmin['id'] },
  action: string,
  shop?: Shop['id'],
  metadata?: Record<string, unknown>,
) {
  await (
    await getStore()
  ).create({
    collection: 'platform-audit-logs',
    data: { actor: user.id, action, shop, metadata },
    overrideAccess: true,
  })
}
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin) return
  const accepted = [
    process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
    process.env.FIGMA_PUBLIC_URL,
  ].filter(Boolean)
  if (!accepted.includes(origin))
    throw new ApiError(403, 'INVALID_ORIGIN', 'Request origin is not allowed.')
}
