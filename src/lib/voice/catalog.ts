import { z } from 'zod'
import { modelIssue } from '../provider-catalog'
export const hindiSample = 'नमस्ते! आपकी दुकान में आपका स्वागत है। बताइए, आज मैं आपकी क्या मदद कर सकता हूँ?'
export const nativeVoices = [
  'anushka',
  'manisha',
  'vidya',
  'arya',
  'abhilash',
  'karun',
  'hitesh',
] as const
export const v3Voices = [
  'shubh',
  'ashutosh',
  'priya',
  'suhani',
  'ritu',
  'neha',
  'rahul',
  'simran',
] as const
export const v4Voices = [
  'ashutosh_hi_conversational',
  'ritu_hi_customer_utility',
  'roopa_hi_companion',
  'shubh_enhi_companion',
  'ishita_enhi_customer',
  'simran_enhi_customer',
  'shalini_enhi_customer',
] as const
export const voiceSettingsSchema = z
  .object({
    transport: z.enum(['agora', 'browser']).default('agora'),
    asrProvider: z.enum(['sarvam', 'deepgram', 'openai', 'ares']).default('sarvam'),
    asrModel: z.string().max(100).default('saaras:v4'),
    language: z.enum(['hi-IN', 'en-IN', 'unknown']).default('hi-IN'),
    llmProvider: z.enum(['default', 'openai', 'gemini', 'anthropic', 'sarvam']).default('default'),
    llmModel: z.string().max(100).default(''),
    ttsProvider: z.enum(['sarvam', 'openai', 'google', 'murf']).default('sarvam'),
    ttsModel: z.string().max(100).default('bulbul:v3'),
    nativeVoice: z.enum(nativeVoices).default('anushka'),
    standaloneModel: z.enum(['bulbul:v3', 'bulbul:v4-flash']).default('bulbul:v3'),
    standaloneVoice: z.string().max(100).default('shubh'),
    interruption: z.boolean().default(true),
    silenceMs: z.number().int().min(120).max(2000).default(640),
    maxSessionSeconds: z.number().int().min(60).max(1800).default(600),
    idleSeconds: z.number().int().min(10).max(120).default(30),
    sampleRate: z.enum(['16000', '24000']).default('24000'),
    pace: z.number().min(0.5).max(2).default(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const [provider, capability, model] of [
      [value.asrProvider, 'stt', value.asrModel],
      [value.ttsProvider, 'tts', value.ttsModel],
      ...(value.llmProvider === 'default' ? [] : [[value.llmProvider, 'llm', value.llmModel]]),
    ]) {
      const issue = modelIssue(provider, capability, model)
      if (issue) ctx.addIssue({ code: 'custom', message: issue })
    }
    if (value.language === 'unknown' && value.asrProvider !== 'sarvam')
      ctx.addIssue({
        code: 'custom',
        path: ['language'],
        message: 'Automatic language detection is exposed as a separate Sarvam test configuration.',
      })
    const valid =
      value.standaloneModel === 'bulbul:v3'
        ? ([...v3Voices] as string[])
        : ([...v4Voices] as string[])
    if (!valid.includes(value.standaloneVoice))
      ctx.addIssue({
        code: 'custom',
        path: ['standaloneVoice'],
        message: 'Choose a compatible standalone voice for this model.',
      })
    if (value.asrProvider === 'sarvam' && !['saaras:v4', 'saaras:v3'].includes(value.asrModel))
      ctx.addIssue({
        code: 'custom',
        path: ['asrModel'],
        message: 'Choose saaras:v4 or saaras:v3 for Sarvam ASR.',
      })
    if (value.ttsProvider === 'sarvam' && value.ttsModel !== 'bulbul:v3')
      ctx.addIssue({
        code: 'custom',
        path: ['ttsModel'],
        message: 'Agora native Sarvam TTS documents bulbul:v3 only. Test v4 separately.',
      })
  })
export type VoiceSettings = z.infer<typeof voiceSettingsSchema>
export const defaultVoiceSettings = voiceSettingsSchema.parse({})
export const startSessionSchema = z
  .object({
    autoSaveOrdinaryBills: z.boolean().optional(),
    requestId: z.uuid(),
    restoreDraftFrom: z.uuid().optional(),
    transport: z.enum(['agora', 'browser']).optional(),
    engine: z.enum(['sarvam', 'agora']).optional(),
    testSentence: z.string().max(300).optional(),
    mode: z.enum(['test', 'shop']).default('test'),
    language: z.enum(['hi', 'hinglish', 'en']).default('hi'),
    nativeVoice: z.enum(nativeVoices).optional(),
    asrProvider: z.enum(['sarvam', 'ares']).optional(),
    asrModel: z.string().max(100).optional(),
    standaloneModel: z.enum(['bulbul:v3', 'bulbul:v4-flash']).optional(),
    standaloneVoice: z.string().max(100).optional(),
    asrLanguage: z.enum(['hi-IN', 'en-IN', 'unknown']).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.engine || value.transport), {
    message: 'Select Sarvam AI or Agora.',
  })
export const sessionIdSchema = z.object({ sessionId: z.uuid() }).strict()
export function isExplicitConfirmation(text: string) {
  const normalized = text
    .normalize('NFKC')
    .trim()
    .replace(/[.!।]+$/g, '')
  if (/^(?:save|सेव|सहेजें)$/iu.test(normalized)) return true
  // Common Hinglish spelling, still anchored to an explicit save request.
  // Negation and unrelated instructions must never become a confirmation.
  if (
    /^(?:(?:yes|haan|han|bilkul)[, ]+)?(?:bill|draft|changes)(?: ko)? (?:save|confirm) (?:kro|karo|kar do)$/iu.test(
      normalized,
    )
  )
    return true
  const saveAction =
    /^(?:(?:हाँ|हां|haan|yes)[, ]+)?(?:(?:बिल|खर्च|ग्राहक|सामान|भुगतान|ड्राफ्ट|बदलाव)\s+)?(?:सेव|सहेज|अपडेट)\s+(?:करो|कर दो|कर दीजिए)$|^(?:save|confirm)(?: the)? (?:bill|expense|customer|product|payment|draft|changes)$|^(?:bill|expense|customer|product|payment|draft|changes) (?:save|confirm|update)(?: kar(?:o| do))?$/iu
  if (saveAction.test(normalized)) return true
  return /^(?:हाँ|हां|जी हाँ|जी हां|हाँ सेव कर दो|हां सेव कर दो|हाँ[, ]+(?:बिल )?(?:सेव|बना) कर दो|हां[, ]+(?:बिल )?(?:सेव|बना) कर दो|हाँ[, ]+बिल (?:बना|सेव) दो|हां[, ]+बिल (?:बना|सेव) दो|हां बिल सेव कर दो|बिल सेव कर दो|अब सेव कर दो|haan|han|ji haan|yes|yes[, ]+save(?: the)? bill|yes save it|confirm|confirm bill|save it|save bill|हाँ कर दो)[.!।]?$/iu.test(
    text.normalize('NFKC').trim().replace(/[?]+$/g, ''),
  )
}
