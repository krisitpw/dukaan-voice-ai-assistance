import 'server-only'
import { applyDraftEdits, applyDraftPatch } from './draft-edits'
import { draftMissing } from './action-fields'
import { resolveBillCustomer } from '../bill-customer'
import { randomUUID } from 'node:crypto'
import { getStore, MySQLStore } from '../mysql/store'
import { getPool } from '../mysql/database'
import { encryptCredential, decryptCredential } from '../provider-credentials'
import { ApiError } from '../api-error'
import { correlatePerformance, timed } from '../performance'
import type { requireAppUser } from '../app-auth'
import type { VoiceSettings } from './catalog'
import type { VoiceNavigation } from './navigation'
import { ordinaryBillCommand, ordinaryBillComplete } from './ordinary-bill'
import type { ShopCommand } from './commands'
const ordinaryBillAuthorization = Symbol('ordinary-bill-authorization')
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
  lastSaved?: {
    resource: string
    recordId: string
    message: string
    revision?: number
    automatic?: boolean
  }
  turnVersion?: number
  llmUsageId?: string
  usageId?: string
  processed?: Record<string, unknown>
  processedIds?: Record<string, string>
  deliveryReview?: { requestId: string; billId: string }
  confirmationRequested?: boolean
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
    inputMode?: string
    engine?: 'sarvam' | 'agora'
    engineSettings?: any
    requestHash?: string
    settings: VoiceSettings
    appId?: string
    language?: 'hi' | 'hinglish' | 'en'
    localToolFallback?: boolean
    autoSaveOrdinaryBills?: boolean
    toolActivity?: { toolCallId: string; startedAt: number }
    hasDraft?: boolean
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
export type ConversationSession = VoiceSession
export const unpack = (value: unknown): any =>
  typeof value === 'string' ? JSON.parse(value) : value
