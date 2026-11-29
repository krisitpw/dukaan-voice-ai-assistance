import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '../api-error'
import type { MySQLStore } from '../mysql/store'
import { trackService } from '../subscriptions'
import { correlatePerformance } from '../performance'
import { executeVoiceCommand } from './assistant'
import { commandSchema } from './commands'
import {
  saveConversation,
  saveOrdinaryBill,
  withConversation,
  shopOf,
  conversationView,
  type VoiceUser,
} from './repository'

// The managed model proposes commands; Agora supplies the call ID outside those arguments.
export const agoraToolArguments = z
  .object({
    command: commandSchema,
    draftRevision: z
      .number()
      .int()
      .nonnegative()
      .describe('Use contextRevision from the latest tool result, or 0 before the first command.'),
  })
  .strict()
export const agoraToolEnvelope = z
  .object({
    arguments: commandSchema,
    draftRevision: z.number().int().nonnegative(),
    toolCallId: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[\w.-]+$/),
  })
  .strict()

export async function executeAgoraTool(
  user: VoiceUser,
  sessionId: string,
  input: unknown,
  store?: MySQLStore,
) {
  const body = agoraToolEnvelope.parse(input)
  correlatePerformance({
    sessionId,
    toolCallId: body.toolCallId,
    action: body.arguments.action,
    draftRevision: body.draftRevision,
  })
  const hash = createHash('sha256')
    .update(JSON.stringify({ command: body.arguments, revision: body.draftRevision }))
    .digest('hex')
  return withConversation(
    user,
    sessionId,
    async (tx, session, context) => {
      if (
        session.config.engine !== 'agora' ||
        session.transport !== 'agora' ||
        session.mode !== 'shop' ||
        session.status !== 'active'
      )
        throw new ApiError(
          409,
          'AGORA_SESSION_REQUIRED',
          'Use an active Agora shop session for ShopCommand.',
        )
      const prior = context.agoraTools?.[body.toolCallId]
      if (prior) {
        if (prior.hash !== hash)
          throw new ApiError(
            409,
            'TOOL_REQUEST_CHANGED',
            'This tool call ID already belongs to another command.',
          )
        correlatePerformance({ draftRevision: context.revision })
        return { ...prior.result, ...conversationView(context), replayed: true }
      }
      if (context.agoraToolIds?.includes(body.toolCallId))
        throw new ApiError(
          409,
          'TOOL_REPLAY_EXPIRED',
          'This tool call was already processed. Review the latest context before continuing.',
        )
      if ((context.agoraToolIds?.length || 0) >= 500)
        throw new ApiError(
          409,
          'CONTEXT_LIMIT',
          'Review and save or cancel the draft, then start a new conversation.',
        )
      const readOnly = [
        'chat',
        'report',
        'insights',
        'dues',
        'low_stock',
        'stock',
        'search_customer',
        'search_product',
        'get_bill_total',
        'get_bill_summary',
      ].includes(body.arguments.action)
      if (body.draftRevision !== context.revision && !readOnly)
        throw new ApiError(
          409,
          'DRAFT_CHANGED',
          'The draft changed. Call a read-only query to retrieve the current contextRevision before editing.',
          { contextRevision: context.revision },
        )
      return trackService(
        shopOf(user),
        'llm',
        'agora',
        1,
        async () => {
          const previousDraft = context.draft ? structuredClone(context.draft) : undefined
          const proposed = await executeVoiceCommand('agora', user, body.arguments, context, tx)
          const saved = await saveOrdinaryBill(
            user,
            tx,
            session,
            context,
            body.arguments,
            previousDraft,
          )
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
            context.deliveryReview = { billId: result.deliveryBillId, requestId: body.toolCallId }
          context.turnVersion = (context.turnVersion || 0) + 1
          correlatePerformance({ draftRevision: context.revision })
          context.history.push({ role: 'assistant', content: result.response })
          const reply = {
            ...result,
            ...conversationView(context),
            saved: saved?.saved === true,
            lastConfirmed: context.lastSaved || null,
            confirmationRequired: Boolean(context.draft),
            notice: saved?.saved
              ? 'The authenticated service validated and saved this complete ordinary bill.'
              : 'Review incomplete or consequential changes before confirming.',
          }
          context.agoraTools = {
            ...Object.fromEntries(Object.entries(context.agoraTools || {}).slice(-19)),
            [body.toolCallId]: { hash, result: reply },
          }
          context.agoraToolIds = [...(context.agoraToolIds || []), body.toolCallId]
          await saveConversation(tx, session, context)
          return { ...reply, replayed: false }
        },
        tx,
      )
    },
    store,
  )
}
