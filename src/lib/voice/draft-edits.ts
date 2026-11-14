import { z } from 'zod'
import { ApiError } from '../api-error'
import { schemas } from '../mysql/schema'
import type { Draft } from './repository'
const editable = {
  bills: schemas.bills
    .omit({ invoiceNumber: true })
    .pick({
      items: true,
      customerName: true,
      customer: true,
      discount: true,
      paymentMethod: true,
      paymentStatus: true,
      notes: true,
    })
    .partial(),
  expenses: schemas.expenses.partial(),
  payments: schemas.payments.partial(),
  'inventory-movements': schemas['inventory-movements'].omit({ bill: true }).partial(),
}
export function applyDraftEdits(draft: Draft, edits: unknown) {
  const changes = editable[draft.resource].parse(edits)
  const merged = { ...draft.data, ...changes }
  const schema =
    draft.resource === 'bills'
      ? schemas.bills.omit({ invoiceNumber: true })
      : schemas[draft.resource]
  const data = schema.parse(merged)
  if (
    draft.resource === 'bills' &&
    ['cancelled', 'partial'].includes(String((data as Record<string, unknown>).paymentStatus))
  )
    throw new ApiError(422, 'INVALID_DRAFT_STATUS', 'New voice bills must be due or fully paid.')
  return data as Record<string, unknown>
}
