import { errorResponse, readJson, requireAppUser, requiredString } from '@/lib/app-auth'
import { understandIntent } from '@/lib/command-understanding'
import { enforceRateLimit } from '@/lib/rate-limit'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`ai:${user.id}`, 20)
    const body = await readJson(request)
    const text = requiredString(body.text, 'Voice command', 2000)
    return privateJSON(await understandIntent(user, text))
  } catch (error) {
    return errorResponse(error)
  }
}
