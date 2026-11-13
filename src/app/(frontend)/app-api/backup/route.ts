import { getStore } from '@/lib/mysql/store'
import { ApiError, errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { assertSameOrigin } from '@/lib/platform'
import { enforceRateLimit } from '@/lib/rate-limit'
export async function GET() {
  try {
    const user = await requireAppUser(),
      backup = await (await getStore()).exportSnapshot(user)
    return Response.json(backup, {
      headers: {
        'Content-Disposition': `attachment; filename="dukaan-backup-${new Date().toISOString().slice(0, 10)}.json"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`restore:${user.id}`, 5, 60000)
    if (Number(request.headers.get('content-length') || 0) > 10 * 1024 * 1024)
      throw new ApiError(413, 'BACKUP_TOO_LARGE', 'Backup must be smaller than 10 MB.')
    const body = await readJson(request)
    if (
      !['preview', 'restore'].includes(String(body.action)) ||
      Object.keys(body).some((key) => !['action', 'backup'].includes(key))
    )
      throw new ApiError(422, 'INVALID_REQUEST', 'Preview or confirm a backup restore.')
    const result = await (
      await getStore()
    ).restoreSnapshot(user, body.backup, body.action === 'preview')
    return Response.json({ ok: true, ...result })
  } catch (error) {
    return errorResponse(error)
  }
}
