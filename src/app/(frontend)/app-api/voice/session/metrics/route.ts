import { z } from 'zod'
import { requireAppUser, errorResponse, readJson } from '@/lib/app-auth'
import { loadSession, shopOf } from '@/lib/voice/repository'
import { getStore } from '@/lib/mysql/store'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'
const latency = z.number().finite().min(0).max(3600000).nullable()
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-metrics:${user.id}`, 30)
    const body = z
      .object({
        sessionId: z.uuid(),
        startup: latency,
        firstTranscript: latency,
        firstAudio: latency,
        responseTime: latency,
        reconnects: z.number().int().min(0).max(10000),
        interrupts: z.number().int().min(0).max(10000),
      })
      .strict()
      .parse(await readJson(request))
    await (
      await getStore()
    ).withShopLock(shopOf(user), async (store) => {
      const row = await loadSession(user, body.sessionId, store, true, true)
      const { sessionId, ...metrics } = body
      await store
        .getTransactionConnection()
        .execute(
          "UPDATE dukaan_voice_sessions SET config=JSON_SET(config,'$.metrics',JSON_EXTRACT(?,'$')) WHERE id=? AND shop=? AND userId=?",
          [JSON.stringify(metrics), row.id, shopOf(user), user.id],
        )
    })
    return privateJSON({
      ok: true,
      source: 'client-observed',
      notice: 'Metrics never determine billing or authorization.',
    })
  } catch (error) {
    return errorResponse(error)
  }
}
