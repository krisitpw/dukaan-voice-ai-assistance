import { z } from 'zod'
import { errorResponse, readJson, requireAppUser } from '@/lib/app-auth'
import { getStore } from '@/lib/mysql/store'
import {
  loadConversationSession,
  readConversation,
  saveConversation,
  shopOf,
  conversationView,
} from '@/lib/voice/repository'
import { ApiError } from '@/lib/api-error'
import { assertSameOrigin, privateJSON } from '@/lib/voice/http'
import { enforceRateLimit } from '@/lib/rate-limit'

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request)
    const user = await requireAppUser()
    enforceRateLimit(`voice-draft:${user.id}`, 30)
    const body = z
      .object({ sessionId: z.uuid(), revision: z.number().int().positive() })
      .strict()
      .parse(await readJson(request))
    const result = await (
      await getStore()
    ).withShopLock(shopOf(user), async (store) => {
      const session = await loadConversationSession(user, body.sessionId, store, true, true)
      const conversation = readConversation(session)
      if (conversation.draft && conversation.draft.revision !== body.revision)
        throw new ApiError(
          409,
          'DRAFT_CHANGED',
          'The draft changed. Review the latest details before cancelling.',
        )
      conversation.draft = undefined
      conversation.revision++
      conversation.turnVersion = (conversation.turnVersion || 0) + 1
      await saveConversation(store, session, conversation)
      return conversationView(conversation)
    })
    return privateJSON({ ok: true, ...result, message: 'ड्राफ्ट रद्द कर दिया। कोई रिकॉर्ड नहीं बदला।' })
  } catch (error) {
    return errorResponse(error)
  }
}
