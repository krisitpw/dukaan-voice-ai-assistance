export type Transcript = { uid: string; turn_id: number; text: string; status: number }
export function normalizeTranscripts(
  items: readonly {
    uid: unknown
    turn_id: number
    text: string
    status: number
    metadata?: { object?: string; final?: boolean; turn_status?: number } | null
  }[],
  localUid: unknown,
  agentUid: unknown,
): Transcript[] {
  const allowed = new Set([String(localUid), String(agentUid)])
  return items
    .map((item) => {
      // AgoraVoiceAI's render controller labels local speech with its own "0"
      // marker, even when RTC joined with a generated string account UID.
      const userSpeech = item.metadata?.object === 'user.transcription'
      const uid = userSpeech && String(item.uid) === '0' ? String(localUid) : String(item.uid)
      // TEXT mode marks every toolkit item END; the original metadata retains
      // whether recognition/reply text is actually final. Only final user turns
      // may enter the shop command/confirmation handlers.
      const status =
        userSpeech && typeof item.metadata?.final === 'boolean'
          ? item.metadata.final
            ? 1
            : 0
          : item.metadata?.object === 'assistant.transcription' &&
              typeof item.metadata.turn_status === 'number'
            ? item.metadata.turn_status
            : item.status
      return { ...item, uid, status }
    })
    .filter((item) => allowed.has(item.uid) && typeof item.text === 'string')
    .slice(-24)
    .map((item) => ({
      uid: String(item.uid),
      turn_id: item.turn_id,
      text: item.text.slice(0, 4000),
      status: item.status,
    }))
}
export function conversationPanels(
  items: Transcript[],
  localUid?: string,
  messages: { role: 'user' | 'assistant'; text: string }[] = [],
) {
  const users = items.filter((item) => String(item.uid) === String(localUid))
  const localMessages = messages.filter((message) => message.role === 'user')
  return {
    users: users.length
      ? users
      : localMessages.map((message, index) => ({
          uid: localUid || 'shopkeeper',
          turn_id: index,
          text: message.text,
          status: 1,
        })),
    response:
      [...messages].reverse().find((message) => message.role === 'assistant')?.text ||
      [...items].reverse().find((item) => String(item.uid) !== String(localUid) && item.text.trim())
        ?.text,
  }
}
