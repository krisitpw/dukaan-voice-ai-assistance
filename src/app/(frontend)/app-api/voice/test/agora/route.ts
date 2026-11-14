import { errorResponse } from '@/lib/app-auth'
import { verifyAgora } from '@/lib/voice/agora'
import { requireSuperadmin, assertSameOrigin } from '@/lib/platform'
import { privateJSON } from '@/lib/voice/http'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    await requireSuperadmin()
    return privateJSON({ ok: true, ...(await verifyAgora()) })
  } catch (error) {
    return errorResponse(error)
  }
}
