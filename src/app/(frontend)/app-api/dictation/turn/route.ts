import { instrumentRoute } from '@/lib/performance'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { enforceRateLimit } from '@/lib/rate-limit'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { dictationTurn } from '@/lib/voice/dictation'

export const POST = instrumentRoute('dictation.turn', async (request: Request) => {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`dictation:${user.id}`, 30)
    return privateJSON(await dictationTurn(user, await readJson(request)))
  } catch (error) {
    return errorResponse(error)
  }
})
