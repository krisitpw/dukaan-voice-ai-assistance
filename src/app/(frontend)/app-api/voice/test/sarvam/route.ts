import { errorResponse, readJson } from '@/lib/app-auth'
import { sarvamASR, sarvamTTS, sarvamSpeechSchema } from '@/lib/voice/sarvam'
import { voiceActor, assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { trackService } from '@/lib/subscriptions'
import { shopOf } from '@/lib/voice/repository'
import { ApiError } from '@/lib/api-error'
import { requireEnabledProvider } from '@/lib/provider-manager'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const { admin, user } = await voiceActor()
    enforceRateLimit(`sarvam-test:${(admin || user)!.id}`, 12)
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      if (user) await requireEnabledProvider('sarvam', 'stt')
      const form = await request.formData(),
        audio = form.get('audio')
      if (!(audio instanceof Blob))
        throw new ApiError(422, 'AUDIO_REQUIRED', 'Record or upload a short speech sample.')
      const run = () =>
        sarvamASR(
          audio,
          String(form.get('model') || 'saaras:v4'),
          String(form.get('language') || 'hi-IN'),
        )
      const result = user
        ? await trackService(shopOf(user), 'stt', 'sarvam', Math.max(1, audio.size / 16000), run)
        : await run()
      return privateJSON({ ok: true, ...result })
    }
    if (user) await requireEnabledProvider('sarvam', 'tts')
    const body = sarvamSpeechSchema.parse(await readJson(request)),
      run = () => sarvamTTS(body)
    const audio = user
      ? await trackService(shopOf(user), 'tts', 'sarvam', Math.max(1, body.text.length / 12), run)
      : await run()
    return new Response(audio.stream(), {
      headers: { 'Content-Type': audio.type, 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
