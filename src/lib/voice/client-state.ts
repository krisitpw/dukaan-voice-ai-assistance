/** Polls started before a save must never restore its old draft. */
export type BillingWorkflowState =
  | 'IDLE'
  | 'LISTENING'
  | 'PROCESSING'
  | 'VALIDATING'
  | 'READY_TO_SAVE'
  | 'SAVING'
  | 'COMPLETED'
  | 'NEEDS_CLARIFICATION'
  | 'ERROR'
export function billingWorkflowState(value: {
  failed: boolean
  saving: boolean
  validating: boolean
  processing: boolean
  draft: { missing: readonly string[] } | null
  saved: boolean
  listening: boolean
}): BillingWorkflowState {
  if (value.failed) return 'ERROR'
  if (value.saving) return 'SAVING'
  if (value.validating) return 'VALIDATING'
  if (value.processing) return 'PROCESSING'
  if (value.draft) return value.draft.missing.length ? 'NEEDS_CLARIFICATION' : 'READY_TO_SAVE'
  if (value.saved) return 'COMPLETED'
  return value.listening ? 'LISTENING' : 'IDLE'
}

export function createConversationGate() {
  let version = -1
  return (update: { turnVersion?: number }) => {
    if (!Number.isSafeInteger(update.turnVersion) || update.turnVersion! < 0) return false
    if (update.turnVersion! < version) return false
    version = update.turnVersion!
    return true
  }
}
export function conversationStatus(state: {
  failed: boolean
  starting: boolean
  reconnecting: boolean
  connected: boolean
  microphone: boolean
  agent: boolean
  muted: boolean
  speaking: boolean
  processing: boolean
  toolExecuting?: boolean
  draft: { missing: string[] } | null
}) {
  if (state.failed) return 'Session failed · draft preserved'
  if (state.starting) return 'Session starting'
  if (state.reconnecting) return 'Reconnecting'
  if (!state.connected) return 'RTC connecting'
  if (!state.microphone) return 'Microphone permission required'
  if (!state.agent) return 'Microphone published · waiting for agent to join'
  if (state.muted) return 'Agent joined · microphone paused'
  if (state.speaking) return 'Speaking'
  if (state.toolExecuting) return 'Tool executing'
  if (state.processing) return 'Processing · waiting for ShopCommand result'
  if (state.draft)
    return state.draft.missing.length
      ? 'Draft ready · clarification needed'
      : 'Draft ready · awaiting confirmation'
  return 'Listening'
}
