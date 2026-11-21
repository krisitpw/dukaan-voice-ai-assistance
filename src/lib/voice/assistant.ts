import { ApiError } from '../api-error'
import 'server-only'
import { engineSchema, type VoiceEngine } from './engines'
import { commandSchema, runCommand } from './commands'
import { confirmDraft, type VoiceUser, type Conversation } from './repository'
import type { MySQLStore } from '../mysql/store'
// The only provider-independent boundary into shop records. Engines return
// commands; validation, access control, drafts and confirmation stay shared.
export async function executeVoiceCommand(
  engine: VoiceEngine,
  user: VoiceUser,
  command: unknown,
  context: Conversation,
  store: MySQLStore,
) {
  engineSchema.parse(engine)
  return executeBusinessCommand(user, command, context, store)
}
export const confirmVoiceAction = confirmDraft

/** Shared action boundary for voice, typed commands and external dictation. */
export async function executeBusinessCommand(
  user: VoiceUser,
  command: unknown,
  context: Conversation,
  store: MySQLStore,
) {
  const parsed = commandSchema.parse(command)
  if (context.mode === 'test' && parsed.action === 'send_bill_whatsapp')
    throw new ApiError(403, 'TEST_MODE', 'Voice tests cannot start invoice delivery.')
  return runCommand(user, parsed, context, store)
}
