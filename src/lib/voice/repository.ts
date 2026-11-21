import 'server-only'
import { applyDraftEdits } from './draft-edits'
import { randomUUID } from 'node:crypto'
import { getStore, MySQLStore } from '../mysql/store'
import { getPool } from '../mysql/database'
import { encryptCredential, decryptCredential } from '../provider-credentials'
import { ApiError } from '../api-error'
import type { requireAppUser } from '../app-auth'
import type { VoiceSettings } from './catalog'
import type { VoiceNavigation } from './navigation'
export type VoiceUser = Awaited<ReturnType<typeof requireAppUser>>
export const shopOf = (user: VoiceUser) =>
  String(typeof user.shop === 'object' ? user.shop!.id : user.shop)
export type Draft = {
  resource: 'bills' | 'expenses' | 'payments' | 'inventory-movements' | 'products' | 'customers'
  operation?: 'create' | 'update' | 'replace_bill' | 'cancel_bill'
  recordId?: string
  sourceUpdatedAt?: string
  data: Record<string, unknown>
  missing: string[]
  revision: number
  summary: string
}
export type Conversation = {
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  mode?: 'shop' | 'test'
  draft?: Draft
  revision: number
  lastSaved?: { resource: string; recordId: string; message: string }
  turnVersion?: number
  llmUsageId?: string
  usageId?: string
  processed?: Record<string, unknown>
  processedTurnIds?: string[]
  agoraToolIds?: string[]
  agoraTools?: Record<string, { hash: string; result: Record<string, unknown> }>
  navigation?: VoiceNavigation | 'bills'
  pendingEdit?: { resource: 'bills' | 'products' | 'customers' | 'expenses' }
  suspendedBill?: Draft
}
export type VoiceSession = {
  id: string
  shop: string
  userId: string
  requestId: string
  transport: 'agora' | 'browser'
  mode: 'test' | 'shop'
  status: string
  config: {
    inputMode?: never
    engine?: 'sarvam' | 'agora'
    engineSettings?: any
    requestHash?: string
    settings: VoiceSettings
    appId?: string
    language?: 'hi' | 'hinglish' | 'en'
    localToolFallback?: boolean
  }
  channel: string
  clientUid: string
  agentUid: string
  remoteId: string | null
  toolHash: string | null
  expiresAt: Date
  createdAt: Date
  context: unknown
}
export type DictationSession = Omit<VoiceSession, 'config'> & {
  config: { inputMode: 'dictation'; engine?: never }
}
export type ConversationSession = VoiceSession | DictationSession
export const unpack = (value: unknown): any =>
  typeof value === 'string' ? JSON.parse(value) : value
