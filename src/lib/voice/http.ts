import { requireAppUser } from '../app-auth'
import { requireSuperadmin, assertSameOrigin } from '../platform'
import { ApiError } from '../api-error'
export const privateJSON = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
export async function voiceActor() {
  try {
    return { admin: await requireSuperadmin(), user: null }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
  }
  return { admin: null, user: await requireAppUser() }
}
export { assertSameOrigin }
