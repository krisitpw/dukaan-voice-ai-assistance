import { ApiError, errorResponse, readJson, requireAppUser, requiredString } from '@/lib/app-auth'
import { activeProvider, extractIntent, type Provider } from '@/lib/provider-manager'
import { trackService } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
import { basicCommand, unsupportedCommandMessage } from '@/lib/basic-commands'
import { parseVoiceIntent } from '@/lib/voice-contract'
import { getStore } from '@/lib/mysql/store'
import { enforceRateLimit } from '@/lib/rate-limit'

const supported: Provider[] = ['gemini', 'openai', 'sarvam', 'anthropic']

export async function POST(request: Request) {
  try {
    const user = await requireAppUser()
    enforceRateLimit(`ai:${user.id}`, 20)
    const body = await readJson(request)
    const text = requiredString(body.text, 'Voice command', 2000)
    const available = await (
      await getStore()
    ).count({
      collection: 'platform-integrations',
      where: {
        capability: { equals: 'llm' },
        enabled: { equals: true },
        isDefault: { equals: true },
      },
      overrideAccess: true,
    })
    if (!available.totalDocs) {
      const intent =
        basicCommand(text) ||
        parseVoiceIntent({
          intent: 'unknown',
          requiresConfirmation: false,
          notes: unsupportedCommandMessage,
        })
      return Response.json(
        {
          ok: true,
          intent,
          provider: 'builtin',
          mode: 'basic',
          saved: false,
          confirmationRequired: intent.requiresConfirmation,
        },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const integration = await activeProvider('llm')
    const provider = integration.provider as Provider
    if (!supported.includes(provider))
      throw new ApiError(
        422,
        'UNSUPPORTED_PROVIDER',
        'Choose Gemini, OpenAI, Sarvam, or Anthropic for intent extraction.',
      )
    const intent = await trackService(getUserShopId(user)!, 'llm', provider, 1, () =>
      extractIntent(provider, text, integration.model || undefined),
    )
    return Response.json({
      ok: true,
      intent,
      provider,
      saved: false,
      confirmationRequired: intent.requiresConfirmation === true,
    })
  } catch (error) {
    return errorResponse(error)
  }
}
