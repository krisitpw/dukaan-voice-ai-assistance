import 'server-only'
import { z } from 'zod'
import { resolveCredential } from '../provider-credentials'
import { ApiError } from '../api-error'
import { v3Voices, v4Voices, nativeVoices } from './catalog'
export const sarvamSpeechSchema = z
  .object({
    text: z.string().trim().min(1).max(2500),
    model: z.enum(['bulbul:v2', 'bulbul:v3', 'bulbul:v4-flash']),
    voice: z.string(),
    language: z.enum(['hi-IN', 'en-IN']).default('hi-IN'),
    pace: z.number().min(0.5).max(2).default(1),
    sampleRate: z.enum(['16000', '24000']).default('24000'),
  })
  .strict()
  .superRefine((value, ctx) => {
    const voices: readonly string[] =
      value.model === 'bulbul:v2' ? nativeVoices : value.model === 'bulbul:v3' ? v3Voices : v4Voices
    if (value.model === 'bulbul:v2' && value.text.length > 1500)
      ctx.addIssue({
        code: 'custom',
        path: ['text'],
        message: 'Bulbul v2 accepts at most 1500 characters.',
      })
    if (
      value.model === 'bulbul:v4-flash' &&
      value.language === 'en-IN' &&
      value.voice.includes('_hi_')
    )
      ctx.addIssue({
        code: 'custom',
        path: ['voice'],
        message:
          'Choose an English-Hindi persona for English playback; this persona is Hindi-only.',
      })
    if (!voices.includes(value.voice))
      ctx.addIssue({
        code: 'custom',
        path: ['voice'],
        message: 'This voice is not supported by the selected standalone model.',
      })
  })
export async function sarvamFetch(
  path: 'text-to-speech' | 'speech-to-text' | 'text-to-speech/stream' | 'v1/chat/completions',
  body: BodyInit,
  json = false,
  signal?: AbortSignal,
) {
  const key = await resolveCredential('sarvam', 'SARVAM_API_KEY')
  const run = () =>
    fetch(`https://api.sarvam.ai/${path}`, {
      method: 'POST',
      headers: {
        'api-subscription-key': key,
        ...(json ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
        : AbortSignal.timeout(30000),
    })
  let response = await run()
  if ([429, 500, 502, 503, 504].includes(response.status) && !signal?.aborted) {
    await response.body?.cancel()
    await new Promise((resolve) => setTimeout(resolve, 500))
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    response = await run()
  }
  if (!response.ok)
    throw new ApiError(
      response.status >= 400 && response.status < 500 && response.status !== 429 ? 422 : 502,
      'SARVAM_ERROR',
      `Sarvam rejected ${path} (${response.status}). Check the key, model, voice and account limits.`,
    )
  return response
}
export async function sarvamTTS(input: z.input<typeof sarvamSpeechSchema>) {
  const value = sarvamSpeechSchema.parse(input)
  const response = await sarvamFetch(
    'text-to-speech',
    JSON.stringify({
      text: value.text,
      language_code: value.language,
      model: value.model,
      speaker: value.voice,
      pace: value.pace,
      speech_sample_rate: Number(value.sampleRate),
    }),
    true,
  )
  const data = z.object({ audios: z.array(z.string().min(1)).min(1) }).parse(await response.json())
  const bytes = Buffer.from(data.audios[0], 'base64')
  if (bytes.length < 44) throw new ApiError(502, 'EMPTY_AUDIO', 'Sarvam returned no usable audio.')
  return new Blob([bytes], { type: 'audio/wav' })
}
export async function sarvamASR(audio: Blob, model = 'saaras:v4', language = 'hi-IN') {
  z.enum(['saaras:v4', 'saaras:v3']).parse(model)
  z.enum(['hi-IN', 'en-IN', 'unknown']).parse(language)
  if (!audio.size || audio.size > 10 * 1024 * 1024)
    throw new ApiError(422, 'INVALID_AUDIO', 'Provide a short recording smaller than 10 MB.')
  const form = new FormData()
  // MediaRecorder adds codec parameters; Sarvam validates the base MIME exactly.
  const upload = new Blob([audio], {
    type: audio.type.split(';')[0].trim().toLowerCase() || 'audio/webm',
  })
  form.set(
    'file',
    upload,
    audio.type.includes('wav')
      ? 'recording.wav'
      : audio.type.includes('mpeg')
        ? 'recording.mp3'
        : audio.type.includes('ogg')
          ? 'recording.ogg'
          : audio.type.includes('mp4')
            ? 'recording.mp4'
            : 'recording.webm',
  )
  form.set('model', model)
  form.set('language_code', language)
  form.set('mode', 'transcribe')
  const response = await sarvamFetch('speech-to-text', form)
  const data = z
    .object({ transcript: z.string().trim().min(1), language_code: z.string().optional() })
    .parse(await response.json())
  return data
}

// Official binary HTTP stream. This does not use RTC or an Agora credential.
export async function sarvamTTSStream(
  input: z.input<typeof sarvamSpeechSchema>,
  signal?: AbortSignal,
) {
  const value = sarvamSpeechSchema.parse(input)
  const response = await sarvamFetch(
    'text-to-speech/stream',
    JSON.stringify({
      text: value.text,
      language_code: value.language,
      model: value.model,
      speaker: value.voice,
      pace: value.pace,
      speech_sample_rate: Number(value.sampleRate),
      output_audio_codec: 'mp3',
    }),
    true,
    signal,
  )
  if (!response.body)
    throw new ApiError(502, 'SARVAM_STREAM_ERROR', 'Sarvam returned no speech stream.')
  return response.body
}
