import { z } from 'zod'
export const voiceIntentSchema = z.object({
  intent: z.enum([
    'create_bill',
    'record_payment',
    'adjust_stock',
    'add_expense',
    'query_report',
    'query_stock',
    'unknown',
  ]),
  requiresConfirmation: z.boolean().default(true),
  reportPeriod: z.enum(['Day', 'Week', 'Month']).default('Day'),
  previousDay: z.boolean().default(false),
  customer: z
    .object({ name: z.string().max(140).nullable().default(null) })
    .default({ name: null }),
  items: z
    .array(
      z.object({
        name: z.string().max(180),
        quantity: z.number().finite().nonnegative().nullable().default(null),
        unit: z.string().max(20).default('piece'),
        unitPrice: z.number().finite().nonnegative().nullable().default(null),
      }),
    )
    .max(100)
    .default([]),
  amount: z.number().finite().nonnegative().nullable().default(null),
  notes: z.string().max(1000).nullable().default(null),
  missingFields: z.array(z.string().max(200)).max(20).default([]),
})
export type VoiceIntent = z.infer<typeof voiceIntentSchema>
export function parseVoiceIntent(value: unknown) {
  const intent = voiceIntentSchema.parse(value)
  if (['create_bill', 'record_payment', 'adjust_stock', 'add_expense'].includes(intent.intent))
    intent.requiresConfirmation = true
  return intent
}
