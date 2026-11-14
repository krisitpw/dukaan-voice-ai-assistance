import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { stopVoiceSession } from '@/lib/voice/sessions'
import { sessionIdSchema } from '@/lib/voice/catalog'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      body = sessionIdSchema.parse(await readJson(request))
    return privateJSON(await stopVoiceSession(user, body.sessionId))
  } catch (error) {
    return errorResponse(error)
  }
}
