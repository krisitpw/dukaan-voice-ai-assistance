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
  requiresConfirmation: z
    .boolean()
    .nullish()
    .transform((value) => value ?? true),
  reportPeriod: z
    .enum(['Day', 'Week', 'Month'])
    .nullish()
    .transform((value) => value ?? 'Day'),
  previousDay: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  customer: z
    .object({ name: z.string().max(140).nullable().default(null) })
    .nullable()
    .transform((customer) => customer ?? { name: null })
    .default({ name: null }),
  items: z
    .array(
      z.object({
        name: z.string().max(180),
        quantity: z.number().finite().nonnegative().nullable().default(null),
        unit: z
          .string()
          .max(20)
          .nullish()
          .transform((value) => value ?? 'piece'),
        unitPrice: z.number().finite().nonnegative().nullable().default(null),
      }),
    )
    .max(100)
    .nullish()
    .transform((value) => value ?? []),
  amount: z.number().finite().nonnegative().nullable().default(null),
  notes: z.string().max(1000).nullable().default(null),
  missingFields: z
    .array(z.string().max(200))
    .max(20)
    .nullish()
    .transform((value) => value ?? []),
})
export type VoiceIntent = z.infer<typeof voiceIntentSchema>
export function parseVoiceIntent(value: unknown) {
  const intent = voiceIntentSchema.parse(value)
  if (['create_bill', 'record_payment', 'adjust_stock', 'add_expense'].includes(intent.intent))
    intent.requiresConfirmation = true
  return intent
}

export function parseVoiceIntentResponse(content: unknown) {
  if (typeof content !== 'string') throw new Error('Expected a JSON text response.')
  const text = content.trim()
  // Unwrap only a complete fenced document, never extract JSON from arbitrary prose.
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(text)
  return parseVoiceIntent(JSON.parse(fenced ? fenced[1] : text))
}
