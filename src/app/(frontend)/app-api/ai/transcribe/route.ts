import { ApiError, errorResponse, requireAppUser } from '@/lib/app-auth'
import { activeProvider, speechToText, type Provider } from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
import { enforceRateLimit } from '@/lib/rate-limit'

const supported: Provider[] = ['sarvam', 'deepgram', 'openai']

export async function POST(request: Request) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`ai:${user.id}`, 20)
    const form = await request.formData()
    const audio = form.get('audio')
    const language = String(form.get('language') || 'hi-IN')
    if (!['hi-IN', 'en-IN', 'hinglish'].includes(language))
      throw new ApiError(422, 'INVALID_LANGUAGE', 'Choose Hindi, Hinglish or English.')
    const integration = await activeProvider('stt')
    const provider = integration.provider as Provider
    if (!(audio instanceof Blob) || audio.size === 0)
      throw new ApiError(422, 'AUDIO_REQUIRED', 'Record some audio before sending.')
    if (audio.size > 20 * 1024 * 1024)
      throw new ApiError(413, 'AUDIO_TOO_LARGE', 'Audio must be smaller than 20 MB.')
    if (!supported.includes(provider))
      throw new ApiError(
        422,
        'UNSUPPORTED_PROVIDER',
        'Choose Sarvam, Deepgram, or OpenAI for speech recognition.',
      )
    const transcript = await trackService(
      getUserShopId(user)!,
      'stt',
      provider,
      Math.max(1, audio.size / 16000),
      () => speechToText(provider, audio, language, integration.model || undefined),
    )
    if (!transcript?.trim())
      throw new ApiError(422, 'NO_SPEECH', 'No speech was detected. Please try again.')
    return Response.json({ ok: true, transcript, provider })
  } catch (error) {
    return errorResponse(error)
  }
}
