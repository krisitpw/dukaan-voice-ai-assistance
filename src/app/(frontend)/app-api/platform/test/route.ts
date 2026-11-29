import { verifyAgora } from '@/lib/voice/agora'
import { getStore } from '@/lib/mysql/store'
import { z } from 'zod'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { requireSuperadmin, assertSameOrigin } from '@/lib/platform'
import {
  extractIntent,
  providerStatus,
  textToSpeech,
  speechToText,
  type Provider,
} from '@/lib/provider-manager'
import { resolveCredential } from '@/lib/provider-credentials'
import { modelIssue } from '@/lib/provider-catalog'
import { verifyDeepgramKey } from '@/lib/provider-checks'
import { firebaseAuth } from '@/lib/firebase-admin'
import { verifyWhatsAppConnection } from '@/lib/whatsapp'
import { enforceRateLimit } from '@/lib/rate-limit'
import { normalizeMurfSettings, type MurfSettingsInput } from '@/lib/murf-contract'

export async function POST(request: Request) {
  let integrationId: string | undefined,
    actorId: string | undefined,
    attempted = false
  try {
    assertSameOrigin(request)
    const user = await requireSuperadmin()
    actorId = String(user.id)
    enforceRateLimit(`platform-test:${user.id}`, 10)
    let audio: Blob | undefined, rawId: unknown
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await request.formData()
      rawId = form.get('id')
      const file = form.get('audio')
      if (file instanceof Blob && file.size) {
        if (file.size > 20 * 1024 * 1024)
          throw new ApiError(413, 'AUDIO_TOO_LARGE', 'Audio must be smaller than 20 MB.')
        if (!file.type.startsWith('audio/'))
          throw new ApiError(422, 'INVALID_AUDIO', 'Choose an audio file.')
        audio = file
      }
    } else rawId = (await readJson(request)).id
    const id = z.string().min(1).max(128).parse(rawId)
    const store = await getStore()
    const integration = await store.findByID({
      collection: 'platform-integrations',
      id,
      user,
      overrideAccess: false,
    })
    integrationId = integration.id
    const issue = modelIssue(integration.provider, integration.capability, integration.model || '')
    if (issue) throw new ApiError(422, 'INVALID_MODEL', issue)
    const provider = integration.provider as Provider
    let verification: 'credentials' | 'service' = 'service'
    let successMessage = 'Provider service test completed successfully.'
    if (integration.provider === 'firebase') {
      attempted = true
      await (await firebaseAuth({ requireEnabled: false })).listUsers(1)
      verification = 'credentials'
      successMessage =
        'Firebase Admin access verified. Send and verify an OTP separately on an authorized domain.'
    } else if (integration.provider === 'whatsapp') {
      attempted = true
      const result = await verifyWhatsAppConnection()
      verification = 'credentials'
      successMessage = result.message
    } else if (provider === 'agora') {
      attempted = true
      const result = await verifyAgora()
      verification = 'credentials'
      successMessage = result.message
    } else {
      if (!(await providerStatus(provider)).configured)
        throw new ApiError(
          503,
          'CREDENTIALS_REQUIRED',
          'Open Configure and add the required provider credentials before testing.',
        )
      if (integration.capability === 'stt' && !audio && provider !== 'deepgram')
        throw new ApiError(
          422,
          'SAMPLE_REQUIRED',
          'Attach a short audio sample to test speech recognition.',
        )
      if (integration.capability === 'transport')
        throw new ApiError(
          422,
          'SAMPLE_REQUIRED',
          'Agora needs a live voice session test. Saved credentials alone do not verify connectivity.',
        )
      attempted = true
      if (integration.capability === 'stt') {
        if (audio) {
          const transcript = await speechToText(
            provider,
            audio,
            'hi-IN',
            integration.model || undefined,
          )
          if (!transcript?.trim())
            throw new ApiError(
              422,
              'NO_SPEECH',
              'The provider responded but no speech was detected. Try a clearer recording.',
            )
        } else {
          const key = await resolveCredential('deepgram', 'DEEPGRAM_API_KEY')
          await verifyDeepgramKey(key)
          verification = 'credentials'
        }
      } else if (integration.capability === 'llm')
        await extractIntent(provider, 'Show today sales', integration.model || undefined)
      else if (integration.capability === 'tts') {
        const speech = await textToSpeech(
          provider,
          'नमस्ते! मैं दुकान दोस्त एआई हूँ, आपका स्मार्ट दुकान सहायक। बताइए, आज किस ग्राहक का बिल बनाना है?',
          'hi-IN',
          integration.model || undefined,
          provider === 'murf'
            ? normalizeMurfSettings(integration as unknown as MurfSettingsInput)
            : undefined,
        )
        if (provider === 'murf' && speech instanceof Response) {
          const bytes = await speech.arrayBuffer()
          if (!bytes.byteLength)
            throw new ApiError(502, 'EMPTY_AUDIO', 'Murf returned no audio for the Hindi test.')
        }
      }
    }
    await store.transaction(async (tx) => {
      await tx.update({
        collection: 'platform-integrations',
        id,
        data: {
          lastStatus: verification === 'credentials' ? 'credentials_verified' : 'connected',
          lastTestedAt: new Date().toISOString(),
          lastError: '',
        },
        user,
        overrideAccess: false,
      })
      await tx.create({
        collection: 'platform-audit-logs',
        overrideAccess: true,
        data: {
          actor: user.id,
          action: 'integration.test',
          metadata: { id, provider, capability: integration.capability, verification },
        },
      })
    })
    return Response.json(
      {
        ok: true,
        connected: verification === 'service',
        verification,
        message:
          provider === 'deepgram' && verification === 'credentials'
            ? 'API key verified. Attach an audio sample to test speech recognition.'
            : provider === 'murf'
              ? 'Murf generated the Hindi voice test successfully.'
              : successMessage,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    if (integrationId && attempted) {
      const failedIntegrationId = integrationId
      await (
        await getStore()
      ).transaction(async (tx) => {
        await tx.update({
          collection: 'platform-integrations',
          id: failedIntegrationId,
          data: {
            lastStatus: 'error',
            lastTestedAt: new Date().toISOString(),
            lastError:
              error instanceof ApiError
                ? error.message
                : 'Connection failed. Check provider configuration.',
          },
          overrideAccess: true,
        })
        if (actorId)
          await tx.create({
            collection: 'platform-audit-logs',
            overrideAccess: true,
            data: {
              actor: actorId,
              action: 'integration.test.failed',
              metadata: {
                id: failedIntegrationId,
                outcome: 'failed',
                errorCode: error instanceof ApiError ? error.code : 'TEST_FAILED',
              },
            },
          })
      })
    }
    return errorResponse(error)
  }
}
