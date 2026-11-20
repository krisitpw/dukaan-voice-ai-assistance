import { z } from 'zod'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { activeMurfIntegration, murfSpeechStream } from '@/lib/murf'
import { trackService } from '@/lib/subscriptions'
import { assertSameOrigin } from '@/lib/voice/http'
import { loadSession, shopOf } from '@/lib/voice/repository'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      body = z
        .object({ sessionId: z.uuid(), text: z.string().trim().min(1).max(500) })
        .strict()
        .parse(await readJson(request)),
      session = await loadSession(user, body.sessionId)
    if (
      session.config.engine !== 'agora' ||
      session.transport !== 'agora' ||
      session.mode !== 'shop'
    )
      throw new ApiError(
        409,
        'VOICE_SESSION_REQUIRED',
        'A live Agora shop session is required for a Murf receipt.',
      )

    const settings = await activeMurfIntegration(true),
      shop = shopOf(user),
      audio = await trackService(shop, 'tts', 'murf', Math.max(1, body.text.length / 12), () =>
        murfSpeechStream(body.text, settings),
      )
    return new Response(audio.body, {
      headers: {
        'Content-Type': audio.headers.get('content-type') || 'audio/mpeg',
        'Cache-Control': 'private, no-store',
        'X-Voice-Engine': 'murf',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
