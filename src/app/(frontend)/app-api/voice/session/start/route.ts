import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { startVoiceSession } from '@/lib/voice/sessions'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'
import { instrumentRoute } from '@/lib/performance'
export async function POST(request: Request) {
  return instrumentRoute('voice.start', handle)(request)
}
async function handle(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-start:${user.id}`, 8)
    return privateJSON(await startVoiceSession(user, await readJson(request)))
  } catch (error) {
    return errorResponse(error)
  }
}
