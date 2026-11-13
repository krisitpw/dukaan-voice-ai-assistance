import { ApiError } from './app-auth'
import { parseVoiceIntent } from './voice-contract'
import { deepgramLanguage } from './speech-language'
import { getStore } from '@/lib/mysql/store'
import { credentialStatus, resolveCredential } from './provider-credentials'
import { providerCatalog, modelIssue, type AIProvider } from './provider-catalog'

export async function activeProvider(capability: 'stt' | 'llm' | 'tts' | 'whatsapp') {
  const payload = await getStore()
  const result = await payload.find({
    collection: 'platform-integrations',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    where: {
      and: [
        { capability: { equals: capability } },
        { enabled: { equals: true } },
        { isDefault: { equals: true } },
      ],
    },
  })
  const integration = result.docs[0]
  if (!integration)
    throw new ApiError(
      503,
      'SERVICE_DISABLED',
      `The platform administrator has not enabled ${capability}.`,
    )
  const issue = modelIssue(integration.provider, capability, integration.model || '')
  if (issue) throw new ApiError(422, 'INVALID_MODEL', issue)
  return integration
}

export type Provider = AIProvider
export async function providerStatus(provider: Provider) {
  const { configured, missing } = await credentialStatus(provider)
  return { provider, configured, missing }
}
async function secret(provider: Provider, index = 0) {
  return resolveCredential(provider, providerCatalog[provider].fields[index].name)
}

async function providerFetch(url: string, init: RequestInit, provider: Provider) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) {
    throw new ApiError(
      response.status >= 500 ? 502 : 422,
      'PROVIDER_ERROR',
      `${provider} request failed (${response.status}).`,
    )
  }
  return response
}

export async function speechToText(
  provider: Provider,
  audio: Blob,
  language = 'hi-IN',
  model?: string,
) {
  if (provider === 'deepgram') {
    const response = await providerFetch(
      `https://api.deepgram.com/v1/listen?model=${encodeURIComponent(model || 'nova-3')}&language=${encodeURIComponent(deepgramLanguage(language))}&smart_format=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${await secret('deepgram')}`,
          'Content-Type': audio.type || 'audio/webm',
        },
        body: audio,
      },
      provider,
    )
    const data = await response.json()
    return data.results?.channels?.[0]?.alternatives?.[0]?.transcript as string
  }
  const form = new FormData()
  form.append('file', audio, 'recording.webm')
  form.append('model', model || (provider === 'sarvam' ? 'saarika:v2.5' : 'whisper-1'))
  if (provider === 'sarvam') {
    form.append('language_code', language === 'hinglish' ? 'hi-IN' : language)
    const response = await providerFetch(
      'https://api.sarvam.ai/speech-to-text',
      { method: 'POST', headers: { 'api-subscription-key': await secret('sarvam') }, body: form },
      provider,
    )
    const data = await response.json()
    return data.transcript as string
  }
  const response = await providerFetch(
    'https://api.openai.com/v1/audio/transcriptions',
    { method: 'POST', headers: { Authorization: `Bearer ${await secret('openai')}` }, body: form },
    'openai',
  )
  const data = await response.json()
  return data.text as string
}

const intentPrompt = `You are Dukaan AI for an Indian retail shop. Convert the user's Hindi, Hinglish, or English command into JSON only.
Schema: {"intent":"create_bill|record_payment|adjust_stock|add_expense|query_report|query_stock|unknown","requiresConfirmation":boolean,"reportPeriod":"Day|Week|Month","previousDay":boolean,"customer":{"name":string|null},"items":[{"name":string,"quantity":number|null,"unit":string,"unitPrice":number|null}],"amount":number|null,"notes":string|null,"missingFields":string[]}.
Use reportPeriod for today's, rolling seven-day or rolling thirty-day reports and previousDay true only for yesterday. Other historical dates are unsupported: return unknown with a helpful explanation in notes. For greetings or help, return unknown with a friendly short shop-assistant response in notes.
For stock questions use query_stock and put the product name in items. For sales/expense summaries use query_report. Missing prices and quantities must be null. Mutations must always set requiresConfirmation true. Never invent a price, quantity, customer, or amount; list missing values in missingFields.`

export async function extractIntent(provider: Provider, text: string, model?: string) {
  let content = ''
  if (provider === 'gemini') {
    const response = await providerFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model || 'gemini-2.0-flash'}:generateContent?key=${await secret('gemini')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${intentPrompt}\nUser: ${text}` }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 },
        }),
      },
      provider,
    )
    const data = await response.json()
    content = data.candidates?.[0]?.content?.parts?.[0]?.text || ''
  } else if (provider === 'anthropic') {
    const response = await providerFetch(
      'https://api.anthropic.com/v1/messages',
      {
        method: 'POST',
        headers: {
          'x-api-key': await secret('anthropic'),
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: model || 'claude-3-5-haiku-latest',
          max_tokens: 900,
          temperature: 0,
          system: intentPrompt,
          messages: [{ role: 'user', content: text }],
        }),
      },
      provider,
    )
    const data = await response.json()
    content = data.content?.[0]?.text || ''
  } else {
    const active = provider === 'sarvam' ? 'sarvam' : 'openai'
    const url =
      active === 'sarvam'
        ? 'https://api.sarvam.ai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions'
    const headers: Record<string, string> =
      active === 'sarvam'
        ? { 'api-subscription-key': await secret('sarvam'), 'Content-Type': 'application/json' }
        : { Authorization: `Bearer ${await secret('openai')}`, 'Content-Type': 'application/json' }
    const response = await providerFetch(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model || (active === 'sarvam' ? 'sarvam-m' : 'gpt-4o-mini'),
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: intentPrompt },
            { role: 'user', content: text },
          ],
        }),
      },
      active,
    )
    const data = await response.json()
    content = data.choices?.[0]?.message?.content || ''
  }
  try {
    const parsed = JSON.parse(content.replace(/^```json\s*|\s*```$/g, ''))
    return parseVoiceIntent(parsed)
  } catch {
    throw new ApiError(
      502,
      'INVALID_AI_RESPONSE',
      'The AI provider returned an invalid intent. Nothing was saved.',
    )
  }
}

export async function textToSpeech(
  provider: Provider,
  text: string,
  language = 'hi-IN',
  model?: string,
) {
  if (provider === 'sarvam') {
    const response = await providerFetch(
      'https://api.sarvam.ai/text-to-speech',
      {
        method: 'POST',
        headers: {
          'api-subscription-key': await secret('sarvam'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: [text],
          target_language_code: language,
          speaker: 'anushka',
          model: model || 'bulbul:v2',
        }),
      },
      provider,
    )
    const data = await response.json()
    const bytes = Uint8Array.from(atob(data.audios?.[0] || ''), (char) => char.charCodeAt(0))
    return new Blob([bytes], { type: 'audio/wav' })
  }
  if (provider === 'google') {
    const response = await providerFetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${await secret('google')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: language, ssmlGender: 'FEMALE' },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      },
      provider,
    )
    const data = await response.json()
    const bytes = Uint8Array.from(atob(data.audioContent || ''), (char) => char.charCodeAt(0))
    return new Blob([bytes], { type: 'audio/mpeg' })
  }
  const response = await providerFetch(
    'https://api.openai.com/v1/audio/speech',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await secret('openai')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: model || 'gpt-4o-mini-tts', voice: 'coral', input: text }),
    },
    'openai',
  )
  return response.blob()
}
