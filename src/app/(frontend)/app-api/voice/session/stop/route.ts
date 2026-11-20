import { z } from 'zod'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { stopVoiceSession } from '@/lib/voice/sessions'
import { sessionIdSchema } from '@/lib/voice/catalog'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      body = sessionIdSchema
        .extend({ preserveDraft: z.boolean().optional() })
        .parse(await readJson(request))
    return privateJSON(
      await stopVoiceSession(user, body.sessionId, false, false, body.preserveDraft),
    )
  } catch (error) {
    return errorResponse(error)
  }
}
