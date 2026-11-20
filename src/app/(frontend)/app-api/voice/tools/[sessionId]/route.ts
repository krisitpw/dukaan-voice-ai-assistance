import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { getPool } from '@/lib/mysql/database'
import { getStore } from '@/lib/mysql/store'
import { ApiError, errorResponse, readJson } from '@/lib/app-auth'
import { withConversation, saveConversation, type VoiceUser } from '@/lib/voice/repository'
import { executeVoiceCommand } from '@/lib/voice/assistant'
import { commandSchema } from '@/lib/voice/commands'
import { privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'
import { trackService } from '@/lib/subscriptions'
export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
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
    const body = await readJson(request),
      command = commandSchema.parse(body.arguments ?? body)
    const result = await trackService(row.shop, 'llm', 'agora', 1, () =>
      withConversation(user, sessionId, async (tx, session, conversation) => {
        const result = await executeVoiceCommand('agora', user, command, conversation, tx)
        conversation.turnVersion = (conversation.turnVersion || 0) + 1
        conversation.history.push({ role: 'assistant', content: result.response })
        await saveConversation(tx, session, conversation)
        return {
          ...result,
          draft: conversation.draft || null,
          saved: false,
          lastConfirmed: conversation.lastSaved || null,
          confirmationRequired: Boolean(conversation.draft),
          notice: 'Only the authenticated app confirmation endpoint can save this draft.',
        }
      }),
    )
    return privateJSON(result)
  } catch (error) {
    return errorResponse(error)
  }
}
