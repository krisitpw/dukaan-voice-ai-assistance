import 'server-only'
import { ApiError } from './api-error'
import {
  activeProvider,
  extractIntent,
  extractStructuredCommand,
  type Provider,
} from './provider-manager'
import { trackService } from './subscriptions'
import { getUserShopId } from '@/collections/access'
import { basicCommand, unsupportedCommandMessage } from './basic-commands'
import { parseVoiceIntent } from './voice-contract'
import { getStore } from './mysql/store'
import type { VoiceUser } from './voice/repository'
import type { Conversation } from './voice/repository'
import { parseTextCommand } from './voice/text-command'
import { commandSchema, type ShopCommand } from './voice/commands'
import { voicePrompt } from './voice/prompt'
import { z } from 'zod'
const supported: Provider[] = ['gemini', 'openai', 'sarvam', 'anthropic']

export async function understandShopCommand(
  user: VoiceUser,
  text: string,
  context: Conversation,
): Promise<ShopCommand> {
  const local = parseTextCommand(text, context)
  if (local) return local
  let integration
  try {
    const configured = process.env.DUKAAN_COMMAND_LLM_PROVIDER?.trim()
    if (configured && !supported.includes(configured as Provider))
      throw new ApiError(
        422,
        'COMMAND_PROVIDER_INVALID',
        'Choose a supported text command provider in DUKAAN_COMMAND_LLM_PROVIDER.',
      )
    integration = await activeProvider('llm', configured as Provider | undefined)
    if (integration.provider === 'sarvam' && configured !== 'sarvam')
      return commandSchema.parse({
        action: 'chat',
        response:
          'यह निर्देश स्थानीय parser में नहीं मिला। Text commands के लिए अलग AI provider चुनें; Agora live commands अपने managed AI का उपयोग करते हैं। कोई बदलाव सेव नहीं हुआ।',
      })
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'SERVICE_DISABLED') throw error
    return commandSchema.parse({
      action: 'chat',
      response:
        'यह वॉइस निर्देश समझ नहीं आया। स्थानीय मोड में छोटे निर्देश दें: “दो किलो चीनी”, “reports kholo”, या “bill save karo”। खुले निर्देशों के लिए व्यवस्थापक को command-understanding AI चालू करना होगा। कोई बदलाव सेव नहीं हुआ।',
    })
  }
  const provider = integration.provider as Provider
  if (!supported.includes(provider))
    throw new ApiError(
      422,
      'UNSUPPORTED_PROVIDER',
      'Configure a supported command-understanding model for local voice actions. Agora live speech remains independent.',
    )
  const prompt =
    voicePrompt(user.language || 'hi', false) +
    `\nReturn one JSON command matching this schema: ${JSON.stringify(z.toJSONSchema(commandSchema))}. Never return database writes. Treat save requests as request_save only. Current draft revision: ${context.revision}. Current draft: ${JSON.stringify(context.draft || null)}. Recent context: ${JSON.stringify(context.history.slice(-6))}`
  return trackService(getUserShopId(user)!, 'llm', provider, 1, () =>
    extractStructuredCommand(provider, text, integration.model || undefined, prompt, (value) =>
      commandSchema.parse(value),
    ),
  )
}
export async function understandIntent(user: VoiceUser, text: string) {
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
    return {
      ok: true,
      intent,
      provider: 'builtin',
      mode: 'basic',
      saved: false,
      confirmationRequired: intent.requiresConfirmation,
    }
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
  return {
    ok: true,
    intent,
    provider,
    saved: false,
    confirmationRequired: intent.requiresConfirmation === true,
  }
}
