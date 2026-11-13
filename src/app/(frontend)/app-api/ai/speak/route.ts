import { ApiError, errorResponse, readJson, requireAppUser, requiredString } from '@/lib/app-auth'
import { activeProvider, textToSpeech, type Provider } from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
import { enforceRateLimit } from '@/lib/rate-limit'

const supported: Provider[] = ['sarvam', 'openai', 'google']

export async function POST(request: Request) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`ai:${user.id}`, 20)
    const body = await readJson(request)
    const text = requiredString(body.text, 'Text', 4000)
    const integration = await activeProvider('tts')
    const provider = integration.provider as Provider
    if (!supported.includes(provider))
      throw new ApiError(
        422,
        'UNSUPPORTED_PROVIDER',
        'Choose Sarvam, OpenAI, or Google for speech synthesis.',
      )
    const audio = await trackService(
      getUserShopId(user)!,
      'tts',
      provider,
      Math.max(1, text.length / 12),
      () =>
        textToSpeech(
          provider,
          text,
          String(body.language || 'hi-IN'),
          integration.model || undefined,
        ),
    )
    return new Response(audio.stream(), {
      headers: { 'Content-Type': audio.type || 'audio/mpeg', 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
