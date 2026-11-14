import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { refreshVoiceToken } from '@/lib/voice/sessions'
import { sessionIdSchema } from '@/lib/voice/catalog'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      body = sessionIdSchema.parse(await readJson(request))
    return privateJSON(await refreshVoiceToken(user, body.sessionId))
  } catch (error) {
    return errorResponse(error)
  }
}