export async function findActiveVoiceSession(user: VoiceUser, store?: MySQLStore) {
  const db = store?.getTransactionConnection() || getPool()
  const [rows] = await db.query<any[]>(
    "SELECT id FROM dukaan_voice_sessions WHERE shop=? AND userId=? AND expiresAt>UTC_TIMESTAMP(3) AND status IN ('starting','active','STARTING','RUNNING') ORDER BY createdAt DESC LIMIT 1",
    [shopOf(user), user.id],
  )
  if (!rows[0]) return null
  const row = await loadSession(user, rows[0].id, store, false, true)
  if (
    new Date(row.expiresAt).getTime() <= Date.now() ||
    !['starting', 'active', 'STARTING', 'RUNNING'].includes(row.status)
  )
    return null
  return {
    sessionId: row.id,
    engine: row.config.engine,
    mode: row.mode,
    status: row.status,
    expiresAt: new Date(row.expiresAt).toISOString(),
  }
}
export async function loadSession(
  user: VoiceUser,
  id: string,
  store?: MySQLStore,
  lock = false,
  allowExpired = false,
): Promise<VoiceSession> {
  const row = await loadConversationSession(user, id, store, lock, allowExpired)
  if (row.config.inputMode === 'dictation')
    throw new ApiError(
      409,
      'INPUT_MODE_MISMATCH',
      'Dictation contexts cannot be used as live voice sessions.',
    )
  return row as VoiceSession
}
export async function loadConversationSession(
  user: VoiceUser,
  id: string,
  store?: MySQLStore,
  lock = false,
  allowExpired = false,
): Promise<ConversationSession> {
  const db = store?.getTransactionConnection() || getPool()
  const [rows] = await db.query<any[]>(
    `SELECT * FROM dukaan_voice_sessions WHERE id=? AND shop=? AND userId=? ${lock ? 'FOR UPDATE' : ''}`,
    [id, shopOf(user), user.id],
  )
  if (!rows[0]) throw new ApiError(404, 'SESSION_NOT_FOUND', 'Voice session not found.')
  const row = rows[0]
  row.config = unpack(row.config)
  row.context = unpack(row.context)
  if (!allowExpired && new Date(row.expiresAt).getTime() < Date.now())
    throw new ApiError(
      410,
      'SESSION_EXPIRED',
      'This voice session expired. Start a new conversation.',
    )
  return row
}
export function readConversation(row: ConversationSession): Conversation {
  const context = row.context
    ? JSON.parse(decryptCredential('agora', `voice-context:${row.id}`, unpack(row.context)))
    : { history: [], revision: 0 }
  return { ...context, mode: row.mode }
}
export async function saveConversation(
  store: MySQLStore,
  row: ConversationSession,
  context: Conversation,
) {
  const value = encryptCredential(
    'agora',
    `voice-context:${row.id}`,
    JSON.stringify({ ...context, history: context.history.slice(-20) }),
  )
  await store
    .getTransactionConnection()
    .execute(
      'UPDATE dukaan_voice_sessions SET context=?,updatedAt=UTC_TIMESTAMP(3) WHERE id=? AND shop=? AND userId=?',
      [JSON.stringify(value), row.id, row.shop, row.userId],
    )
}
export async function withConversation<T>(
  user: VoiceUser,
  id: string,
  run: (store: MySQLStore, row: ConversationSession, context: Conversation) => Promise<T>,
  base?: MySQLStore,
) {
  return (base || (await getStore())).withShopLock(shopOf(user), async (store) => {
    const row = await loadConversationSession(user, id, store, true)
    if (!row.config.engine && row.config.inputMode !== 'dictation')
      throw new ApiError(
        409,
        'LEGACY_SESSION',
        'End the old combined session and start an independent engine.',
      )
    if (
      !['active', 'starting', 'RUNNING', 'STARTING'].includes(row.status) &&
      !(row.config.inputMode === 'dictation' && row.status === 'dictation')
    )
      throw new ApiError(409, 'SESSION_CLOSED', 'Start a new voice conversation.')
    return run(store, row, readConversation(row))
  })
}
export async function confirmDraft(
  user: VoiceUser,
  sessionId: string,
  revision: number,
  confirmation: string,
  edits?: unknown,
  base?: MySQLStore,
) {
  return withConversation(
    user,
    sessionId,
    async (store, row, context) => {
      if (row.mode !== 'shop')
        throw new ApiError(403, 'TEST_MODE', 'Voice tests cannot modify shop records.')
      const cx = store.getTransactionConnection()
      const { isExplicitConfirmation } = await import('./catalog')
      if (!isExplicitConfirmation(confirmation))
        throw new ApiError(
          422,
          'CONFIRMATION_REQUIRED',
          'Explicit confirmation is required. Nothing was saved.',
        )
      const [previous] = await cx.query<any[]>(
        'SELECT resource,recordId FROM dukaan_voice_actions WHERE sessionId=? AND revision=?',
        [row.id, revision],
      )
      if (previous[0]) return { ok: true, saved: true, replayed: true, ...previous[0] }
      const draft = context.draft
      if (!draft || draft.revision !== revision)
        throw new ApiError(409, 'DRAFT_CHANGED', 'The draft changed. Review the latest details.')
      if (edits !== undefined) {
        draft.data = applyDraftEdits(draft, edits)
        draft.missing = []
      }
      if (draft.missing.length) throw new ApiError(422, 'DRAFT_INCOMPLETE', draft.missing.join(' '))
      if (draft.resource === 'bills' && draft.data.customerName && !draft.data.customer) {
        const result = await store.find({
          collection: 'customers',
          limit: 20,
          pagination: false,
          depth: 0,
          user,
          overrideAccess: false,
          where: { name: { equals: String(draft.data.customerName) } },
        })
        if (result.docs.length > 1)
          throw new ApiError(
            422,
            'AMBIGUOUS_CUSTOMER',
            'Choose the correct matching customer in the bill form, or clear the customer name to use a walk-in customer.',
          )
        if (result.docs.length === 1) draft.data.customer = result.docs[0].id
      }
      draft.data = applyDraftEdits(draft, {})
      if (['update', 'replace_bill', 'cancel_bill'].includes(draft.operation || '')) {
        if (!draft.recordId || !draft.sourceUpdatedAt)
          throw new ApiError(
            409,
            'RECORD_VERSION_REQUIRED',
            'Open the record again before saving edits.',
          )
        const current = await store.findByID({
          collection: draft.resource,
          id: draft.recordId,
          user,
          overrideAccess: false,
          depth: 0,
        })
        if (Date.parse(current.updatedAt) !== Date.parse(draft.sourceUpdatedAt))
          throw new ApiError(
            409,
            'RECORD_CHANGED',
            'This record changed elsewhere. Your draft is preserved. Review the latest record before saving.',
          )
        if (draft.operation === 'replace_bill') {
          const bill = current as unknown as Record<string, unknown>
          const payments = await store.find({
            collection: 'payments',
            where: { bill: { equals: draft.recordId } },
            user,
            overrideAccess: false,
            depth: 0,
            limit: 1,
          })
          if (bill.paymentStatus !== 'due' || payments.totalDocs)
            throw new ApiError(
              409,
              'PAYMENT_WORKFLOW',
              'Only an unpaid bill without payment entries can be replaced.',
            )
          await store.update({
            collection: 'bills',
            id: draft.recordId,
            data: { paymentStatus: 'cancelled' },
            user,
            overrideAccess: false,
          })
        }
      }
      const doc =
        draft.operation === 'update' || draft.operation === 'cancel_bill'
          ? await store.update({
              collection: draft.resource,
              id: draft.recordId!,
              data:
                draft.operation === 'cancel_bill'
                  ? { ...draft.data, paymentStatus: 'cancelled' }
                  : draft.data,
              user,
              overrideAccess: false,
            } as never)
          : await store.create({
              collection: draft.resource,
              data: draft.data,
              user,
              overrideAccess: false,
            } as never)
      await cx.execute(
        'INSERT INTO dukaan_voice_actions (id,sessionId,revision,resource,recordId,createdAt) VALUES (?,?,?,?,?,UTC_TIMESTAMP(3))',
        [randomUUID(), row.id, revision, draft.resource, doc.id],
      )
      await store.create({
        collection: 'audit-logs',
        overrideAccess: true,
        data: {
          shop: row.shop,
          actor: user.id,
          action: 'voice.confirm',
          resource: draft.resource,
          resourceId: doc.id,
          metadata: {
            sessionId: row.id,
            revision,
            operation: draft.operation || 'create',
            sourceRecordId: draft.recordId,
          },
        },
      })
      const messages: Record<string, string> = {
        bills: 'आपका बिल सफलतापूर्वक बन गया है।',
        expenses: 'आपका खर्च सेव हो गया है।',
        payments: 'भुगतान दर्ज हो गया है।',
        'inventory-movements': 'स्टॉक अपडेट हो गया है।',
        products: 'सामान की जानकारी सेव हो गई है।',
        customers: 'ग्राहक की जानकारी सेव हो गई है।',
      }
      context.lastSaved = {
        resource: draft.resource,
        recordId: doc.id,
        message:
          draft.operation === 'cancel_bill'
            ? 'बिल रद्द हो गया है। स्टॉक वापस कर दिया है।'
            : draft.operation === 'replace_bill'
              ? 'पुराना बिल रद्द करके संशोधित बिल नए नंबर से सेव कर दिया है।'
              : draft.operation === 'update'
                ? 'आपके बदलाव सेव हो गए हैं।'
                : messages[draft.resource],
      }
      context.turnVersion = (context.turnVersion || 0) + 1
      context.draft = undefined
      if (draft.resource === 'customers' && context.suspendedBill) {
        context.draft = {
          ...context.suspendedBill,
          data: { ...context.suspendedBill.data, customer: doc.id, customerName: draft.data.name },
          revision: ++context.revision,
        }
        const { draftMissing } = await import('./action-fields')
        context.draft.missing = draftMissing(context.draft)
        context.suspendedBill = undefined
      }
      context.history.push({
        role: 'assistant',
        content: `Backend confirmed ${draft.resource} saved: ${doc.id}.`,
      })
      await saveConversation(store, row, context)
      return {
        ok: true,
        saved: true,
        resource: draft.resource,
        recordId: doc.id,
        replayed: false,
        message: context.lastSaved.message,
        draft: context.draft || null,
        ...(draft.resource === 'bills'
          ? {
              total: Number((doc as unknown as Record<string, unknown>).total || 0),
              customerName: String(draft.data.customerName || ''),
            }
          : {}),
      }
    },
    base,
  )
}
