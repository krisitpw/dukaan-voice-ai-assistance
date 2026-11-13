import { z } from 'zod'

const number = z.number().finite().nonnegative()
export const planInput = z.object({
  name: z.string().trim().min(1).max(100), code: z.string().regex(/^[a-z0-9-]+$/).max(60),
  price: number, currency: z.literal('INR'), billingCycle: z.enum(['trial', 'monthly', 'yearly']),
  durationDays: z.number().int().min(1).max(3660), voiceMinutes: number, aiRequests: number.int(),
  maxUsers: number.int().min(1), maxShops: number.int().min(1), maxProducts: number.int(), maxBills: number.int(),
  whatsappEnabled: z.boolean(), reportsEnabled: z.boolean(), active: z.boolean(),
}).strict()
export const integrationInput = z.object({
  provider: z.enum(['sarvam', 'deepgram', 'openai', 'gemini', 'anthropic', 'google', 'agora', 'whatsapp', 'firebase']),
  capability: z.enum(['stt', 'llm', 'tts', 'transport', 'whatsapp', 'auth']),
  model: z.string().max(120), enabled: z.boolean(), isDefault: z.boolean(),
}).strict().superRefine((value, ctx) => {
  const supported: Record<string, string[]> = { stt: ['sarvam', 'deepgram', 'openai'], llm: ['sarvam', 'openai', 'gemini', 'anthropic'], tts: ['sarvam', 'openai', 'google'], transport: ['agora'], whatsapp: ['whatsapp'], auth: ['firebase'] }
  if (!supported[value.capability].includes(value.provider)) ctx.addIssue({ code: 'custom', message: 'This provider does not support the selected capability.' })
  if (value.isDefault && !value.enabled) ctx.addIssue({ code: 'custom', message: 'A default provider must be enabled.' })
})
