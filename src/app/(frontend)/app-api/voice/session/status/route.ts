import { errorResponse, requireAppUser } from '@/lib/app-auth'
import { voiceSessionStatus } from '@/lib/voice/sessions'
import { engineReadiness } from '@/lib/voice/engine-status'
import { sessionIdSchema } from '@/lib/voice/catalog'
import { privateJSON } from '@/lib/voice/http'
import { findActiveVoiceSession } from '@/lib/voice/repository'
export async function GET(request: Request) {
  try {
    const user = await requireAppUser(),
      id = new URL(request.url).searchParams.get('sessionId')
    return privateJSON(
      id
        ? await voiceSessionStatus(user, sessionIdSchema.parse({ sessionId: id }).sessionId)
        : {
            ok: true,
            language: user.language,
            activeSession: await findActiveVoiceSession(user),
            ...(await engineReadiness()),
          },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
