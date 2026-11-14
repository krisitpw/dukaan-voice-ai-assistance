import { z } from 'zod'
import { v3Voices, v4Voices, defaultVoiceSettings, type VoiceSettings } from './catalog'
export const engineSchema = z.enum(['sarvam', 'agora'])
export type VoiceEngine = z.infer<typeof engineSchema>
const common = {
  silenceMs: z.number().int().min(120).max(2000).default(640),
  maxSessionSeconds: z.number().int().min(60).max(1800).default(600),
  idleSeconds: z.number().int().min(10).max(120).default(30),
  interruption: z.boolean().default(true),
}
export const sarvamEngineSchema = z
  .object({
    engine: z.literal('sarvam').default('sarvam'),
    asrModel: z.enum(['saaras:v4', 'saaras:v3']).default('saaras:v4'),
    llmModel: z
      .enum(['sarvam-105b-conversations', 'sarvam-105b'])
      .default('sarvam-105b-conversations'),
    ttsModel: z.enum(['bulbul:v3', 'bulbul:v4-flash']).default('bulbul:v3'),
    voice: z.string().default('shubh'),
    language: z.enum(['hi-IN', 'en-IN', 'unknown']).default('hi-IN'),
    sampleRate: z.enum(['16000', '24000']).default('24000'),
    pace: z.number().min(0.5).max(2).default(1),
    streaming: z.boolean().default(true),
    ...common,
  })
  .strict()
  .superRefine((value, ctx) => {
    const voices: readonly string[] = value.ttsModel === 'bulbul:v3' ? v3Voices : v4Voices
    if (!voices.includes(value.voice))
      ctx.addIssue({
        code: 'custom',
        path: ['voice'],
        message: 'Choose a voice compatible with the selected Sarvam model.',
      })
    if (value.language === 'en-IN' && value.voice.includes('_hi_'))
      ctx.addIssue({
        code: 'custom',
        path: ['voice'],
        message: 'Use an English-Hindi persona for English.',
      })
  })
export const agoraVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'] as const
export const agoraEngineSchema = z
  .object({
    engine: z.literal('agora').default('agora'),
    credentialMode: z.literal('managed').default('managed'),
    asrProvider: z.literal('deepgram').default('deepgram'),
    asrModel: z.enum(['nova-3', 'nova-2']).default('nova-3'),
    llmProvider: z.literal('openai').default('openai'),
    llmModel: z
      .enum(['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-5-mini', 'gpt-5-nano'])
      .default('gpt-4.1-mini'),
    ttsProvider: z.literal('openai').default('openai'),
    ttsModel: z.literal('tts-1').default('tts-1'),
    voice: z.enum(agoraVoices).default('alloy'),
    language: z.enum(['hi', 'en', 'multi']).default('hi'),
    ...common,
  })
  .strict()
export type SarvamEngineSettings = z.infer<typeof sarvamEngineSchema>
export type AgoraEngineSettings = z.infer<typeof agoraEngineSchema>
export const defaultSarvamEngine = sarvamEngineSchema.parse({})
export const defaultAgoraEngine = agoraEngineSchema.parse({})
export const comparisonSentences = [
  'नमस्ते! आपकी दुकान में आपका स्वागत है। बताइए, आज मैं आपकी क्या मदद कर सकता हूँ?',
  'आपका कुल बिल एक हजार दो सौ पचास रुपये है। क्या मैं इसे सेव कर दूँ?',
  'आज आपकी दुकान की कुल बिक्री पंद्रह हजार रुपये हुई है।',
] as const
// Internal snapshots keep the shared business/session code compatible. Engine
// constructors below overwrite every provider field; caller values cannot mix them.
export function sarvamSnapshot(value: SarvamEngineSettings): VoiceSettings {
  return {
    ...defaultVoiceSettings,
    ...value,
    transport: 'browser',
    asrProvider: 'sarvam',
    llmProvider: 'sarvam',
    ttsProvider: 'sarvam',
    ttsModel: 'bulbul:v3',
    standaloneModel: value.ttsModel,
    standaloneVoice: value.voice,
  }
}
export function agoraSnapshot(value: AgoraEngineSettings): VoiceSettings {
  return {
    ...defaultVoiceSettings,
    ...value,
    transport: 'agora',
    asrProvider: 'deepgram',
    llmProvider: 'openai',
    ttsProvider: 'openai',
    language: value.language === 'en' ? 'en-IN' : 'hi-IN',
    agoraVoice: value.voice,
  }
}
