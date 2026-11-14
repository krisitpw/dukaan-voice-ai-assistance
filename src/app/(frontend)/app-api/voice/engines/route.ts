import { z } from 'zod'
import { requireSuperadmin, assertSameOrigin, platformAudit } from '@/lib/platform'
import { errorResponse, readJson } from '@/lib/app-auth'
import { getEngineSettings, saveEngineSettings } from '@/lib/voice/engine-settings'
import { agoraSnapshot, engineSchema } from '@/lib/voice/engines'
import { savedTestAgent } from '@/lib/voice/agora'
import { privateJSON } from '@/lib/voice/http'
import { engineReadiness } from '@/lib/voice/engine-status'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function GET() {
  try {
    await requireSuperadmin()
    return privateJSON({ ok: true, ...(await engineReadiness()) })
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const admin = await requireSuperadmin()
    enforceRateLimit(`voice-engine-settings:${admin.id}`, 20)
    const body = z
      .object({
        engine: engineSchema,
        settings: z.unknown().optional(),
        provision: z.boolean().default(false),
      })
      .strict()
      .parse(await readJson(request))
    const settings =
      body.settings === undefined
        ? await getEngineSettings(body.engine)
        : await saveEngineSettings(body.engine, body.settings)
    if (body.settings !== undefined)
      await platformAudit(admin, 'voice.engine.settings', undefined, {
        engine: body.engine,
        fields: Object.keys(settings),
      })
    if (body.provision) {
      if (body.engine !== 'agora')
        return privateJSON({
          ok: true,
          message: 'Sarvam uses its own HTTP sessions; no Agora agent is needed.',
        })
      const result = await savedTestAgent(agoraSnapshot(settings), 'hi')
      await platformAudit(admin, 'voice.agora.provision', undefined, { agentId: result.agentId })
      return privateJSON({
        ok: true,
        message:
          'Independent Agora managed agent provisioned. Join RTC to verify microphone and speaker audio.',
      })
    }
    return privateJSON({
      ok: true,
      engine: body.engine,
      settings,
      message: `Independent ${body.engine} settings saved.`,
    })
  } catch (error) {
    return errorResponse(error)
  }
}
