import 'server-only'
import { applyDraftEdits } from './draft-edits'
import { randomUUID } from 'node:crypto'
import { getStore, MySQLStore } from '../mysql/store'
import { getPool } from '../mysql/database'
import { encryptCredential, decryptCredential } from '../provider-credentials'
import { ApiError } from '../api-error'
import type { requireAppUser } from '../app-auth'
import type { VoiceSettings } from './catalog'
export type VoiceUser = Awaited<ReturnType<typeof requireAppUser>>
export const shopOf = (user: VoiceUser) =>
  String(typeof user.shop === 'object' ? user.shop!.id : user.shop)
export type Draft = {
  resource: 'bills' | 'expenses' | 'payments' | 'inventory-movements'
  data: Record<string, unknown>
  missing: string[]
  revision: number
  summary: string
}
export type Conversation = {
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  draft?: Draft
  revision: number
  lastSaved?: { resource: string; recordId: string; message: string }
  turnVersion?: number
  llmUsageId?: string
  usageId?: string
  processed?: Record<string, unknown>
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
    engine?: 'sarvam' | 'agora'
    engineSettings?: any
    requestHash?: string
    settings: VoiceSettings
    appId?: string
    language?: 'hi' | 'hinglish' | 'en'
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
export const unpack = (value: unknown): any =>
  typeof value === 'string' ? JSON.parse(value) : value
export async function loadSession(
  user: VoiceUser,
  id: string,
  store?: MySQLStore,
  lock = false,
  allowExpired = false,
): Promise<VoiceSession> {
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
export function readConversation(row: VoiceSession): Conversation {
  return row.context
    ? JSON.parse(decryptCredential('agora', `voice-context:${row.id}`, unpack(row.context)))
    : { history: [], revision: 0 }
}
export async function saveConversation(
  store: MySQLStore,
  row: VoiceSession,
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
  run: (store: MySQLStore, row: VoiceSession, context: Conversation) => Promise<T>,
  base?: MySQLStore,
) {
  return (base || (await getStore())).withShopLock(shopOf(user), async (store) => {
    const row = await loadSession(user, id, store, true)
    if (!row.config.engine)
      throw new ApiError(
        409,
        'LEGACY_SESSION',
        'End the old combined session and start an independent engine.',
      )
    if (!['active', 'starting', 'RUNNING', 'STARTING'].includes(row.status))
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
      const [previous] = await cx.query<any[]>(
        'SELECT resource,recordId FROM dukaan_voice_actions WHERE sessionId=? AND revision=?',
        [row.id, revision],
      )
      if (previous[0]) return { ok: true, saved: true, replayed: true, ...previous[0] }
      const { isExplicitConfirmation } = await import('./catalog')
      if (!isExplicitConfirmation(confirmation))
        throw new ApiError(
          422,
          'CONFIRMATION_REQUIRED',
          'Explicit confirmation is required. Nothing was saved.',
        )
      const draft = context.draft
      if (!draft || draft.revision !== revision)
        throw new ApiError(409, 'DRAFT_CHANGED', 'The draft changed. Review the latest details.')
      if (edits !== undefined) {
        draft.data = applyDraftEdits(draft, edits)
        draft.missing = []
      }
      if (draft.missing.length) throw new ApiError(422, 'DRAFT_INCOMPLETE', draft.missing.join(' '))
      const doc = await store.create({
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
          metadata: { sessionId: row.id, revision },
        },
      })
      const messages: Record<string, string> = {
        bills: 'आपका बिल सफलतापूर्वक बन गया है।',
        expenses: 'आपका खर्च सेव हो गया है।',
        payments: 'भुगतान दर्ज हो गया है।',
        'inventory-movements': 'स्टॉक अपडेट हो गया है।',
      }
      context.lastSaved = {
        resource: draft.resource,
        recordId: doc.id,
        message: messages[draft.resource],
      }
      context.turnVersion = (context.turnVersion || 0) + 1
      context.draft = undefined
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
      }
    },
    base,
  )
}
