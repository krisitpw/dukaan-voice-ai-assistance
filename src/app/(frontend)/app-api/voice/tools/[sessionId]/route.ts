import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { getPool } from '@/lib/mysql/database'
import { getStore } from '@/lib/mysql/store'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { type VoiceUser } from '@/lib/voice/repository'
import { executeAgoraTool, agoraToolEnvelope } from '@/lib/voice/agora-tool'
import { privateJSON } from '@/lib/voice/http'
import { instrumentRoute, timed } from '@/lib/performance'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  return instrumentRoute('agora.tool', (req) => handle(req, context))(request)
}
async function handle(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await context.params
    z.uuid().parse(sessionId)
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
    if (!token || token.length > 256)
      throw new ApiError(401, 'TOOL_AUTH_REQUIRED', 'Invalid tool capability.')
    const [rows] = await getPool().query<any[]>(
      "SELECT shop,userId,toolHash FROM dukaan_voice_sessions WHERE id=? AND JSON_UNQUOTE(JSON_EXTRACT(config,'$.engine'))='agora' AND transport='agora' AND mode='shop' AND status='active' AND expiresAt>UTC_TIMESTAMP(3)",
      [sessionId],
    )
    const row = rows[0],
      hash = createHash('sha256').update(token).digest('hex')
    if (!row?.toolHash || !timingSafeEqual(Buffer.from(row.toolHash), Buffer.from(hash)))
      throw new ApiError(401, 'TOOL_AUTH_REQUIRED', 'Invalid tool capability.')
    enforceRateLimit(`voice-tool:${sessionId}`, 40)
    const store = await getStore(),
      user = {
        ...(await store.findByID({
          collection: 'users',
          id: row.userId,
          overrideAccess: true,
          depth: 0,
        })),
        collection: 'users' as const,
      } as VoiceUser
    const shop = await store.findByID({
      collection: 'shops',
      id: row.shop,
      overrideAccess: true,
      depth: 0,
    })
    if (
      !user.active ||
      shop.status === 'suspended' ||
      String(typeof user.shop === 'object' ? user.shop!.id : user.shop) !== row.shop
    )
      throw new ApiError(403, 'TOOL_FORBIDDEN', 'Shop access is disabled.')
    const body = agoraToolEnvelope.parse(await readJson(request))
    // Visible before taking the business lock, so polling can report actual execution.
    // Expiration bounds stale activity if the process is killed before cleanup.
    await timed('db', () =>
      getPool().execute(
        "UPDATE dukaan_voice_sessions SET config=JSON_SET(config,'$.toolActivity',JSON_OBJECT('toolCallId',?,'startedAt',?)) WHERE id=? AND toolHash=? AND status='active'",
        [body.toolCallId, Date.now(), sessionId, hash],
      ),
    )
    try {
      const result = await executeAgoraTool(user, sessionId, body, store)
      return privateJSON(result)
    } finally {
      await timed('db', () =>
        getPool().execute(
          "UPDATE dukaan_voice_sessions SET config=JSON_REMOVE(config,'$.toolActivity') WHERE id=? AND JSON_UNQUOTE(JSON_EXTRACT(config,'$.toolActivity.toolCallId'))=?",
          [sessionId, body.toolCallId],
        ),
      ).catch(() => {})
    }
  } catch (error) {
    return errorResponse(error)
  }
}
