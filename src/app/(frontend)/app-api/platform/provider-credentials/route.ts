import { requireSuperadmin } from '@/lib/platform'
import { errorResponse } from '@/lib/app-auth'
import { credentialStatus } from '@/lib/provider-credentials'
export async function GET(request: Request) {
  try {
    await requireSuperadmin()
    const status = await credentialStatus(new URL(request.url).searchParams.get('provider') || '')
    return Response.json(
      { ok: true, ...status },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
