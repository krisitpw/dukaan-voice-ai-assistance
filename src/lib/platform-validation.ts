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
  provider: z.enum(['sarvam', 'deepgram', 'openai', 'gemini', 'anthropic', 'google', 'murf', 'agora', 'whatsapp', 'firebase']),
  capability: z.enum(['stt', 'llm', 'tts', 'transport', 'whatsapp', 'auth']),
  model: z.string().max(120), enabled: z.boolean(), isDefault: z.boolean(),
  voiceId: z.string().trim().min(1).max(80).nullish(),
  locale: z.enum(['hi-IN', 'hi-LATN', 'en-IN']).nullish(),
  baseUrl: z.string().max(180).nullish(),
  rate: z.number().int().min(-50).max(50).nullish(),
  pitch: z.number().int().min(-50).max(50).nullish(),
  sampleRate: z.number().int().refine((value) => [8000, 16000, 24000, 44100, 48000].includes(value)).nullish(),
}).strict().superRefine((value, ctx) => {
  const supported: Record<string, string[]> = { stt: ['sarvam', 'deepgram', 'openai'], llm: ['sarvam', 'openai', 'gemini', 'anthropic'], tts: ['sarvam', 'openai', 'google', 'murf'], transport: ['agora'], whatsapp: ['whatsapp'], auth: ['firebase'] }
  if (!supported[value.capability].includes(value.provider)) ctx.addIssue({ code: 'custom', message: 'This provider does not support the selected capability.' })
  if (value.isDefault && !value.enabled) ctx.addIssue({ code: 'custom', message: 'A default provider must be enabled.' })
  const murfFields = [value.voiceId, value.locale, value.baseUrl, value.rate, value.pitch, value.sampleRate]
  if (value.provider === 'murf' && value.capability === 'tts') {
    if (value.model.toUpperCase() !== 'FALCON') ctx.addIssue({ code: 'custom', path: ['model'], message: 'Agora Murf TTS requires the FALCON model.' })
    if (value.baseUrl && !/^wss:\/\/(global|in|us-east|us-west|ca|kr|me|jp|au|eu-central|uk|sa-east)\.api\.murf\.ai\/v1\/speech\/stream-input$/.test(value.baseUrl))
      ctx.addIssue({ code: 'custom', path: ['baseUrl'], message: 'Choose a documented Murf WebSocket streaming endpoint.' })
  } else if (murfFields.some((field) => field !== undefined && field !== null)) {
    ctx.addIssue({ code: 'custom', message: 'Murf voice settings can only be saved on a Murf TTS integration.' })
  }
})
