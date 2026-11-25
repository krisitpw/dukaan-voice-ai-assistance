import { z } from 'zod'
import { schemas } from '../mysql/schema'
import type { Draft } from './repository'
import { billDraftSchema } from '../bill-customer-fields'

export const voiceResources = [
  'bills',
  'products',
  'customers',
  'expenses',
  'payments',
  'inventory-movements',
] as const
export const recordChangesSchema = z
  .object({
    name: z.string().trim().min(1).max(180).optional(),
    phone: z.string().trim().min(1).max(20).optional(),
    address: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(1000).optional(),
    openingBalance: z.number().finite().optional(),
    sku: z.string().trim().min(1).max(80).optional(),
    category: z.string().trim().max(80).optional(),
    unit: schemas.products.shape.unit.removeDefault().optional(),
    salePrice: z.number().finite().nonnegative().optional(),
    purchasePrice: z.number().finite().nonnegative().optional(),
    stock: z.number().finite().nonnegative().optional(),
    lowStockAt: z.number().finite().nonnegative().optional(),
    barcode: z.string().trim().max(64).optional(),
    description: z.string().trim().min(1).max(180).optional(),
    amount: z.number().finite().positive().optional(),
    quantity: z
      .number()
      .finite()
      .refine((value) => value !== 0, 'Quantity must be nonzero.')
      .optional(),
    reason: z.string().trim().min(1).max(240).optional(),
    method: z.enum(['cash', 'upi', 'card', 'bank']).optional(),
    expenseDate: z.iso.datetime({ offset: true }).optional(),
    paymentMethod: z.enum(['cash', 'upi', 'card', 'bank', 'credit']).optional(),
    paymentStatus: z.enum(['paid', 'due']).optional(),
    customerName: z.string().trim().max(140).optional(),
    discount: z.number().finite().nonnegative().optional(),
  })
  .strict()

export const draftSchemas = {
  bills: billDraftSchema,
  products: schemas.products,
  customers: schemas.customers,
  expenses: schemas.expenses,
  payments: schemas.payments,
  'inventory-movements': schemas['inventory-movements'].omit({ bill: true }),
}

export function fieldsForDraft(draft: Pick<Draft, 'resource' | 'operation'>) {
  if (draft.resource === 'bills' && draft.operation === 'cancel_bill')
    return schemas.bills.pick({ notes: true }).partial()
  if (draft.resource === 'bills' && draft.operation === 'update')
    return schemas.bills.pick({ customerName: true, notes: true }).partial()
  if (draft.resource === 'products' && draft.operation === 'update')
    return schemas.products.omit({ stock: true }).partial()
  return draftSchemas[draft.resource].partial()
}
/** Zod defaults on partial schemas must not overwrite fields the user did not submit. */
export function parseDraftFields(draft: Pick<Draft, 'resource' | 'operation'>, input: unknown) {
  const parsed = fieldsForDraft(draft).strict().parse(input) as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(input as Record<string, unknown>).map((key) => [key, parsed[key]]),
  )
}
export function draftMissing(draft: Pick<Draft, 'resource' | 'operation' | 'data'>) {
  const schema = ['update', 'cancel_bill'].includes(draft.operation || '')
    ? fieldsForDraft(draft)
    : draftSchemas[draft.resource]
  const result = schema.safeParse(draft.data)
  return result.success
    ? []
    : [...new Set(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`))]
}
