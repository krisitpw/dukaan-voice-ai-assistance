import 'server-only'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { sarvamFetch } from './sarvam'
import { executeVoiceCommand } from './assistant'
import { commandSchema, type ShopCommand } from './commands'
import { requireEnabledProvider } from '../provider-manager'
import type { VoiceSettings } from './catalog'
import { ApiError } from '../api-error'
import { trackService } from '../subscriptions'
import { voicePrompt } from './prompt'
import { textCommand } from './text-command'
import { getStore, type MySQLStore } from '../mysql/store'
import {
  loadSession,
  readConversation,
  conversationView,
  withConversation,
  saveConversation,
  saveOrdinaryBill,
  shopOf,
  type VoiceUser,
  type Conversation,
} from './repository'
const turnSchema = z
  .object({ sessionId: z.uuid(), turnId: z.uuid(), text: z.string().trim().min(1).max(2000) })
  .strict()

export { textCommand as localAgoraCommand } from './text-command'

async function interpret(
  user: VoiceUser,
  text: string,
  context: Conversation,
  test: boolean,
  language: string,
  settings: VoiceSettings,
): Promise<ShopCommand> {
  await requireEnabledProvider('sarvam', 'llm')
  const llm = { provider: 'sarvam' as const, model: settings.llmModel }
  const system =
    voicePrompt(language || 'hi', test) +
    `\nReturn JSON matching this schema only: ${JSON.stringify(z.toJSONSchema(commandSchema))}. Return one command per turn. For a follow-up continue the existing draft. Never return SQL. Do not interpret a confirmation as a new transaction; the client handles explicit confirmation.`
  const messages = [
    {
      role: 'system',
      content: `${system}\nCurrent reviewed draft: ${JSON.stringify(context.draft || null)}`,
    },
    ...context.history.slice(-12),
    { role: 'user', content: text },
  ]
  return trackService(shopOf(user), 'llm', llm.provider, 1, async () => {
    const body = {
      model: llm.model,
      messages,
      response_format: { type: 'json_object' },
      temperature: 0,
      max_tokens: 1500,
    }
    const response = await sarvamFetch('v1/chat/completions', JSON.stringify(body), true)
    if (!response.ok)
      throw new ApiError(
        502,
        'VOICE_LLM_ERROR',
        `The configured understanding provider rejected the conversation (${response.status}). Your draft was preserved.`,
      )
    const value = await response.json(),
      content = value.choices?.[0]?.message?.content
    try {
      return commandSchema.parse(JSON.parse(String(content).replace(/^```json\s*|\s*```$/g, '')))
    } catch {
      throw new ApiError(
        502,
        'INVALID_VOICE_COMMAND',
        'The provider returned an invalid command. Nothing was saved.',
      )
    }
  })
}
export async function conversationTurn(
  user: VoiceUser,
  input: unknown,
  base?: MySQLStore,
  understandLocal: (
    user: VoiceUser,
    text: string,
    context: Conversation,
  ) => Promise<ShopCommand> = async (_user, text, context) => textCommand(text, context),
) {
  const body = turnSchema.parse(input),
    hash = createHash('sha256').update(body.text).digest('hex'),
    store = base || (await getStore()),
    row = await store.withShopLock(shopOf(user), (locked) =>
      loadSession(user, body.sessionId, locked),
    ),
    snapshot = readConversation(row)
  if (row.status !== 'active')
    throw new ApiError(409, 'SESSION_CLOSED', 'Start a new Sarvam conversation.')
  const localAgora = row.config.engine === 'agora' && row.config.localToolFallback === true
  if (row.config.engine !== 'sarvam' && !localAgora)
    throw new ApiError(
      409,
      'ENGINE_MISMATCH',
      'Agora conversation turns must use its RTC agent and scoped ShopCommand tools; the Sarvam interpreter cannot serve an Agora session.',
    )
  function replay(context: Conversation) {
    if (context.processedIds?.[body.turnId] && context.processedIds[body.turnId] !== hash)
      throw new ApiError(
        409,
        'TURN_REQUEST_CHANGED',
        'This turn ID already belongs to another command.',
      )
    if (context.processed?.[body.turnId])
      return {
        ...(context.processed[body.turnId] as object),
        ...conversationView(context),
        replayed: true,
      }
    if (context.processedIds?.[body.turnId])
      throw new ApiError(
        409,
        'TURN_REPLAY_EXPIRED',
        'This turn was already processed. Review the latest draft.',
      )
  }
  const previous = replay(snapshot)
  if (previous) return previous
  const command = localAgora
    ? await understandLocal(user, body.text, snapshot)
    : await interpret(
        user,
        body.text,
        snapshot,
        row.mode === 'test',
        row.config.language || user.language || 'hi',
        row.config.settings,
      )
  return withConversation(
    user,
    body.sessionId,
    async (store, locked, context) => {
      const previous = replay(context)
      if (previous) return previous
      if (Object.keys(context.processedIds || {}).length >= 500)
        throw new ApiError(
          409,
          'CONTEXT_LIMIT',
          'Review and save or cancel the draft, then start a new conversation.',
        )
      if (
        (context.turnVersion || 0) !== (snapshot.turnVersion || 0) ||
        context.revision !== snapshot.revision ||
        context.history.length !== snapshot.history.length
      )
        throw new ApiError(
          409,
          'CONVERSATION_CHANGED',
          'Another turn finished first. Please repeat your latest request.',
        )
      const engine = localAgora ? 'agora' : 'sarvam'
      const previousDraft = context.draft ? structuredClone(context.draft) : undefined
      const proposed = await executeVoiceCommand(engine, user, command, context, store)
      const saved = await saveOrdinaryBill(user, store, locked, context, command, previousDraft)
      const result = saved
        ? {
            ...proposed,
            ...saved,
            response: saved.message,
            draft: saved.saved ? null : context.draft,
          }
        : proposed
      context.confirmationRequested = result.confirmationRequested === true
      if (result.deliveryBillId)
        context.deliveryReview = { billId: result.deliveryBillId, requestId: body.turnId }
      context.turnVersion = (context.turnVersion || 0) + 1
      context.history.push(
        { role: 'user', content: body.text },
        { role: 'assistant', content: result.response },
      )
      const reply = {
        ok: true,
        ...result,
        ...conversationView(context),
        testOnly: locked.mode === 'test',
        saved: saved?.saved === true,
        localFallback: localAgora,
      }
      context.processed = {
        ...Object.fromEntries(Object.entries(context.processed || {}).slice(-4)),
        [body.turnId]: reply,
      }
      context.processedIds = { ...context.processedIds, [body.turnId]: hash }
      await saveConversation(store, locked, context)
      return reply
    },
    store,
  )
}
