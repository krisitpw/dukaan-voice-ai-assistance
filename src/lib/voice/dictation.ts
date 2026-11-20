import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from '../api-error'
import { getStore, type MySQLStore } from '../mysql/store'
import { requireFeature } from '../subscriptions'
import { understandIntent } from '../command-understanding'
import { commandSchema, runCommand } from './commands'
import { intentCommand, parseTextCommand } from './text-command'
import {
  loadConversationSession,
  readConversation,
  saveConversation,
  shopOf,
  withConversation,
  type Conversation,
  type VoiceUser,
} from './repository'
import { calculateBillAmounts } from '../bill-calculations'

export const dictationTurnSchema = z
  .object({
    sessionId: z.uuid().optional(),
    requestId: z.uuid(),
    turnId: z.uuid(),
    text: z.string().trim().min(1).max(2000),
  })
  .strict()

// Reuse the command service, never the speech provider or RTC lifecycle.
export async function understandDictation(user: VoiceUser, text: string, context: Conversation) {
  const numericText = text
    .normalize('NFKC')
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
  if (/\d[.,]\s*[.,]|\d\.\d*\.|\d,\s*\d|[+-]\s*\d|(?:^|[^\d])\.\d/.test(numericText))
    throw new ApiError(
      422,
      'AMBIGUOUS_NUMBER',
      'Use unambiguous decimal numbers, for example 1.25 kg. Your draft was preserved.',
    )
  const local = parseTextCommand(text, context)
  if (local) return local
  const result = await understandIntent(
    user,
    context.draft?.resource === 'bills' ? `Continue the current bill: ${text}` : text,
  )
  return intentCommand(result.intent)
}

export async function dictationTurn(
  user: VoiceUser,
  input: unknown,
  base?: MySQLStore,
  understand: typeof understandDictation = understandDictation,
) {
  const body = dictationTurnSchema.parse(input),
    store = base || (await getStore())
  await requireFeature(shopOf(user), undefined, store)
  // Existing encrypted conversation storage, explicitly marked as text-only.
  // No agent, channel, RTC token, speech usage reservation or provider session is created.
  const id =
    body.sessionId ||
    (await store.withShopLock(shopOf(user), async (locked) => {
      const cx = locked.getTransactionConnection()
      const [previous] = await cx.query<any[]>(
        'SELECT id FROM dukaan_voice_sessions WHERE shop=? AND userId=? AND requestId=?',
        [shopOf(user), user.id, body.requestId],
      )
      if (previous[0]) return String(previous[0].id)
      const id = randomUUID()
      await cx.execute(
        'INSERT INTO dukaan_voice_sessions (id,shop,userId,requestId,transport,mode,status,config,channel,clientUid,agentUid,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))',
        [
          id,
          shopOf(user),
          user.id,
          body.requestId,
          'browser',
          'shop',
          'dictation',
          JSON.stringify({ inputMode: 'dictation' }),
          '',
          '',
          '',
          7200,
        ],
      )
      return id
    }))
  // The root store has no transaction connection. Read through the scoped
  // transaction supplied by withShopLock, just as creation and draft writes do.
  const row = await store.withShopLock(shopOf(user), (locked) =>
    loadConversationSession(user, id, locked),
  )
  if (row.config.inputMode !== 'dictation' || row.status !== 'dictation' || row.mode !== 'shop')
    throw new ApiError(
      409,
      'INPUT_MODE_MISMATCH',
      'Use a separate dictation context; live voice sessions cannot process dictation turns.',
    )
  const snapshot = readConversation(row)
  if (snapshot.processed?.[body.turnId]) return snapshot.processed[body.turnId]
  const command = commandSchema.parse(await understand(user, body.text, snapshot))
  if (
    ![
      'chat',
      'open_create_bill',
      'open_billing_module',
      'draft_bill',
      'add_bill_items',
      'remove_bill_item',
      'update_bill_item',
      'set_bill_customer',
      'apply_bill_discount',
      'remove_bill_discount',
      'get_bill_total',
      'clear_bill',
      'cancel_draft',
      'request_save',
    ].includes(command.action)
  )
    throw new ApiError(
      422,
      'BILLING_COMMAND_REQUIRED',
      'This input accepts billing commands. Use the other shop modules for this action.',
    )
  return withConversation(
    user,
    id,
    async (locked, current, context) => {
      if (context.processed?.[body.turnId]) return context.processed[body.turnId]
      if (
        context.revision !== snapshot.revision ||
        (context.turnVersion || 0) !== (snapshot.turnVersion || 0)
      )
        throw new ApiError(
          409,
          'DRAFT_CHANGED',
          'The draft changed. Review it before resubmitting.',
        )
      const result = await runCommand(user, command, context, locked)
      context.turnVersion = (context.turnVersion || 0) + 1
      context.history.push(
        { role: 'user', content: body.text },
        { role: 'assistant', content: result.response },
      )
      const draft = context.draft || null
      const totals =
        draft?.resource === 'bills'
          ? calculateBillAmounts(
              (draft.data.items || []) as Parameters<typeof calculateBillAmounts>[0],
              Number(draft.data.discount || 0),
            )
          : undefined
      const reply = {
        ...result,
        sessionId: id,
        expiresAt: new Date(current.expiresAt).toISOString(),
        inputMode: 'dictation',
        draft,
        totals,
        saved: false,
        // "Save bill" requests review. Only the existing confirmation endpoint can write.
        confirmationRequested: command.action === 'request_save' || result.confirmationRequested,
      }
      context.processed = {
        ...Object.fromEntries(Object.entries(context.processed || {}).slice(-4)),
        [body.turnId]: reply,
      }
      await saveConversation(locked, current, context)
      return reply
    },
    store,
  )
}
