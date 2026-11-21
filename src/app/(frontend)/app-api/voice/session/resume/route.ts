import { z } from 'zod'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { resumeVoiceSession } from '@/lib/voice/sessions'
import { enforceRateLimit } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-resume:${user.id}`, 8)
    const body = z
      .object({
        sessionId: z.uuid(),
        mode: z.enum(['shop', 'test']),
        engine: z.enum(['agora', 'sarvam']).optional(),
      })
      .strict()
      .parse(await readJson(request))
    return privateJSON(
      await resumeVoiceSession(user, body.sessionId, body.mode, undefined, body.engine),
    )
  } catch (error) {
    return errorResponse(error)
  }
}
