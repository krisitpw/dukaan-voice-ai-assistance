import { errorResponse } from '@/lib/app-auth'
import { requireSuperadmin } from '@/lib/platform'
import { enforceRateLimit } from '@/lib/rate-limit'
import { murfVoices } from '@/lib/murf'
import { privateJSON } from '@/lib/voice/http'

export async function GET() {
  try {
    const admin = await requireSuperadmin()
    enforceRateLimit(`murf-voices:${admin.id}`, 12)
    return privateJSON({ ok: true, voices: await murfVoices() })
  } catch (error) {
    return errorResponse(error)
  }
}
