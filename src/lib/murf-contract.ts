import { z } from 'zod'

export const murfWebSocketEndpoints = [
  'wss://global.api.murf.ai/v1/speech/stream-input',
  'wss://in.api.murf.ai/v1/speech/stream-input',
  'wss://us-east.api.murf.ai/v1/speech/stream-input',
  'wss://us-west.api.murf.ai/v1/speech/stream-input',
  'wss://ca.api.murf.ai/v1/speech/stream-input',
  'wss://kr.api.murf.ai/v1/speech/stream-input',
  'wss://me.api.murf.ai/v1/speech/stream-input',
  'wss://jp.api.murf.ai/v1/speech/stream-input',
  'wss://au.api.murf.ai/v1/speech/stream-input',
  'wss://eu-central.api.murf.ai/v1/speech/stream-input',
  'wss://uk.api.murf.ai/v1/speech/stream-input',
  'wss://sa-east.api.murf.ai/v1/speech/stream-input',
] as const

export const defaultMurfSettings = {
  model: 'FALCON',
  voiceId: 'Namrita',
  locale: 'hi-IN',
  baseUrl: murfWebSocketEndpoints[0],
  rate: 0,
  pitch: 0,
  sampleRate: 24000,
  enabled: false,
} as const

export const murfSettingsSchema = z
  .object({
    model: z.literal('FALCON'),
    voiceId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[\w.-]+$/),
    locale: z.enum(['hi-IN', 'hi-LATN', 'en-IN']),
    baseUrl: z.enum(murfWebSocketEndpoints),
    rate: z.number().int().min(-50).max(50),
    pitch: z.number().int().min(-50).max(50),
    sampleRate: z.union([
      z.literal(8000),
      z.literal(16000),
      z.literal(24000),
      z.literal(44100),
      z.literal(48000),
    ]),
    enabled: z.boolean(),
  })
  .strict()

export type MurfSettings = z.infer<typeof murfSettingsSchema>
export type MurfSettingsInput = {
  model?: string | null
  voiceId?: string | null
  locale?: string | null
  baseUrl?: string | null
  rate?: number | null
  pitch?: number | null
  sampleRate?: number | null
  enabled?: boolean | null
}

export function normalizeMurfSettings(input?: MurfSettingsInput | null) {
  const settingsKeys = Object.keys(defaultMurfSettings) as (keyof MurfSettingsInput)[]
  const values = Object.fromEntries(
    settingsKeys
      .filter((key) => input?.[key] !== null && input?.[key] !== undefined)
      .map((key) => [key, input?.[key]]),
  )
  return murfSettingsSchema.parse({ ...defaultMurfSettings, ...values })
}

export const murfPreviewTexts = [
  'नमस्ते! मैं दुकान दोस्त एआई हूँ, आपका स्मार्ट दुकान सहायक। बताइए, आज किस ग्राहक का बिल बनाना है?',
  'रमेश के लिए बिल बना रहा हूँ। दो किलो चीनी पचास रुपये प्रति किलो के हिसाब से कुल सौ रुपये हुए। क्या मैं बिल सेव कर दूँ?',
  'हो गया! रमेश का बिल सफलतापूर्वक बन गया है। कुल राशि एक सौ रुपये है।',
] as const

export const MURF_AGORA_SECRET_SET = 'dukaan_dost_voice'
export const MURF_AGORA_SECRET_KEY = 'murf_api_key'

/** Murf catalogues expose both Falcon names and locale-prefixed IDs for a persona.
 * Preserve the saved ID; use a unique catalogue match only to validate its locales.
 */
export function matchingMurfVoice<T extends { voiceId: string; locales: string[] }>(
  voices: readonly T[],
  voiceId: string,
): T | undefined {
  const exact = voices.find((voice) => voice.voiceId === voiceId)
  if (exact) return exact
  const persona = (id: string) => id.replace(/^[a-z]{2}-(?:[A-Z]{2}|LATN)-/, '').toLowerCase()
  const matches = voices.filter((voice) => persona(voice.voiceId) === persona(voiceId))
  return matches.length === 1 ? matches[0] : undefined
}
