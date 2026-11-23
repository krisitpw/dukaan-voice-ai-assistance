import { z } from 'zod'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { confirmDraft } from '@/lib/voice/repository'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { instrumentRoute } from '@/lib/performance'
export async function POST(request: Request) {
  return instrumentRoute('voice.confirm', handle)(request)
}
async function handle(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser(),
      body = z
        .object({
          sessionId: z.uuid(),
          revision: z.number().int().positive(),
          confirmation: z.string().max(80),
          edits: z.record(z.string(), z.unknown()).optional(),
        })
        .strict()
        .parse(await readJson(request))
    return privateJSON(
      await confirmDraft(user, body.sessionId, body.revision, body.confirmation, body.edits),
    )
  } catch (error) {
    return errorResponse(error)
  }
}
