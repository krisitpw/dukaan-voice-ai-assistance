import type { Draft } from './repository'
import type { ShopCommand } from './commands'
import { parseVoicePrice, parseVoiceQuantity } from './quantity'

export function ordinaryBillComplete(draft?: Draft): boolean {
  if (
    !draft ||
    draft.resource !== 'bills' ||
    (draft.operation && draft.operation !== 'create') ||
    draft.recordId ||
    draft.missing.length
  )
    return false
  const data = draft.data,
    items = data.items as Record<string, unknown>[] | undefined
  return (
    typeof data.customer === 'string' &&
    Boolean(data.customer) &&
    !data.customerDetails &&
    data.paymentStatus === 'due' &&
    Number(data.discount || 0) === 0 &&
    Boolean(items?.length) &&
    items!.every(
      (item) =>
        typeof item.product === 'string' &&
        Boolean(item.product) &&
        typeof item.quantity === 'number' &&
        Number.isFinite(item.quantity) &&
        item.quantity > 0 &&
        typeof item.unitPrice === 'number' &&
        Number.isFinite(item.unitPrice) &&
        item.unitPrice >= 0,
    )
  )
}
/** Never auto-commit edits, custom items, multi-turn/typed drafts or guessed values. */
export function ordinaryBillCommand(
  command: ShopCommand,
  previous: Draft | undefined,
  draft: Draft | undefined,
) {
  if (
    command.action !== 'draft_bill' ||
    !command.customerName ||
    !command.items.length ||
    !ordinaryBillComplete(draft)
  )
    return false
  if (
    previous &&
    ((previous.data.items as unknown[] | undefined)?.length ||
      previous.data.customerDetails ||
      previous.operation ||
      previous.recordId)
  )
    return false
  if (command.items.length !== (draft!.data.items as unknown[]).length) return false
  return command.items.every(
    (item) =>
      parseVoiceQuantity(item.quantity, item.unit) !== null &&
      parseVoicePrice(item.unitPrice) !== null,
  )
}
