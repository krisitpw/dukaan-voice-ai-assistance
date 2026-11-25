import { errorResponse, requireAppUser } from '@/lib/app-auth'
import { voiceSessionStatus } from '@/lib/voice/sessions'
import { engineReadiness } from '@/lib/voice/engine-status'
import { sessionIdSchema } from '@/lib/voice/catalog'
import { privateJSON } from '@/lib/voice/http'
import { findActiveVoiceSession, findRecoverableDraft } from '@/lib/voice/repository'
import { instrumentRoute } from '@/lib/performance'
export async function GET(request: Request) {
  return instrumentRoute('voice.status', handle)(request)
}
async function handle(request: Request) {
  try {
    const user = await requireAppUser(),
      params = new URL(request.url).searchParams,
      id = params.get('sessionId')
    return privateJSON(
      id
        ? await voiceSessionStatus(
            user,
            sessionIdSchema.parse({ sessionId: id }).sessionId,
            params.get('remote') !== '0',
          )
        : {
            ok: true,
            language: user.language,
            activeSession: await findActiveVoiceSession(user),
            recoverableDraft: await findRecoverableDraft(user),
            ...(await engineReadiness()),
          },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
