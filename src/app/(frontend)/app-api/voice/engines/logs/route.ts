import { z } from 'zod'
import { requireSuperadmin } from '@/lib/platform'
import { errorResponse } from '@/lib/app-auth'
import { getPool } from '@/lib/mysql/database'
import { privateJSON } from '@/lib/voice/http'
export async function GET(request: Request) {
  try {
    await requireSuperadmin()
    const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(10000)
        .parse(new URL(request.url).searchParams.get('page') || 1),
      limit = 25
    const [sessions] = await getPool().query<any[]>(
      "SELECT id,shop,JSON_UNQUOTE(JSON_EXTRACT(config,'$.engine')) AS engine,JSON_EXTRACT(config,'$.metrics') AS metrics,mode,status,createdAt,updatedAt,expiresAt FROM dukaan_voice_sessions ORDER BY createdAt DESC LIMIT ? OFFSET ?",
      [limit, (page - 1) * limit],
    )
    const [totals] = await getPool().query<any[]>(
      'SELECT COUNT(*) AS total FROM dukaan_voice_sessions',
    )
    const [usage] = await getPool().query<any[]>(
      "SELECT provider,capability,success,errorCode,COUNT(*) AS requests,SUM(units) AS units,AVG(latencyMs) AS averageLatencyMs FROM dukaan_usage_events WHERE provider IN ('sarvam','agora','agora-session') AND createdAt>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) GROUP BY provider,capability,success,errorCode",
    )
    return privateJSON({
      ok: true,
      sessions,
      page,
      total: Number(totals[0].total),
      usage,
      notice:
        'Metadata only. Encrypted conversation context, credentials and raw audio are never returned. Units are service estimates, not provider invoices.',
    })
  } catch (error) {
    return errorResponse(error)
  }
}
