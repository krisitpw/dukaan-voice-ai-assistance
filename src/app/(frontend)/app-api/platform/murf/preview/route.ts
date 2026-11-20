import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { requireSuperadmin, assertSameOrigin, platformAudit } from '@/lib/platform'
import { getStore } from '@/lib/mysql/store'
import { enforceRateLimit } from '@/lib/rate-limit'
import { murfSpeechStream, murfVoices } from '@/lib/murf'
import { normalizeMurfSettings, murfPreviewTexts, type MurfSettingsInput } from '@/lib/murf-contract'

const inputSchema = z.object({ id: z.string().min(1).max(128), sample: z.number().int().min(0).max(2) }).strict()

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const admin = await requireSuperadmin()
    enforceRateLimit(`murf-preview:${admin.id}`, 8)
    const { id, sample } = inputSchema.parse(await readJson(request))
    const store = await getStore()
    const integration = await store.findByID({
      collection: 'platform-integrations',
      id,
      user: admin,
      overrideAccess: false,
      depth: 0,
    })
    if (String(integration.provider) !== 'murf' || integration.capability !== 'tts')
      throw new ApiError(422, 'INVALID_INTEGRATION', 'Choose a Murf TTS integration.')
    const settings = normalizeMurfSettings(integration as unknown as MurfSettingsInput)
    const voices = await murfVoices()
    const voice = voices.find((item) => item.voiceId === settings.voiceId)
    if (!voice || !voice.locales.includes(settings.locale))
      throw new ApiError(422, 'VOICE_LOCALE_UNAVAILABLE', 'Choose a Murf voice that supports the selected Hindi locale.')
    const audio = await murfSpeechStream(murfPreviewTexts[sample], settings)
    await store.update({
      collection: 'platform-integrations',
      id,
      data: { lastStatus: 'connected', lastTestedAt: new Date().toISOString(), lastError: '' },
      user: admin,
      overrideAccess: false,
    })
    await platformAudit(admin, 'integration.murf.preview', undefined, { id, sample, voiceId: settings.voiceId, locale: settings.locale })
    const headers = new Headers(audio.headers)
    headers.set('Cache-Control', 'no-store')
    headers.set('X-Dukaan-Voice-Provider', 'murf')
    return new Response(audio.body, { status: audio.status, headers })
  } catch (error) {
    return errorResponse(error)
  }
}