export async function findActiveVoiceSession(user: VoiceUser, store?: MySQLStore) {
  const db = store?.getTransactionConnection() || getPool()
  const [rows] = await timed('db', () =>
    db.query<any[]>(
      "SELECT id FROM dukaan_voice_sessions WHERE shop=? AND userId=? AND expiresAt>UTC_TIMESTAMP(3) AND status IN ('starting','active','STARTING','RUNNING') ORDER BY createdAt DESC LIMIT 1",
      [shopOf(user), user.id],
    ),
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
export async function findRecoverableDraft(user: VoiceUser, store?: MySQLStore) {
  const db = store?.getTransactionConnection() || getPool()
  const [rows] = await db.query<any[]>(
    "SELECT * FROM dukaan_voice_sessions WHERE shop=? AND userId=? AND mode='shop' AND context IS NOT NULL ORDER BY updatedAt DESC LIMIT 20",
    [shopOf(user), user.id],
  )
  for (const row of rows) {
    row.config = unpack(row.config)
    if (!row.config.engine || row.config.inputMode) continue
    const context = readConversation(row)
    if (context.draft) return { sessionId: row.id as string, draft: context.draft }
  }
  return null
}
export async function restoreDraftIntoSession(
  user: VoiceUser,
  sourceId: string,
  target: VoiceSession,
  store: MySQLStore,
): Promise<Conversation> {
  const source = await loadSession(user, sourceId, store, true, true)
  if (source.mode !== target.mode || target.mode !== 'shop')
    throw new ApiError(
      409,
      'SESSION_MODE_MISMATCH',
      'Only a shop draft can be restored into a shop conversation.',
    )
  if (
    new Date(source.expiresAt).getTime() > Date.now() &&
    ['active', 'starting'].includes(source.status)
  )
    throw new ApiError(
      409,
      'SESSION_ACTIVE',
      'Reconnect to the existing conversation before restoring its draft.',
    )
  const prior = readConversation(source)
  if (!prior.draft)
    throw new ApiError(
      409,
      'DRAFT_ALREADY_RESTORED',
      'This draft was already saved, cancelled or moved to another conversation.',
    )
  const revision = prior.revision + 1
  const restored: Conversation = {
    history: [],
    revision,
    draft: { ...prior.draft, revision },
    ...(prior.suspendedBill ? { suspendedBill: prior.suspendedBill } : {}),
  }
  prior.draft = undefined
  prior.suspendedBill = undefined
  prior.revision++
  prior.turnVersion = (prior.turnVersion || 0) + 1
  await saveConversation(store, source, prior)
  await saveConversation(store, target, restored)
  return restored
}
export async function loadSession(
  user: VoiceUser,
  id: string,
  store?: MySQLStore,
  lock = false,
  allowExpired = false,
): Promise<VoiceSession> {
  const row = await loadConversationSession(user, id, store, lock, allowExpired)
  if (row.config.inputMode)
    throw new ApiError(
      409,
      'INPUT_MODE_MISMATCH',
      'This retired input context cannot be used as a live voice session.',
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
  const [rows] = await timed('db', () =>
    db.query<any[]>(
      `SELECT * FROM dukaan_voice_sessions WHERE id=? AND shop=? AND userId=? ${lock ? 'FOR UPDATE' : ''}`,
      [id, shopOf(user), user.id],
    ),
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
/** Authoritative state accompanying every turn, poll, save and replay. */
export function conversationView(context: Conversation) {
  return {
    draft: context.draft || null,
    contextRevision: context.revision,
    turnVersion: context.turnVersion || 0,
    navigation: context.navigation || null,
    deliveryReview: context.deliveryReview || null,
    confirmationRequested: context.confirmationRequested === true && Boolean(context.draft),
    lastConfirmed: context.lastSaved || null,
    lastResponse:
      [...context.history]
        .reverse()
        .find((m) => m.role === 'assistant' && !m.content.startsWith('Backend confirmed'))
        ?.content || null,
  }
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
      "UPDATE dukaan_voice_sessions SET context=?,config=JSON_SET(config,'$.hasDraft',?),updatedAt=UTC_TIMESTAMP(3) WHERE id=? AND shop=? AND userId=?",
      [JSON.stringify(value), Boolean(context.draft), row.id, row.shop, row.userId],
    )
  row.context = value
  row.config.hasDraft = Boolean(context.draft)
}
export async function updateConversationDraft(
  user: VoiceUser,
  sessionId: string,
  revision: number,
  edits: unknown,
  base?: MySQLStore,
) {
  return withConversation(
    user,
    sessionId,
    async (store, row, context) => {
      const draft = context.draft
      if (!draft || draft.revision !== revision)
        throw new ApiError(
          409,
          'DRAFT_CHANGED',
          'The draft changed. Your typed changes are preserved; review the latest draft before retrying.',
        )
      const data = applyDraftPatch(draft, edits)
      if (JSON.stringify(data) === JSON.stringify(draft.data))
        return { ok: true, ...conversationView(context) }
      context.draft = { ...draft, data, revision: ++context.revision }
      context.draft.missing = draftMissing(context.draft)
      if (
        draft.resource === 'bills' &&
        data.customerName &&
        !data.customer &&
        !data.customerDetails
      )
        context.draft.missing.push(
          'मौजूदा ग्राहक चुनें, नए ग्राहक का नाम और मोबाइल भरें, या वॉक-इन ग्राहक चुनें।',
        )
      context.turnVersion = (context.turnVersion || 0) + 1
      await saveConversation(store, row, context)
      return { ok: true, ...conversationView(context) }
    },
    base,
    true,
  )
}
export async function withConversation<T>(
  user: VoiceUser,
  id: string,
  run: (store: MySQLStore, row: ConversationSession, context: Conversation) => Promise<T>,
  base?: MySQLStore,
  allowInactiveDraft = false,
) {
  return (base || (await getStore())).withShopLock(shopOf(user), async (store) => {
    const row = await loadConversationSession(user, id, store, true, allowInactiveDraft)
    if (!row.config.engine || row.config.inputMode)
      throw new ApiError(
        409,
        'LEGACY_SESSION',
        'End the old combined session and start an independent engine.',
      )
    if (!allowInactiveDraft && !['active', 'starting', 'RUNNING', 'STARTING'].includes(row.status))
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
  authorization?: typeof ordinaryBillAuthorization,
) {
  correlatePerformance({ sessionId, draftRevision: revision, action: 'confirm' })
  return withConversation(
    user,
    sessionId,
    async (store, row, context) => {
      if (row.mode !== 'shop')
        throw new ApiError(403, 'TEST_MODE', 'Voice tests cannot modify shop records.')
      const cx = store.getTransactionConnection()
      const automatic = authorization === ordinaryBillAuthorization
      if (automatic && !ordinaryBillComplete(context.draft))
        throw new ApiError(409, 'AUTO_SAVE_INELIGIBLE', 'This bill still requires review.')
      const { isExplicitConfirmation } = await import('./catalog')
      if (!automatic && !isExplicitConfirmation(confirmation))
        throw new ApiError(
          422,
          'CONFIRMATION_REQUIRED',
          'Explicit confirmation is required. Nothing was saved.',
        )
      const [previous] = await cx.query<any[]>(
        'SELECT resource,recordId FROM dukaan_voice_actions WHERE sessionId=? AND revision=?',
        [row.id, revision],
      )
      if (previous[0]) {
        const saved = previous[0]
        const doc = await store.findByID({
          collection: saved.resource,
          id: saved.recordId,
          user,
          overrideAccess: false,
          depth: 0,
        } as never)
        return {
          ok: true,
          saved: true,
          replayed: true,
          ...saved,
          ...conversationView(context),
          ...(saved.resource === 'bills'
            ? { invoiceNumber: (doc as any).invoiceNumber, total: Number((doc as any).total || 0) }
            : {}),
        }
      }
      const draft = context.draft
      if (
        !automatic &&
        row.config.toolActivity &&
        Date.now() - Number(row.config.toolActivity.startedAt) < 25000
      )
        throw new ApiError(
          409,
          'TOOL_EXECUTING',
          'The previous voice command is still executing. Review the updated draft before confirming.',
        )
      if (!draft || draft.revision !== revision)
        throw new ApiError(409, 'DRAFT_CHANGED', 'The draft changed. Review the latest details.')
      if (edits !== undefined) {
        draft.data = applyDraftEdits(draft, edits)
        draft.missing = []
      }
      if (draft.missing.length) throw new ApiError(422, 'DRAFT_INCOMPLETE', draft.missing.join(' '))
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
      if (draft.resource === 'bills' && !['update', 'cancel_bill'].includes(draft.operation || ''))
        draft.data = await resolveBillCustomer(store, user, draft.data)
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
          action: automatic ? 'voice.auto-save' : 'voice.confirm',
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
        ...(automatic ? { automatic: true } : {}),
        revision: draft.revision,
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
      context.revision++
      context.confirmationRequested = false
      context.draft = undefined
      if (draft.resource === 'customers' && context.suspendedBill) {
        context.draft = {
          ...context.suspendedBill,
          data: {
            ...context.suspendedBill.data,
            customer: doc.id,
            customerName: draft.data.name,
            customerDetails: null,
          },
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
        ...conversationView(context),
        ...(draft.resource === 'bills'
          ? {
              invoiceNumber: (doc as unknown as Record<string, unknown>).invoiceNumber,
              total: Number((doc as unknown as Record<string, unknown>).total || 0),
              customerName: String(draft.data.customerName || ''),
            }
          : {}),
      }
    },
    base,
    true,
  )
}

/** Called only while processing the just-validated command inside the session/shop lock. */
export async function saveOrdinaryBill(
  user: VoiceUser,
  store: MySQLStore,
  row: VoiceSession,
  context: Conversation,
  command: ShopCommand,
  previous?: Draft,
) {
  if (
    row.mode !== 'shop' ||
    row.config.autoSaveOrdinaryBills !== true ||
    context.suspendedBill ||
    context.pendingEdit ||
    !ordinaryBillCommand(command, previous, context.draft)
  )
    return null
  await saveConversation(store, row, context)
  let saved
  try {
    saved = await store.transaction((tx) =>
      confirmDraft(
        user,
        row.id,
        context.draft!.revision,
        '',
        undefined,
        tx,
        ordinaryBillAuthorization,
      ),
    )
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : 'The bill was not saved. Review the preserved draft and retry.'
    context.draft!.summary = message
    context.draft!.missing = [message]
    await saveConversation(store, row, context)
    return { saved: false as const, message, ...conversationView(context) }
  }
  const latest = readConversation(await loadSession(user, row.id, store, true))
  context.draft = undefined
  Object.assign(context, latest)
  return {
    ...saved,
    message: `बिल ${saved.invoiceNumber || ''} सेव हो गया। कुल ₹${Number(saved.total || 0).toLocaleString('en-IN')}।`,
  }
}
