import { ApiError } from '../api-error'
import type { Draft } from './repository'
import { draftSchemas, fieldsForDraft, parseDraftFields } from './action-fields'
export function applyDraftEdits(draft: Draft, edits: unknown) {
  const changes = parseDraftFields(draft, edits)
  const merged = { ...draft.data, ...changes }
  const schema = ['update', 'cancel_bill'].includes(draft.operation || '')
    ? fieldsForDraft(draft).strict()
    : draftSchemas[draft.resource].strict()
  const data = schema.parse(merged)
  if (
    draft.resource === 'bills' &&
    draft.operation !== 'update' &&
    ['cancelled', 'partial'].includes(String((data as Record<string, unknown>).paymentStatus))
  )
    throw new ApiError(422, 'INVALID_DRAFT_STATUS', 'New voice bills must be due or fully paid.')
  return data as Record<string, unknown>
}
