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
  return runCommand(user, commandSchema.parse(command), context, store)
}
export const confirmVoiceAction = confirmDraft
