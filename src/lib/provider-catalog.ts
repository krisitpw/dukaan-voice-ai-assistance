import type { PlatformIntegration } from '@/payload-types'
export type ProviderIntegration = Omit<PlatformIntegration, 'lastStatus' | 'provider'> & {
  provider: PlatformIntegration['provider'] | 'murf'
  lastStatus?: 'connected' | 'error' | 'untested' | 'credentials_verified' | null
  voiceId?: string | null
  locale?: string | null
  baseUrl?: string | null
  rate?: number | null
  pitch?: number | null
  sampleRate?: number | null
}
export const providerNames = [
  'sarvam',
  'deepgram',
  'openai',
  'gemini',
  'anthropic',
  'google',
  'murf',
  'agora',
] as const
export type AIProvider = (typeof providerNames)[number]
export type Capability = 'stt' | 'llm' | 'tts' | 'transport'
export type CredentialField = { name: string; label: string }
export const providerCatalog: Record<
  AIProvider,
  {
    label: string
    capabilities: Capability[]
    fields: CredentialField[]
    defaults: Partial<Record<Capability, string>>
  }
> = {
  sarvam: {
    label: 'Sarvam AI',
    capabilities: ['stt', 'llm', 'tts'],
    fields: [{ name: 'SARVAM_API_KEY', label: 'API key' }],
    defaults: { stt: 'saaras:v4', llm: 'sarvam-105b-conversations', tts: 'bulbul:v3' },
  },
  deepgram: {
    label: 'Deepgram',
    capabilities: ['stt'],
    fields: [{ name: 'DEEPGRAM_API_KEY', label: 'API key' }],
    defaults: { stt: 'nova-3' },
  },
  openai: {
    label: 'OpenAI',
    capabilities: ['llm', 'stt', 'tts'],
    fields: [{ name: 'APP_OPENAI_API_KEY', label: 'API key' }],
    defaults: { llm: 'gpt-4o-mini', stt: 'whisper-1', tts: 'gpt-4o-mini-tts' },
  },
  gemini: {
    label: 'Google Gemini',
    capabilities: ['llm'],
    fields: [{ name: 'APP_GEMINI_API_KEY', label: 'API key' }],
    defaults: { llm: 'gemini-2.0-flash' },
  },
  anthropic: {
    label: 'Anthropic',
    capabilities: ['llm'],
    fields: [{ name: 'APP_ANTHROPIC_API_KEY', label: 'API key' }],
    defaults: { llm: 'claude-3-5-haiku-latest' },
  },
  google: {
    label: 'Google Text-to-Speech',
    capabilities: ['tts'],
    fields: [{ name: 'GOOGLE_TTS_API_KEY', label: 'API key' }],
    defaults: {},
  },
  murf: {
    label: 'Murf AI',
    capabilities: ['tts'],
    fields: [{ name: 'MURF_API_KEY', label: 'API key' }],
    defaults: { tts: 'FALCON' },
  },
  agora: {
    label: 'Agora',
    capabilities: ['transport'],
    fields: [
      { name: 'AGORA_APP_ID', label: 'App ID' },
      { name: 'AGORA_APP_CERTIFICATE', label: 'App certificate' },
      { name: 'AGORA_CUSTOMER_ID', label: 'REST customer ID (optional pair)' },
      { name: 'AGORA_CUSTOMER_SECRET', label: 'REST customer secret (optional pair)' },
    ],
    defaults: {},
  },
}
export const capabilityLabels: Record<Capability, string> = {
  stt: 'Speech to text',
  llm: 'AI understanding',
  tts: 'Text to speech',
  transport: 'Voice transport',
}
export function isAIProvider(value: string): value is AIProvider {
  return Object.hasOwn(providerCatalog, value)
}
export function modelIssue(provider: string, capability: string, model: string): string | null {
  if (!isAIProvider(provider))
    return model ? 'This integration does not use a model setting.' : null
  if (!providerCatalog[provider].capabilities.includes(capability as Capability))
    return 'This provider does not support that capability.'
  if (!model) return null
  if (
    provider === 'sarvam' &&
    capability === 'llm' &&
    !['sarvam-105b', 'sarvam-105b-conversations'].includes(model)
  )
    return 'Sarvam-M is deprecated. Choose sarvam-105b or sarvam-105b-conversations for the V1 chat endpoint.'
  const patterns: Partial<Record<AIProvider, Partial<Record<Capability, RegExp>>>> = {
    deepgram: { stt: /^(nova-[a-z0-9-]+|base|enhanced)$/i },
    sarvam: {
      stt: /^(saarika|saaras):[a-z0-9.-]+$/i,
      llm: /^sarvam[-a-z0-9.:]+$/i,
      tts: /^bulbul:[a-z0-9.-]+$/i,
    },
    openai: {
      llm: /^(gpt-|o[1-9])[a-z0-9.-]+$/i,
      stt: /^(whisper-[a-z0-9.-]+|gpt-[a-z0-9.-]+transcribe)$/i,
      tts: /^(tts-[a-z0-9.-]+|gpt-[a-z0-9.-]+tts)$/i,
    },
    murf: { tts: /^falcon$/i },
    gemini: { llm: /^gemini-[a-z0-9.-]+$/i },
    anthropic: { llm: /^claude-[a-z0-9.-]+$/i },
  }
  const pattern = patterns[provider]?.[capability as Capability]
  if (pattern && !pattern.test(model))
    return `Choose a ${providerCatalog[provider].label} model for ${capabilityLabels[capability as Capability]}.`
  if (!pattern && model) return 'This integration does not use a model setting.'
  return null
}
