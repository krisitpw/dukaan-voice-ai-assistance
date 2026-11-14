import { z } from 'zod'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { loadSession, shopOf } from '@/lib/voice/repository'
import { sarvamASR, sarvamTTS, sarvamTTSStream } from '@/lib/voice/sarvam'
import { requireEnabledProvider } from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'
function sarvamSession(row: Awaited<ReturnType<typeof loadSession>>) {
  if (row.config.engine !== 'sarvam' || row.transport !== 'browser')
    throw new ApiError(
      409,
      'ENGINE_MISMATCH',
      'This audio endpoint serves only Sarvam sessions. Agora audio stays in its RTC agent.',
    )
  if (row.status !== 'active')
    throw new ApiError(409, 'SESSION_CLOSED', 'Start a Sarvam conversation first.')
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-audio:${user.id}`, 30)
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const form = await request.formData(),
        row = await loadSession(user, z.uuid().parse(form.get('sessionId'))),
        audio = form.get('audio')
      sarvamSession(row)
      if (!(audio instanceof Blob) || !audio.size || audio.size > 10 * 1024 * 1024)
        throw new ApiError(422, 'AUDIO_REQUIRED', 'Record a short audio sample smaller than 10 MB.')
      await requireEnabledProvider('sarvam', 'stt')
      const config = row.config.settings
      const result = await trackService(
        shopOf(user),
        'stt',
        'sarvam',
        Math.max(1, audio.size / 16000),
        () =>
          sarvamASR(
            audio,
            config.asrModel,
            config.language === 'unknown'
              ? 'unknown'
              : row.config.language === 'en'
                ? 'en-IN'
                : 'hi-IN',
          ),
      )
      return privateJSON({ ok: true, engine: 'sarvam', transcript: result.transcript })
    }
    const body = z
        .object({ sessionId: z.uuid(), text: z.string().trim().min(1).max(1000) })
        .strict()
        .parse(await readJson(request)),
      row = await loadSession(user, body.sessionId)
    sarvamSession(row)
    await requireEnabledProvider('sarvam', 'tts')
    const config = row.config.settings,
      input = {
        text: body.text,
        model: config.standaloneModel,
        voice: config.standaloneVoice,
        language: row.config.language === 'en' ? ('en-IN' as const) : ('hi-IN' as const),
        pace: config.pace,
        sampleRate: config.sampleRate,
      }
    if (row.config.engineSettings?.streaming !== false) {
      const stream = await trackService(
        shopOf(user),
        'tts',
        'sarvam',
        Math.max(1, body.text.length / 12),
        () => sarvamTTSStream(input, request.signal),
      )
      return new Response(stream, {
        headers: {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'private, no-store',
          'X-Voice-Engine': 'sarvam',
          'X-Accel-Buffering': 'no',
        },
      })
    }
    const audio = await trackService(
      shopOf(user),
      'tts',
      'sarvam',
      Math.max(1, body.text.length / 12),
      () => sarvamTTS(input),
    )
    return new Response(audio.stream(), {
      headers: {
        'Content-Type': audio.type,
        'Cache-Control': 'private, no-store',
        'X-Voice-Engine': 'sarvam',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
