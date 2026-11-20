import 'server-only'
import { ApiError } from './api-error'
import { normalizeMurfSettings, type MurfSettings, type MurfSettingsInput } from './murf-contract'
import { resolveCredential } from './provider-credentials'
import { getStore } from './mysql/store'

type MurfVoice = {
  voiceId?: string
  displayName?: string
  locale?: string
  supportedLocales?: Record<string, { detail?: string }>
}

export type MurfIntegration = MurfSettings & {
  id: string
  model: string
  isDefault: boolean
}

function providerError(status?: number) {
  return new ApiError(
    status && status >= 500 ? 502 : 422,
    'MURF_REQUEST_FAILED',
    'Murf could not complete the request. Check the saved API key, voice and account access.',
  )
}

async function murfFetch(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, {
      ...init,
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(25_000)])
        : AbortSignal.timeout(25_000),
      cache: 'no-store',
    })
    if (!response.ok) throw providerError(response.status)
    return response
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(
      502,
      'MURF_UNAVAILABLE',
      'Murf did not respond. Check the connection and try again.',
    )
  }
}

export async function murfVoicesWithKey(key: string) {
  const response = await murfFetch('https://api.murf.ai/v1/speech/voices?model=falcon-2.1', {
    headers: { 'api-key': key },
  })
  const data = (await response.json()) as MurfVoice[]
  if (!Array.isArray(data)) throw providerError()
  return data
    .filter((voice) => {
      const locales = voice.supportedLocales || {}
      return voice.locale === 'hi-IN' || Object.hasOwn(locales, 'hi-IN')
    })
    .filter((voice): voice is MurfVoice & { voiceId: string } => Boolean(voice.voiceId))
    .map((voice) => ({
      voiceId: voice.voiceId,
      displayName: voice.displayName || voice.voiceId,
      locales: [...new Set([voice.locale, ...Object.keys(voice.supportedLocales || {})])].filter(
        (locale): locale is string =>
          typeof locale === 'string' && ['hi-IN', 'hi-LATN', 'en-IN'].includes(locale),
      ),
    }))
}

export async function murfVoices() {
  return murfVoicesWithKey(await resolveCredential('murf', 'MURF_API_KEY'))
}

export async function murfVoiceSupportsLocale(settings: MurfSettings) {
  const voices = await murfVoices()
  const voice = voices.find((candidate) => candidate.voiceId === settings.voiceId)
  return Boolean(voice && (voice.locales.includes(settings.locale) || settings.locale === 'hi-IN'))
}

export async function murfSpeechStreamWithKey(
  text: string,
  rawSettings: Partial<MurfSettings>,
  key: string,
) {
  const settings = normalizeMurfSettings(rawSettings)
  const endpoint = settings.baseUrl
    .replace(/^wss:/, 'https:')
    .replace('/speech/stream-input', '/speech/stream')
  const response = await murfFetch(endpoint, {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      voiceId: settings.voiceId,
      locale: settings.locale,
      model: 'falcon-2.1',
      format: 'MP3',
      channelType: 'MONO',
      sampleRate: settings.sampleRate,
      rate: settings.rate,
      pitch: settings.pitch,
    }),
  })
  if (!response.body) throw providerError()
  return new Response(response.body, {
    headers: {
      'Content-Type': response.headers.get('content-type') || 'audio/mpeg',
      'Cache-Control': 'no-store',
    },
  })
}

export async function murfSpeechStream(text: string, rawSettings: Partial<MurfSettings>) {
  return murfSpeechStreamWithKey(
    text,
    rawSettings,
    await resolveCredential('murf', 'MURF_API_KEY'),
  )
}

export async function activeMurfIntegration(requireDefault = true): Promise<MurfIntegration> {
  const store = await getStore()
  const result = await store.find({
    collection: 'platform-integrations',
    limit: 20,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    where: {
      and: [
        { provider: { equals: 'murf' } },
        { capability: { equals: 'tts' } },
        { enabled: { equals: true } },
        ...(requireDefault ? [{ isDefault: { equals: true } }] : []),
      ],
    },
  })
  const integration = result.docs[0] as unknown as
    | (MurfSettingsInput & { id: string; model: string; enabled: boolean; isDefault: boolean })
    | undefined
  if (!integration)
    throw new ApiError(
      503,
      'MURF_NOT_ENABLED',
      'Enable the Murf text-to-speech integration in Superadmin AI Providers first.',
    )
  const settings = normalizeMurfSettings({
    model: integration.model as 'FALCON',
    voiceId: integration.voiceId,
    locale: integration.locale,
    baseUrl: integration.baseUrl,
    rate: integration.rate,
    pitch: integration.pitch,
    sampleRate: integration.sampleRate,
    enabled: integration.enabled,
  })
  return { ...settings, id: String(integration.id), model: settings.model, isDefault: integration.isDefault }
}
