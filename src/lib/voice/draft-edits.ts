import { ApiError } from '../api-error'
import type { Draft } from './repository'
import { draftSchemas, fieldsForDraft, parseDraftFields } from './action-fields'
import { z } from 'zod'
import { billCustomerDetails } from '../bill-customer-fields'

/** Drafts may be incomplete, but may never contain unknown or invalid submitted fields. */
export function applyDraftPatch(draft: Draft, input: unknown) {
  const edits = z.record(z.string(), z.unknown()).parse(input)
  const shape = fieldsForDraft(draft).shape as Record<string, z.ZodType>
  const changes: Record<string, unknown> = {}
  const parse = (schema: z.ZodType, value: unknown) =>
    value === '' || value === null ? value : schema.parse(value)
  for (const [key, value] of Object.entries(edits)) {
    if (!Object.hasOwn(shape, key))
      throw new ApiError(
        422,
        'DRAFT_FIELD_FORBIDDEN',
        'This field cannot be changed in the current draft.',
      )
    if (key === 'customerDetails' && draft.resource === 'bills' && value != null) {
      const details = z.record(z.string(), z.unknown()).parse(value)
      changes[key] = Object.fromEntries(
        Object.entries(details).map(([field, entry]) => {
          if (!Object.hasOwn(billCustomerDetails.shape, field))
            throw new ApiError(422, 'DRAFT_FIELD_FORBIDDEN', 'Unknown customer field.')
          return [
            field,
            parse(
              billCustomerDetails.shape[field as keyof typeof billCustomerDetails.shape],
              entry,
            ),
          ]
        }),
      )
    } else if (key === 'items' && draft.resource === 'bills') {
      const rows = z.array(z.record(z.string(), z.unknown())).max(300).parse(value)
      const itemShape = draftSchemas.bills.shape.items.element.shape
      changes.items = rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([field, entry]) => {
            if (!Object.hasOwn(itemShape, field))
              throw new ApiError(422, 'DRAFT_FIELD_FORBIDDEN', 'Unknown bill item field.')
            return [field, parse(itemShape[field as keyof typeof itemShape], entry)]
          }),
        ),
      )
    } else changes[key] = parse(shape[key], value)
  }
  return { ...draft.data, ...changes }
}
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
