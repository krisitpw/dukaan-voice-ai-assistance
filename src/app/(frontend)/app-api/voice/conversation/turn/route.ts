import { instrumentRoute } from '@/lib/performance'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { conversationTurn } from '@/lib/voice/conversation'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'
export const POST = instrumentRoute('voice.turn', async (request: Request) => {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-turn:${user.id}`, 30)
    return privateJSON(await conversationTurn(user, await readJson(request)))
  } catch (error) {
    return errorResponse(error)
  }
})
