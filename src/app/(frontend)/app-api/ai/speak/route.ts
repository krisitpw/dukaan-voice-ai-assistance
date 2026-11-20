import { ApiError, errorResponse, readJson, requireAppUser, requiredString } from '@/lib/app-auth'
import {
  activeProvider,
  configuredTtsFallback,
  textToSpeech,
  type Provider,
} from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
import { enforceRateLimit } from '@/lib/rate-limit'
import { normalizeMurfSettings, type MurfSettingsInput } from '@/lib/murf-contract'

const supported: Provider[] = ['sarvam', 'openai', 'google', 'murf']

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
    const shop = getUserShopId(user)!
    const units = Math.max(1, text.length / 12)
    const runProvider = (selected: Provider, config: typeof integration) =>
      trackService(shop, 'tts', selected, units, () =>
        textToSpeech(
          selected,
          text,
          String(body.language || 'hi-IN'),
          config.model || undefined,
          selected === 'murf'
            ? normalizeMurfSettings(config as unknown as MurfSettingsInput)
            : undefined,
        ),
      )
    let audio: Blob | Response,
      usedProvider = provider,
      fallbackFrom: Provider | undefined
    try {
      audio = await runProvider(provider, integration)
    } catch (error) {
      if (provider !== 'murf') throw error
      const fallback = await configuredTtsFallback(provider)
      if (!fallback)
        throw new ApiError(
          502,
          'TTS_UNAVAILABLE',
          'Murf speech could not be generated and no fallback TTS provider is enabled. The text response is still available.',
        )
      try {
        usedProvider = fallback.provider as Provider
        fallbackFrom = 'murf'
        audio = await runProvider(usedProvider, fallback)
      } catch {
        throw new ApiError(
          502,
          'TTS_FALLBACK_FAILED',
          'Murf and the configured fallback could not generate speech. The text response is still available.',
        )
      }
    }
    const headers = new Headers({ 'Cache-Control': 'no-store' })
    headers.set('X-Dukaan-Voice-Provider', usedProvider)
    if (fallbackFrom) headers.set('X-Dukaan-Voice-Fallback', `${fallbackFrom}->${usedProvider}`)
    if (audio instanceof Response) {
      audio.headers.forEach((value, key) => headers.set(key, value))
      headers.set('Cache-Control', 'no-store')
      headers.set('X-Dukaan-Voice-Provider', usedProvider)
      if (fallbackFrom) headers.set('X-Dukaan-Voice-Fallback', `${fallbackFrom}->${usedProvider}`)
      return new Response(audio.body, { status: audio.status, headers })
    }
    headers.set('Content-Type', audio.type || 'audio/mpeg')
    return new Response(audio.stream(), { headers })
  } catch (error) {
    return errorResponse(error)
  }
}
